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
 * Added by ZetaIQ: the `dashboard.filterbar.end` extension in both filter bars.
 */
import { getExtensionsRegistry } from '@superset-ui/core';
import { render, screen, waitFor } from 'spec/helpers/testing-library';
import HorizontalBar from './Horizontal';
import VerticalBar from './Vertical';

const common = {
  actions: <button type="button">Apply filters</button>,
  canEdit: true,
  dataMaskSelected: {},
  filterValues: [],
  chartCustomizationValues: [],
  isInitialized: true,
  onSelectionChange: jest.fn(),
  onPendingCustomizationDataMaskChange: jest.fn(),
};

const initialState = {
  dashboardState: { sliceIds: [] },
  dashboardInfo: { id: 7, dash_edit_perm: true },
  dashboardLayout: { present: {}, past: [], future: [] },
};

const End = ({
  dashboardId,
  orientation,
}: {
  dashboardId: number;
  orientation: string;
}) => <div data-test="zeta-end">{`${dashboardId} ${orientation}`}</div>;

afterEach(() => {
  getExtensionsRegistry().set('dashboard.filterbar.end', undefined);
});

const precedes = (a: Element, b: Element) =>
  // eslint-disable-next-line no-bitwise
  !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

test('the horizontal bar renders dashboard.filterbar.end before its actions, even with no filters', async () => {
  getExtensionsRegistry().set('dashboard.filterbar.end', End);
  await waitFor(() =>
    render(<HorizontalBar {...common} dashboardId={7} />, {
      useRedux: true,
      useRouter: true,
      initialState,
    }),
  );
  const end = screen.getByTestId('zeta-end');
  expect(end).toHaveTextContent('7 HORIZONTAL');
  expect(precedes(end, screen.getByText('Apply filters'))).toBe(true);
});

test('the vertical bar renders dashboard.filterbar.end before its actions', async () => {
  getExtensionsRegistry().set('dashboard.filterbar.end', End);
  await waitFor(() =>
    render(
      <VerticalBar
        {...common}
        filtersOpen
        height={600}
        offset={0}
        toggleFiltersBar={jest.fn()}
        width={300}
      />,
      { useRedux: true, useRouter: true, initialState },
    ),
  );
  const end = screen.getByTestId('zeta-end');
  expect(end).toHaveTextContent('7 VERTICAL');
  expect(precedes(end, screen.getByText('Apply filters'))).toBe(true);
});

test('nothing extra renders when no extension is registered', async () => {
  await waitFor(() =>
    render(<HorizontalBar {...common} dashboardId={7} />, {
      useRedux: true,
      useRouter: true,
      initialState,
    }),
  );
  expect(screen.queryByTestId('zeta-end')).not.toBeInTheDocument();
});
