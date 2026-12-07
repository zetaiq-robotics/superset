/**
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 *
 * Added by ZetaIQ: the filters window saves filters, then display controls, then links, each awaited.
 */
import { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { act, renderHook } from '@testing-library/react';
import { createStore, applyMiddleware } from 'redux';
import thunk from 'redux-thunk';
import { setFilterConfiguration } from 'src/dashboard/actions/nativeFilters';
import { saveChartCustomization } from 'src/dashboard/actions/chartCustomizationActions';
import { saveZetaLinks } from 'src/dashboard/actions/dashboardInfo';
import { useFilterConfigModal } from './useFilterConfigModal';

jest.mock('src/dashboard/actions/nativeFilters', () => ({
  ...jest.requireActual('src/dashboard/actions/nativeFilters'),
  setFilterConfiguration: jest.fn(),
}));
jest.mock('src/dashboard/actions/chartCustomizationActions', () => ({
  ...jest.requireActual('src/dashboard/actions/chartCustomizationActions'),
  saveChartCustomization: jest.fn(),
}));
jest.mock('src/dashboard/actions/dashboardInfo', () => ({
  ...jest.requireActual('src/dashboard/actions/dashboardInfo'),
  saveZetaLinks: jest.fn(),
}));

const calls: string[] = [];
const step =
  (name: string, fail = false) =>
  () =>
  async () => {
    await Promise.resolve();
    calls.push(name);
    if (fail) throw new Error(`${name} failed`);
  };

const changes = {
  filterChanges: { modified: [], deleted: ['F'], reordered: [] },
  customizationChanges: { modified: [], deleted: ['C'], reordered: [] },
  linkChanges: { links: [{ id: 'ZETA_LINK-a', title: 'A' }] },
};

const setup = () => {
  const store = createStore(s => s ?? {}, applyMiddleware(thunk));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  );
  return renderHook(() => useFilterConfigModal({ dashboardId: 1 }), {
    wrapper,
  });
};

beforeEach(() => {
  calls.length = 0;
});

test('saves filters, display controls, then links, and closes', async () => {
  (setFilterConfiguration as jest.Mock).mockImplementation(step('filters'));
  (saveChartCustomization as jest.Mock).mockImplementation(step('controls'));
  (saveZetaLinks as jest.Mock).mockImplementation(step('links'));
  const { result } = setup();
  act(() => result.current.openFilterConfigModal());
  await act(() => result.current.handleSave(changes as any));
  expect(calls).toEqual(['filters', 'controls', 'links']);
  expect(saveZetaLinks).toHaveBeenCalledWith(changes.linkChanges.links);
  expect(result.current.isFilterConfigModalOpen).toBe(false);
});

test('does not save links when the filters save fails, and stays open', async () => {
  (setFilterConfiguration as jest.Mock).mockImplementation(
    step('filters', true),
  );
  (saveChartCustomization as jest.Mock).mockImplementation(step('controls'));
  (saveZetaLinks as jest.Mock).mockImplementation(step('links'));
  const { result } = setup();
  act(() => result.current.openFilterConfigModal());
  await expect(
    act(() => result.current.handleSave(changes as any)),
  ).rejects.toThrow('filters failed');
  expect(calls).toEqual(['filters']);
  expect(result.current.isFilterConfigModalOpen).toBe(true);
});
