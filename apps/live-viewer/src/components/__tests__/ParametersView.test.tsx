import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it, vi } from 'vitest';
import type { ParameterStateSnapshot } from '../../services/parameter-types';

const state = (readId: number | null, fetchStatus: ParameterStateSnapshot['fetchStatus'] = 'done'): ParameterStateSnapshot =>
  ({ readId, params: {}, totalCount: 1, receivedCount: 1, fetchStatus, error: null });
const [paramState, setParamState] = createSignal(state(1));
const param = { paramId: 'PARAM_A', value: 1, paramType: 9, paramIndex: 0, meta: undefined };

vi.mock('../../hooks', () => ({
  useParameters: () => ({
    paramState, metadataLoading: () => false, metadataStatus: () => ({ kind: 'idle', source: null, message: '' }), lastSetResult: () => null,
    groupedParams: () => [{ name: 'PARAM', params: [param], arrays: [] }],
    requestAll: vi.fn(), setParam: vi.fn(), downloadMetadataFromDevice: vi.fn(),
  }),
}));
vi.mock('../ParameterGroup', () => ({
  default: (props: { pendingEdits: Map<string, number>; onSelectParam: (id: string) => void }) =>
    <button id="group" onClick={() => props.onSelectParam('PARAM_A')}>{props.pendingEdits.size}</button>,
}));
vi.mock('../ParameterDetail', () => ({
  default: (props: { onLocalChange: (value: number) => void }) => <button id="edit" onClick={() => props.onLocalChange(9)} />,
}));

import ParametersView from '../ParametersView';
import { setAppState } from '../../store';

it('keeps unsaved edits while loading, and drops them on a new connection or read', () => {
  setAppState('connectionStatus', 'connected');
  const dispose = render(() => <ParametersView />, document.body);
  const edits = () => document.querySelector('#group')?.textContent;
  const edit = () => {
    document.querySelector<HTMLButtonElement>('#group')!.click();
    document.querySelector<HTMLButtonElement>('#edit')!.click();
  };
  edit();
  setParamState(state(1, 'fetching'));
  setParamState(state(1));
  expect(edits()).toBe('1');

  setParamState(state(null, 'idle'));
  expect(edits()).toBe('0');
  setParamState(state(2));
  edit();
  expect(edits()).toBe('1');
  setParamState(state(3, 'fetching'));
  expect(edits()).toBe('0');
  dispose();
});
