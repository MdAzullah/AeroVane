import { createRoot } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ParamSetResult } from '../../services/parameter-types';

let onSetResult: ((result: ParamSetResult) => void) | null = null;

const mockBridge = {
  onParamState: vi.fn(() => () => {}),
  onParamSetResult: vi.fn((callback: (result: ParamSetResult) => void) => { onSetResult = callback; return () => {}; }),
  requestAllParams: vi.fn(),
  setParam: vi.fn(),
  onFtpMetadataProgress: vi.fn(() => () => {}),
  onFtpMetadataResult: vi.fn(() => () => {}),
  onFtpMetadataError: vi.fn(() => () => {}),
  downloadFtpMetadata: vi.fn(),
};

vi.mock('../../services', async () => {
  const actual = await vi.importActual<typeof import('../../services')>('../../services');
  return { ...actual, useWorkerBridge: () => mockBridge };
});

import { useParameters } from '../use-parameters';

const result = (paramId: string): ParamSetResult => ({ paramId, success: true, requestedValue: 1, actualValue: 1 } as ParamSetResult);

describe('useParameters set result', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('keeps a newer result visible for its full 3 s, even if an older timer fires', () => {
    createRoot(dispose => {
      const params = useParameters();
      expect(onSetResult).not.toBeNull();
      onSetResult!(result('A'));
      vi.advanceTimersByTime(2_500);
      onSetResult!(result('B'));
      vi.advanceTimersByTime(600); // A's timer (3 s) has fired by now
      expect(params.lastSetResult()?.paramId).toBe('B');
      vi.advanceTimersByTime(2_500);
      expect(params.lastSetResult()).toBeNull();
      dispose();
    });
  });
});
