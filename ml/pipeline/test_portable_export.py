import unittest

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier, IsolationForest
from sklearn.isotonic import IsotonicRegression

from portable_export import (
    apply_isotonic, boosted_probabilities, export_hist_gradient_boosting, export_isolation_forest,
    export_isotonic, isolation_score,
)


class PortableExportTests(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(0)
        self.X = rng.normal(size=(400, 4))
        self.X[rng.random(self.X.shape) < 0.1] = np.nan

    def test_isolation_forest_matches_sklearn(self):
        filled = np.nan_to_num(self.X)
        model = IsolationForest(n_estimators=20, max_samples=64, random_state=0).fit(filled)
        exported = export_isolation_forest(model)
        expected = -model.score_samples(filled[:25])
        actual = [isolation_score(exported, row) for row in filled[:25]]
        np.testing.assert_allclose(actual, expected, rtol=1e-9)

    def test_multiclass_boosting_matches_sklearn_with_missing_values(self):
        y = np.where(np.nan_to_num(self.X[:, 0]) > 0.5, "a", np.where(np.nan_to_num(self.X[:, 1]) > 0, "b", "c"))
        model = HistGradientBoostingClassifier(max_iter=15, max_depth=3, random_state=0).fit(self.X, y)
        exported = export_hist_gradient_boosting(model)
        actual = np.array([boosted_probabilities(exported, row) for row in self.X[:40]])
        np.testing.assert_allclose(actual, model.predict_proba(self.X[:40]), rtol=1e-6, atol=1e-9)

    def test_binary_boosting_matches_sklearn(self):
        y = (np.nan_to_num(self.X[:, 2]) > 0).astype(int)
        model = HistGradientBoostingClassifier(max_iter=10, random_state=0).fit(self.X, y)
        exported = export_hist_gradient_boosting(model)
        self.assertEqual(exported["link"], "sigmoid")
        actual = np.array([boosted_probabilities(exported, row) for row in self.X[:40]])
        np.testing.assert_allclose(actual, model.predict_proba(self.X[:40]), rtol=1e-6, atol=1e-9)

    def test_isotonic_matches_sklearn_including_clipping(self):
        scores = np.linspace(0, 1, 50)
        model = IsotonicRegression(out_of_bounds="clip").fit(scores, scores ** 2)
        exported = export_isotonic(model)
        for value in (-0.5, 0.0, 0.33, 0.9, 1.7):
            self.assertAlmostEqual(apply_isotonic(exported, value), float(model.predict([value])[0]))


if __name__ == "__main__":
    unittest.main()
