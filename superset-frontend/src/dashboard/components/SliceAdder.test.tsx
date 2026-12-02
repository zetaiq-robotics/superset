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
 * Modified by ZetaIQ: Create new chart keeps the unsaved edit and stays in the tab.
 * Modified by ZetaIQ: tests for the `dashboard.slices.folder` and
 * `dashboard.slices.itemSubtitle` extensions.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from 'spec/helpers/testing-library';
import {
  DatasourceType,
  getExtensionsRegistry,
  type DashboardSlicesFolderProps,
} from '@superset-ui/core';
import { sliceEntitiesForDashboard as mockSliceEntities } from 'spec/fixtures/mockSliceEntities';
import { configureStore } from '@reduxjs/toolkit';
import { renderHook } from '@testing-library/react';
import { useBeforeUnload } from 'src/hooks/useBeforeUnload';
import { navigateTo } from 'src/utils/navigationUtils';
import { readDraft } from 'src/dashboard/util/editDraft';
import SliceAdder, {
  SliceAdderProps,
  sortByComparator,
  SliceListRow,
} from './SliceAdder';

// Mock the Select component to avoid debounce issues
jest.mock('@superset-ui/core', () => ({
  ...jest.requireActual('@superset-ui/core'),
  Select: ({ value, onChange, options }: any) => (
    <select
      data-test="select"
      value={value}
      onChange={e => onChange(e.target.value)}
    >
      {options?.map((opt: any) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  ),
}));

jest.mock('lodash', () => ({
  ...jest.requireActual('lodash'),
  debounce: (fn: Function) => {
    const debouncedFn = ((...args: any[]) =>
      fn(...args)) as unknown as Function & {
      cancel: () => void;
    };
    debouncedFn.cancel = () => {};
    return debouncedFn;
  },
}));

jest.mock('src/utils/navigationUtils', () => ({
  ...jest.requireActual('src/utils/navigationUtils'),
  navigateTo: jest.fn(),
}));
const mockNavigateTo = navigateTo as jest.Mock;

const mockStore = configureStore({
  reducer: (state = { common: { locale: 'en' } }) => state,
});

const defaultProps: Omit<SliceAdderProps, 'theme'> = {
  slices: mockSliceEntities.slices,
  fetchSlices: jest.fn(),
  updateSlices: jest.fn(),
  selectedSliceIds: [127, 128],
  userId: 1,
  dashboardId: 7,
  editMode: false,
  errorMessage: '',
  isLoading: false,
  lastUpdated: 0,
};

const renderSliceAdder = (props = defaultProps) =>
  render(<SliceAdder {...props} />, { store: mockStore });

// eslint-disable-next-line no-restricted-globals -- TODO: Migrate from describe blocks
describe('SliceAdder', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('renders the create new chart button', () => {
    renderSliceAdder();
    expect(screen.getByText('Create new chart')).toBeInTheDocument();
  });

  test('renders loading state', () => {
    renderSliceAdder({ ...defaultProps, isLoading: true });
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  test('renders error message', () => {
    const errorMessage = 'Error loading charts';
    renderSliceAdder({ ...defaultProps, errorMessage });
    expect(screen.getByText(errorMessage)).toBeInTheDocument();
  });

  test('fetches slices on mount', () => {
    renderSliceAdder();
    expect(defaultProps.fetchSlices).toHaveBeenCalledWith(1, '', 'changed_on');
  });

  test('handles search input changes', async () => {
    renderSliceAdder();
    const searchInput = screen.getByPlaceholderText('Filter your charts');
    await userEvent.type(searchInput, 'test search');
    expect(defaultProps.fetchSlices).toHaveBeenCalledWith(
      1,
      'test search',
      'changed_on',
    );
  });

  test('handles sort selection changes', async () => {
    renderSliceAdder();
    // Update selector to match the actual rendered element
    const sortSelect = screen.getByText('Sort by recent');
    await userEvent.click(sortSelect);
    const vizTypeOption = screen.getByText('Sort by viz type');
    await userEvent.click(vizTypeOption);
    expect(defaultProps.fetchSlices).toHaveBeenCalledWith(1, '', 'viz_type');
  });

  test('handles show only my charts toggle', async () => {
    renderSliceAdder();
    const checkbox = screen.getByRole('checkbox');
    await userEvent.click(checkbox);
    expect(defaultProps.fetchSlices).toHaveBeenCalledWith(
      undefined,
      '',
      'changed_on',
    );
  });

  // ZetaIQ: Create new chart keeps the unsaved edit (a sessionStorage draft) and opens the New chart
  // page in this tab; the chart is attached by the dashboard's own Save (src/dashboard/util/editDraft).
  const editorStore = (info: Record<string, unknown>) =>
    configureStore({
      reducer: (
        state = {
          common: { locale: 'en' },
          dashboardInfo: { metadata: {}, ...info },
          dashboardState: { colorScheme: null, colorNamespace: null },
          dashboardLayout: {
            present: { HEADER_ID: { meta: { text: 'Edited title' } } },
          },
        },
      ) => state,
    });
  // A pending "Leave site?" prompt: dispatch the event the browser would.
  const leavePromptArmed = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  test('Create new chart keeps the edit and opens the New chart page in this tab', () => {
    // the dashboard header's own prompt, armed by the unsaved edit
    const headerPrompt = renderHook(() => useBeforeUnload(true));
    let armedAtNavigation: boolean | undefined;
    mockNavigateTo.mockImplementationOnce(() => {
      armedAtNavigation = leavePromptArmed();
    });
    render(<SliceAdder {...defaultProps} editMode />, {
      store: editorStore({ id: 7 }),
    });
    fireEvent.click(screen.getByText('Create new chart'));
    expect(mockNavigateTo).toHaveBeenCalledWith('/chart/add?zeta_draft=d7', {
      assign: true,
    });
    expect(armedAtNavigation).toBe(false);
    expect(readDraft('d7')).toMatchObject({
      dashboardId: 7,
      title: 'Edited title',
    });
    headerPrompt.unmount();
    sessionStorage.clear();
  });

  test('a dashboard not stored yet can create a chart for itself too', () => {
    render(<SliceAdder {...defaultProps} dashboardId={0} editMode />, {
      store: editorStore({ id: 0, isNew: true, uuid: 'u-1' }),
    });
    const createButton = screen.getByText('Create new chart').closest('button');
    expect(createButton).toBeEnabled();
    expect(createButton).not.toHaveAttribute('title');
    expect(
      screen.queryByText('Save the dashboard first to create a chart for it'),
    ).not.toBeInTheDocument();
    fireEvent.click(createButton!);
    expect(mockNavigateTo).toHaveBeenCalledWith('/chart/add?zeta_draft=u-1', {
      assign: true,
    });
    sessionStorage.clear();
  });

  // eslint-disable-next-line no-restricted-globals -- TODO: Migrate from describe blocks
  describe('sortByComparator', () => {
    const baseSlice = {
      slice_url: '/superset/explore/',
      thumbnail_url: '/thumbnail',
      datasource_url: '/superset/datasource/1',
      changed_on_humanized: '1 day ago',
      datasource_id: 1,
      datasource_name: 'test_datasource',
      datasource_type: DatasourceType.Table,
      form_data: {},
      viz_type: 'test_viz',
      datasource: '1__table',
      description: '',
      description_markdown: '',
      modified: '2020-01-01',
      editors: [],
      created_by: { id: 1 }, // Fix: provide required user object instead of null
      cache_timeout: null,
      uuid: '1234',
      query_context: null,
    };

    test('should sort by changed_on in descending order', () => {
      const input = [
        {
          ...baseSlice,
          slice_id: 1,
          slice_name: 'Test 1',
          changed_on: 1577836800000, // 2020-01-01
        },
        {
          ...baseSlice,
          slice_id: 2,
          slice_name: 'Test 2',
          changed_on: 1578009600000, // 2020-01-03
          uuid: '5678',
        },
        {
          ...baseSlice,
          slice_id: 3,
          slice_name: 'Test 3',
          changed_on: 1577923200000, // 2020-01-02
          uuid: '9012',
        },
      ];
      const sorted = input.sort(sortByComparator('changed_on'));
      expect(sorted[0].changed_on).toBe(1578009600000);
      expect(sorted[2].changed_on).toBe(1577836800000);
    });

    test('should sort by other fields in ascending order', () => {
      const input = [
        {
          ...baseSlice,
          slice_id: 1,
          slice_name: 'c',
          changed_on: 1577836800000, // Add changed_on field
          uuid: '1234',
        },
        {
          ...baseSlice,
          slice_id: 2,
          slice_name: 'a',
          changed_on: 1577836800000, // Add changed_on field
          uuid: '5678',
        },
        {
          ...baseSlice,
          slice_id: 3,
          slice_name: 'b',
          changed_on: 1577836800000, // Add changed_on field
          uuid: '9012',
        },
      ];
      const sorted = input.sort(sortByComparator('slice_name'));
      expect(sorted[0].slice_name).toBe('a');
      expect(sorted[2].slice_name).toBe('c');
    });
  });

  test('should update selectedSliceIdsSet when props change', () => {
    const { rerender } = renderSliceAdder();
    rerender(<SliceAdder {...defaultProps} selectedSliceIds={[129]} />);
    // Verify the internal state was updated by checking if new charts are available
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
  });

  // Covers the react-window v2 `rowComponent`/`rowProps` wiring: SliceAdder
  // hoists its row renderer to module scope (see SliceAdder.tsx) so
  // react-window doesn't remount every row on each render. This verifies
  // that hoisted row renders correctly from the flattened rowProps react-window
  // passes it (index/style plus the custom row props), rather than through
  // closures over component state.
  test('SliceListRow renders a chart card for the slice at the given index', () => {
    const filteredSlices = Object.values(mockSliceEntities.slices);
    render(
      <SliceListRow
        index={0}
        style={{}}
        ariaAttributes={{
          role: 'listitem',
          'aria-posinset': 1,
          'aria-setsize': filteredSlices.length,
        }}
        filteredSlices={filteredSlices}
        selectedSliceIdsSet={new Set()}
        editMode={false}
      />,
      { useDnd: true, store: mockStore },
    );
    expect(screen.getByTestId('chart-card')).toBeInTheDocument();
    expect(screen.getByText(filteredSlices[0].slice_name)).toBeInTheDocument();
  });

  test('SliceListRow renders the slice at the row index passed via rowProps, not index 0', () => {
    const filteredSlices = Object.values(mockSliceEntities.slices);
    render(
      <SliceListRow
        index={1}
        style={{}}
        ariaAttributes={{
          role: 'listitem',
          'aria-posinset': 2,
          'aria-setsize': filteredSlices.length,
        }}
        filteredSlices={filteredSlices}
        selectedSliceIdsSet={new Set()}
        editMode={false}
      />,
      { useDnd: true, store: mockStore },
    );
    expect(screen.getByText(filteredSlices[1].slice_name)).toBeInTheDocument();
    expect(
      screen.queryByText(filteredSlices[0].slice_name),
    ).not.toBeInTheDocument();
  });
});

// ZetaIQ: a folder control above the list scopes it with extra filters.
test('the dashboard.slices.folder extension scopes the list with its filters', async () => {
  const mine = Object.fromEntries(
    Object.values(mockSliceEntities.slices).map(slice => [
      slice.slice_id,
      { ...slice, created_by: { id: 1 } },
    ]),
  );
  const allIds = Object.keys(mine).map(Number);
  const [kept] = allIds;
  const fetchSlices = jest.fn().mockResolvedValue({
    payload: { slices: { [kept]: mine[kept] } },
  });
  const seen: DashboardSlicesFolderProps[] = [];
  getExtensionsRegistry().set('dashboard.slices.folder', props => {
    seen.push(props);
    return <div data-test="folder-slot" />;
  });
  try {
    renderSliceAdder({ ...defaultProps, slices: mine, fetchSlices });
    expect(screen.getByTestId('folder-slot')).toBeInTheDocument();
    expect(seen[seen.length - 1].chartIds.sort()).toEqual(allIds.sort());
    // "Show only my charts" is remembered across tests; keep what mount used.
    const [[uid]] = fetchSlices.mock.calls;

    const filters = [
      { col: 'id' as const, opr: 'zeta_path' as const, value: 'Plant A' },
    ];
    act(() => seen[seen.length - 1].onFilter(filters));
    expect(fetchSlices).toHaveBeenLastCalledWith(
      uid,
      '',
      'changed_on',
      filters,
    );
    await waitFor(() => expect(seen[seen.length - 1].chartIds).toEqual([kept]));

    act(() => seen[seen.length - 1].onFilter([]));
    expect(fetchSlices).toHaveBeenLastCalledWith(uid, '', 'changed_on');
    await waitFor(() =>
      expect(seen[seen.length - 1].chartIds.sort()).toEqual(allIds.sort()),
    );
  } finally {
    getExtensionsRegistry().set('dashboard.slices.folder', undefined);
  }
});

test('no folder control without the dashboard.slices.folder extension', () => {
  renderSliceAdder();
  expect(screen.queryByTestId('folder-slot')).not.toBeInTheDocument();
});

// ZetaIQ: each chart card shows the item subtitle extension under its name.
test('SliceListRow renders the dashboard.slices.itemSubtitle extension with the chart id', () => {
  const filteredSlices = Object.values(mockSliceEntities.slices);
  getExtensionsRegistry().set(
    'dashboard.slices.itemSubtitle',
    ({ chartId }) => <span>folder of {chartId}</span>,
  );
  try {
    render(
      <SliceListRow
        index={0}
        style={{}}
        ariaAttributes={{
          role: 'listitem',
          'aria-posinset': 1,
          'aria-setsize': filteredSlices.length,
        }}
        filteredSlices={filteredSlices}
        selectedSliceIdsSet={new Set()}
        editMode={false}
      />,
      { useDnd: true, store: mockStore },
    );
    expect(
      screen.getByText(`folder of ${filteredSlices[0].slice_id}`),
    ).toBeInTheDocument();
  } finally {
    getExtensionsRegistry().set('dashboard.slices.itemSubtitle', undefined);
  }
});
