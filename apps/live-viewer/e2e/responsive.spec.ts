import { test, expect } from '@playwright/test';

const viewports = [
  { name: 'phone', width: 320, height: 640 },
  { name: 'large phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'laptop', width: 1440, height: 900 },
  { name: 'ultrawide', width: 3840, height: 1080 },
];

for (const viewport of viewports) {
  test(`fits the ${viewport.name} viewport without horizontal overflow`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.locator('footer')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Telemetry', exact: true })).toBeVisible();
    expect(await page.locator('html').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
}

test('the empty-plot card can be scrolled to its top on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const card = page.getByRole('heading', { name: 'No Telemetry Plots in this Tab' }).locator('..');
  await expect(card).toBeVisible({ timeout: 15_000 });
  const hiddenAbove = await card.evaluate(element => {
    const scroller = element.closest('.absolute')!;
    scroller.scrollTop = 0;
    return scroller.getBoundingClientRect().top - element.getBoundingClientRect().top;
  });
  expect(hiddenAbove).toBeLessThanOrEqual(0);
});
