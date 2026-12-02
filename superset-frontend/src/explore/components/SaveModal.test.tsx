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
 * Modified by ZetaIQ: tests for saving a chart opened from a dashboard to that dashboard only,
 * and for the `explore.save.folder` extension.
 * Modified by ZetaIQ: tests for the stale-save choices and the guarded add-to-dashboard.
 * Modified by ZetaIQ: tests for a chart made from a dashboard being edited (?zeta_draft).
 */
import configureStore from 'redux-mock-store';
import thunk from 'redux-thunk';
import { bindActionCreators } from 'redux';

import {
  fireEvent,
  render,
  waitFor,
  within,
} from 'spec/helpers/testing-library';
import fetchMock from 'fetch-mock';
import { useEffect } from 'react';
import {
  getExtensionsRegistry,
  SupersetClient,
  type ExploreSaveFolderProps,
} from '@superset-ui/core';
import { StaleSaveError } from 'src/dashboard/live/changeSummary';
import type {
  SelectValue,
  SelectOptionsPagePromise,
} from '@superset-ui/core/components/Select';

import * as saveModalActions from 'src/explore/actions/saveModalActions';
import SaveModal, {
  createRedirectParams,
  addChartToDashboard,
} from 'src/explore/components/SaveModal';
import { CHART_WIDTH } from 'src/dashboard/constants';
import {
  EditDraft,
  readDraft,
  saveDraft,
} from 'src/dashboard/util/editDraft';
import { GRID_COLUMN_COUNT } from 'src/dashboard/util/constants';

jest.mock('src/utils/getBootstrapData', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    common: {
      user_subjects: [1],
    },
  })),
}));

// Captures the AsyncSelect `options` loader (SaveModal's loadDashboards) so
// tests can invoke it directly and assert on the request it issues.
let mockLoadDashboards: SelectOptionsPagePromise | undefined;

jest.mock('@superset-ui/core/components/Select', () => ({
  ...jest.requireActual('@superset-ui/core/components/Select/AsyncSelect'),
  AsyncSelect: ({
    onChange,
    options,
    value,
    disabled,
    allowNewOptions,
  }: {
    onChange: (val: SelectValue) => void;
    options?: SelectOptionsPagePromise;
    value?: { label?: string } | null;
    disabled?: boolean;
    allowNewOptions?: boolean;
  }) => {
    mockLoadDashboards = options;
    return (
      <input
        data-test="mock-async-select"
        disabled={disabled}
        data-allow-new={String(!!allowNewOptions)}
        // Surfaces the currently selected label so tests can assert on what
        // the user actually sees, rather than only on side-effect requests.
        value={value?.label ?? ''}
        onChange={({ target: { value: newValue } }) =>
          onChange({ label: newValue, value: newValue })
        }
      />
    );
  },
}));

jest.mock('@superset-ui/core/components/TreeSelect', () => ({
  TreeSelect: ({
    onChange,
    disabled,
  }: {
    onChange: (val: any) => void;
    disabled?: boolean;
  }) => (
    <input
      data-test="mock-tree-select"
      disabled={disabled}
      onChange={({ target: { value } }) => onChange(value)}
    />
  ),
}));

const middlewares = [thunk];
const mockStore = configureStore(middlewares);
const initialState = {
  chart: {},
  saveModal: {
    dashboards: [],
    isVisible: true,
  },
  explore: {
    datasource: {},
    slice: {
      slice_id: 1,
      slice_name: 'title',
      editors: [{ id: 1 }],
    },
    alert: null,
  },
  user: {
    userId: 1,
  },
};

const initialStore = mockStore(initialState);

const defaultProps = {
  addDangerToast: jest.fn(),
  onHide: () => ({}),
  actions: bindActionCreators(saveModalActions as any, (arg: any) => {
    if (typeof arg === 'function') {
      return arg(jest.fn);
    }
    return arg;
  }),
  form_data: { datasource: '107__table', url_params: { foo: 'bar' } },
};

const mockEvent = {
  target: {
    value: 'mock event target',
  },
  value: 10,
};

const queryStore = mockStore({
  chart: {},
  saveModal: {
    dashboards: [],
    isVisible: true,
  },
  explore: {
    datasource: { name: 'test', type: 'query' },
    slice: null,
    alert: null,
  },
  user: {
    userId: 1,
  },
});

const fetchChartEndpoint = `glob:*/api/v1/chart/${1}*`;
const fetchDashboardEndpoint = `glob:*/api/v1/dashboard/*`;

const registerDefaultRoutes = () => {
  fetchMock.get(fetchChartEndpoint, { id: 1, dashboards: [1] });
  // GET /api/v1/dashboard/<id> returns a single object, not a list.
  fetchMock.get(fetchDashboardEndpoint, {
    result: { id: mockEvent.value, dashboard_title: 'dashboard title' },
  });
};

beforeEach(() => {
  registerDefaultRoutes();
});

// Guaranteed teardown so per-test route overrides can never leak into later
// tests, even if an assertion fails before any inline cleanup would run.
afterEach(() => {
  fetchMock.removeRoutes();
  fetchMock.clearHistory();
  mockLoadDashboards = undefined;
});

const setup = (
  props: Record<string, any> = defaultProps,
  store = initialStore,
) =>
  render(<SaveModal {...(props as any)} />, {
    useRouter: true,
    store,
  });

test('renders a Modal with the right set of components', () => {
  const { getByRole, getByTestId } = setup();
  expect(getByRole('dialog', { name: 'Save chart' })).toBeInTheDocument();
  expect(getByRole('radio', { name: 'Save (Overwrite)' })).toBeInTheDocument();
  expect(getByRole('radio', { name: 'Save as...' })).toBeInTheDocument();
  expect(
    within(getByTestId('save-modal-footer')).getAllByRole('button'),
  ).toHaveLength(3);
});

test('renders the right footer buttons', () => {
  const { getByTestId } = setup();
  expect(
    within(getByTestId('save-modal-footer')).getByRole('button', {
      name: 'Cancel',
    }),
  ).toBeInTheDocument();
  expect(
    within(getByTestId('save-modal-footer')).getByRole('button', {
      name: 'Save & go to dashboard',
    }),
  ).toBeInTheDocument();
  expect(
    within(getByTestId('save-modal-footer')).getByRole('button', {
      name: 'Save',
    }),
  ).toBeInTheDocument();
});

test('initializes chart name from current Explore slice name', () => {
  const previewSliceName = 'RENAMED - Bug Evidence';
  const savedSliceName = 'Most Populated Countries';
  const { getByTestId } = setup(
    {
      ...defaultProps,
      form_data: {
        ...defaultProps.form_data,
        slice_name: previewSliceName,
      },
      sliceName: previewSliceName,
    },
    mockStore({
      ...initialState,
      explore: {
        ...initialState.explore,
        slice: {
          ...initialState.explore.slice,
          slice_name: savedSliceName,
        },
      },
    }),
  );

  expect(getByTestId('new-chart-name')).toHaveValue(previewSliceName);
});

test('does not render a message when overriding', () => {
  const { getByRole, queryByRole } = setup();

  fireEvent.click(getByRole('radio', { name: 'Save (Overwrite)' }));
  expect(
    queryByRole('alert', { name: 'A new chart will be created.' }),
  ).not.toBeInTheDocument();
});

test('renders a message when saving as', () => {
  const { getByRole } = setup(
    {},
    mockStore({
      ...initialState,
      explore: {
        ...initialState.explore,
        slice: {
          ...initialState.explore.slice,
          is_managed_externally: true,
        },
      },
    }),
  );
  fireEvent.click(getByRole('radio', { name: 'Save as...' }));
  expect(getByRole('alert')).toHaveTextContent('A new chart will be created.');
});

test('renders a message when a new dashboard is selected', async () => {
  const { getByRole, getByTestId } = setup();

  const selection = getByTestId('mock-async-select');
  fireEvent.change(selection, { target: { value: 'Test new dashboard' } });

  expect(getByRole('alert')).toHaveTextContent(
    'A new dashboard will be created.',
  );
});

test('renders a message when saving as with new dashboard', () => {
  const { getByRole, getByTestId } = setup(
    {},
    mockStore({
      ...initialState,
      explore: {
        ...initialState.explore,
        slice: {
          ...initialState.explore.slice,
          is_managed_externally: true,
        },
      },
    }),
  );
  fireEvent.click(getByRole('radio', { name: 'Save as...' }));
  const selection = getByTestId('mock-async-select');
  fireEvent.change(selection, { target: { value: 'Test new dashboard' } });

  expect(getByRole('alert')).toHaveTextContent(
    'A new chart and dashboard will be created.',
  );
});

test('does not preselect an externally managed dashboard on mount', async () => {
  const dashboardId = 1;
  fetchMock.removeRoutes();
  fetchMock.get(fetchChartEndpoint, { id: 1, dashboards: [1] });
  fetchMock.get(`glob:*/api/v1/dashboard/${dashboardId}`, {
    result: {
      id: dashboardId,
      dashboard_title: 'Managed Dashboard',
      owners: [{ id: 1 }],
      is_managed_externally: true,
    },
  });

  const store = mockStore({
    ...initialState,
    explore: {
      ...initialState.explore,
      slice: {
        ...initialState.explore.slice,
        dashboards: [dashboardId],
      },
    },
  });

  const { queryByTestId } = setup(
    {
      ...defaultProps,
      dashboardId,
    },
    store,
  );

  await waitFor(() => {
    expect(
      fetchMock.callHistory.calls(`glob:*/api/v1/dashboard/${dashboardId}`),
    ).toHaveLength(1);
  });

  const selectInput = queryByTestId('mock-async-select') as HTMLInputElement;
  expect(selectInput).toBeInTheDocument();
  // Assert on what the user actually sees: the externally managed dashboard
  // must never appear as the selected value.
  expect(selectInput.value).toBe('');
  expect(
    fetchMock.callHistory.calls(`glob:*/api/v1/dashboard/${dashboardId}/tabs`),
  ).toHaveLength(0);
});

// ZetaIQ: a chart created or edited from a dashboard is saved to that dashboard only.
test('locks the dashboard picker to the dashboard Explore was opened from', async () => {
  const dashboardId = 1;
  fetchMock.removeRoutes();
  fetchMock.get(fetchChartEndpoint, { id: 1, dashboards: [] });
  fetchMock.get(`glob:*/api/v1/dashboard/${dashboardId}/tabs`, {
    result: { tab_tree: [] },
  });
  fetchMock.get(`glob:*/api/v1/dashboard/${dashboardId}`, {
    result: {
      id: dashboardId,
      dashboard_title: 'Fleet health',
      owners: [{ id: 1 }],
    },
  });
  const admin = {
    userId: 1,
    username: 'admin',
    isActive: true,
    permissions: {},
    roles: { Admin: [['can_write', 'Dashboard']] },
  };
  const { getByTestId } = setup(
    { ...defaultProps, dashboardId },
    mockStore({ ...initialState, user: admin }),
  );

  const select = getByTestId('mock-async-select') as HTMLInputElement;
  await waitFor(() => expect(select.value).toBe('Fleet health'));
  expect(select).toBeDisabled();
  expect(select).toHaveAttribute('data-allow-new', 'false');
});

test('leaves the dashboard picker open when Explore was not opened from a dashboard', () => {
  const { getByTestId } = setup();
  const select = getByTestId('mock-async-select');
  expect(select).not.toBeDisabled();
  expect(select).toHaveAttribute('data-allow-new', 'true');
});

test('loadDashboards includes is_managed_externally filter', async () => {
  const dashboardListEndpoint = `glob:*/api/v1/dashboard/?q=*`;

  fetchMock.removeRoutes();
  fetchMock.clearHistory();
  fetchMock.get(fetchChartEndpoint, { id: 1, dashboards: [1] });
  fetchMock.get(dashboardListEndpoint, {
    result: [{ id: 1, dashboard_title: 'Test' }],
    count: 1,
  });
  fetchMock.get(fetchDashboardEndpoint, {
    result: [{ id: 'id', dashboard_title: 'dashboard title' }],
  });

  setup();

  await waitFor(() => expect(mockLoadDashboards).toBeDefined());
  await mockLoadDashboards!('test', 0, 25);

  const calls = fetchMock.callHistory.calls(dashboardListEndpoint);
  const lastCall = calls[calls.length - 1];
  expect(lastCall.url).toContain('is_managed_externally');
});

test('disables overwrite option for new slice', () => {
  const { getByRole } = setup(
    {},
    mockStore({
      ...initialState,
      explore: {
        ...initialState.explore,
        slice: null,
      },
    }),
  );
  expect(getByRole('radio', { name: 'Save (Overwrite)' })).toBeDisabled();
});

test('defaults to Save As for new chart even when can_overwrite is true', () => {
  const { getByRole } = setup(
    {},
    mockStore({
      ...initialState,
      explore: {
        ...initialState.explore,
        slice: null,
        can_overwrite: true,
      },
    }),
  );
  expect(getByRole('radio', { name: 'Save (Overwrite)' })).toBeDisabled();
  expect(getByRole('radio', { name: 'Save as...' })).toBeChecked();
});

test('disables overwrite option for non-editor', () => {
  const { getByRole, getByText } = setup(
    {},
    mockStore({
      ...initialState,
      explore: {
        ...initialState.explore,
        slice: {
          ...initialState.explore.slice,
          editors: [{ id: 999 }],
        },
      },
    }),
  );
  expect(getByRole('radio', { name: 'Save (Overwrite)' })).toBeDisabled();
  expect(
    getByText(
      'Must be a chart editor to overwrite this chart. Save as a new chart instead.',
    ),
  ).toBeInTheDocument();
});

test('disables overwrite option for externally managed slice', () => {
  const { getByRole, getByText } = setup(
    {},
    mockStore({
      ...initialState,
      explore: {
        ...initialState.explore,
        slice: {
          ...initialState.explore.slice,
          is_managed_externally: true,
        },
      },
    }),
  );
  expect(getByRole('radio', { name: 'Save (Overwrite)' })).toBeDisabled();
  expect(
    getByText(
      "This chart is managed externally and can't be overwritten in Superset.",
    ),
  ).toBeInTheDocument();
});

test('enables overwrite option for admin non-editor', () => {
  const { getByRole } = setup(
    {},
    mockStore({
      ...initialState,
      user: {
        userId: 2,
        username: 'Admin2',
        roles: { Admin: Array(173) },
        permissions: {},
      },
    }),
  );
  expect(getByRole('radio', { name: 'Save (Overwrite)' })).toBeEnabled();
});

test('disables overwrite for an owner who is not an editor', () => {
  // Ownership alone does not confer overwrite. UpdateChartCommand gates on
  // raise_for_editorship, and is_editor resolves to admin or the user's
  // subjects intersected with editors/extra_editors -- owners are not
  // consulted -- so an owner who is not an editor is answered 403 by the API.
  // The modal previously enabled Save (Overwrite) for them anyway and only
  // surfaced the refusal after the request.
  //
  // editors is cleared explicitly: the shared fixture grants editorship to
  // subject 1, which would satisfy the gate by a different route and leave
  // this assertion passing whatever the owner handling did.
  const { getByRole } = setup(
    {},
    mockStore({
      ...initialState,
      explore: {
        ...initialState.explore,
        slice: {
          ...initialState.explore.slice,
          editors: [],
          owners: [{ id: 1 }],
        },
      },
      user: { userId: 1 },
    }),
  );
  expect(getByRole('radio', { name: 'Save (Overwrite)' })).toBeDisabled();
});

test('enables overwrite for an owner who is also an editor', () => {
  const { getByRole } = setup(
    {},
    mockStore({
      ...initialState,
      explore: {
        ...initialState.explore,
        slice: {
          ...initialState.explore.slice,
          editors: [{ id: 1 }],
          owners: [{ id: 1 }],
        },
      },
      user: { userId: 1 },
    }),
  );
  expect(getByRole('radio', { name: 'Save (Overwrite)' })).toBeEnabled();
});

test('updates slice name and selected dashboard', async () => {
  const dashboardId = mockEvent.value;
  const saveDataset = jest.fn().mockResolvedValue(undefined);
  const createDashboard = jest.fn().mockResolvedValue({ id: dashboardId });
  const saveSliceFailed = jest.fn();
  const setFormData = jest.fn();
  const createSlice = jest.fn().mockResolvedValue({ id: 1 });

  const { getByRole, getByTestId } = setup(
    {
      actions: {
        saveDataset,
        createDashboard,
        saveSliceFailed,
        setFormData,
        createSlice,
      },
    },
    queryStore,
  );

  fireEvent.change(getByTestId('new-chart-name'), mockEvent);
  fireEvent.change(getByTestId('new-dataset-name'), mockEvent);
  const selection = getByTestId('mock-async-select');
  fireEvent.change(selection, { target: { value: dashboardId } });

  expect(getByRole('button', { name: 'Save' })).toBeEnabled();

  fireEvent.click(getByRole('button', { name: 'Save' }));
  expect(saveDataset).toHaveBeenCalledWith(
    expect.objectContaining({
      datasourceName: mockEvent.target.value,
    }),
  );
  await waitFor(() =>
    expect(fetchMock.callHistory.calls(fetchDashboardEndpoint)).toHaveLength(1),
  );
  expect(fetchMock.callHistory.calls(fetchDashboardEndpoint)[0].url).toEqual(
    expect.stringContaining(`dashboard/${dashboardId}`),
  );
  expect(createSlice).toHaveBeenCalledWith(
    mockEvent.target.value,
    [dashboardId],
    expect.anything(),
  );
  // The form data is persisted before the Query is converted into a dataset,
  // so changeDatasource's rewrite is the last write to the store.
  expect(setFormData).toHaveBeenCalledTimes(1);
  expect(setFormData.mock.invocationCallOrder[0]).toBeLessThan(
    saveDataset.mock.invocationCallOrder[0],
  );
  expect(setFormData).toHaveBeenCalledWith(
    expect.not.objectContaining({ url_params: expect.anything() }),
  );
});

test('set dataset name when chart source is query', () => {
  const { getByTestId } = setup({}, queryStore);
  expect(getByTestId('new-dataset-name')).toHaveValue('test');
});

test('renders InfoTooltip icon next to Dataset Name label when datasource type is query', () => {
  const { getByTestId, getByText } = setup({}, queryStore);

  const datasetNameLabel = getByText('Dataset Name');
  expect(datasetNameLabel).toBeInTheDocument();

  const infoTooltip = getByTestId('info-tooltip-icon');
  expect(infoTooltip).toBeInTheDocument();

  const labelContainer = datasetNameLabel.parentElement;
  expect(labelContainer).toContainElement(infoTooltip);
});

test('createRedirectParams sets slice_id in the URLSearchParams', () => {
  const result = createRedirectParams(
    '?name=John&age=30',
    { id: 1 },
    'overwrite',
  );
  expect(result.get('slice_id')).toEqual('1');
  expect(result.get('save_action')).toEqual('overwrite');
});

test('createRedirectParams removes form_data_key from URL parameters', () => {
  // Test with form_data_key in the URL
  const urlWithFormDataKey = '?form_data_key=12345&other_param=value';
  const result = createRedirectParams(
    urlWithFormDataKey,
    { id: 1 },
    'overwrite',
  );

  // form_data_key should be removed
  expect(result.has('form_data_key')).toBe(false);
  // other parameters should remain
  expect(result.get('other_param')).toEqual('value');
  expect(result.get('slice_id')).toEqual('1');
  expect(result.get('save_action')).toEqual('overwrite');
});

test('disables tab selector when no dashboard selected', () => {
  const { getByRole, getByTestId } = setup();
  fireEvent.click(getByRole('radio', { name: 'Save as...' }));
  const tabSelector = getByTestId('mock-tree-select');
  expect(tabSelector).toBeInTheDocument();
  expect(tabSelector).toBeDisabled();
});

test('renders tab selector when saving as', async () => {
  const { getByRole, getByTestId } = setup();
  fireEvent.click(getByRole('radio', { name: 'Save as...' }));
  const selection = getByTestId('mock-async-select');
  fireEvent.change(selection, { target: { value: '1' } });
  const tabSelector = getByTestId('mock-tree-select');
  expect(tabSelector).toBeInTheDocument();
  expect(tabSelector).toBeDisabled();
});

test('chart placement logic finds row with available space', () => {
  // Test case 1: Row has space (8 + 4 = 12 <= 12)
  const positionJson1 = {
    tab1: {
      type: 'TABS',
      id: 'tab1',
      children: ['row1'],
    },
    row1: {
      type: 'ROW',
      id: 'row1',
      children: ['CHART-1'],
      meta: {},
    },
    'CHART-1': {
      type: 'CHART',
      id: 'CHART-1',
      meta: { width: 8 },
    },
  };

  // Test case 2: Row is full (12 + 4 = 16 > 12)
  const positionJson2 = {
    ...positionJson1,
    'CHART-1': {
      ...positionJson1['CHART-1'],
      meta: { width: 12 },
    },
  };

  // Test case 3: Multiple charts in row
  const positionJson3 = {
    tab1: {
      type: 'TABS',
      id: 'tab1',
      children: ['row1'],
    },
    row1: {
      type: 'ROW',
      id: 'row1',
      children: ['CHART-1', 'CHART-2'],
      meta: {},
    },
    'CHART-1': {
      type: 'CHART',
      id: 'CHART-1',
      meta: { width: 6 },
    },
    'CHART-2': {
      type: 'CHART',
      id: 'CHART-2',
      meta: { width: 4 },
    },
  };

  const findRowWithSpace = (
    positionJson: Record<string, any>,
    tabChildren: string[],
  ) => {
    for (const childKey of tabChildren) {
      const child = positionJson[childKey];
      if (child?.type === 'ROW') {
        const rowChildren = child.children || [];
        const totalWidth = rowChildren.reduce((sum: number, key: string) => {
          const component = positionJson[key];
          return sum + (component?.meta?.width || 0);
        }, 0);

        if (totalWidth + CHART_WIDTH <= GRID_COLUMN_COUNT) {
          return childKey;
        }
      }
    }
    return null;
  };

  // Test case 1: Should find row with space
  expect(findRowWithSpace(positionJson1, ['row1'])).toBe('row1');

  // Test case 2: Should not find row (full)
  expect(findRowWithSpace(positionJson2, ['row1'])).toBeNull();

  // Test case 3: Should not find row (6 + 4 = 10, adding 4 = 14 > 12)
  expect(findRowWithSpace(positionJson3, ['row1'])).toBeNull();
});

test('addChartToDashboard successfully adds chart to existing row with space', async () => {
  const dashboardId = 123;
  const chartId = 456;
  const tabId = 'TABS_ID';
  const sliceName = 'Test Chart';

  const positionJson = {
    [tabId]: {
      type: 'TABS',
      id: tabId,
      children: ['row1'],
    },
    row1: {
      type: 'ROW',
      id: 'row1',
      children: ['CHART-1'],
      meta: {},
    },
    'CHART-1': {
      type: 'CHART',
      id: 'CHART-1',
      meta: { width: 8, height: 50, chartId: 100 },
    },
  };

  const mockDashboard = {
    id: dashboardId,
    position_json: JSON.stringify(positionJson),
  };

  const { SupersetClient } = require('@superset-ui/core');
  const originalGet = SupersetClient.get;
  const originalPut = SupersetClient.put;

  SupersetClient.get = jest.fn().mockResolvedValueOnce({
    json: { result: mockDashboard },
  });

  SupersetClient.put = jest.fn().mockResolvedValueOnce({
    json: { result: mockDashboard },
  });

  const mockNanoid = jest.spyOn(require('nanoid'), 'nanoid');
  mockNanoid.mockReturnValue('test-id');

  try {
    await addChartToDashboard(dashboardId, chartId, tabId, sliceName);

    expect(SupersetClient.get).toHaveBeenCalledWith({
      endpoint: `/api/v1/dashboard/${dashboardId}`,
    });

    expect(SupersetClient.put).toHaveBeenCalledWith({
      endpoint: `/api/v1/dashboard/${dashboardId}`,
      headers: { 'Content-Type': 'application/json' },
      body: expect.stringContaining('position_json'),
    });

    const putCall = SupersetClient.put.mock.calls[0][0];
    const body = JSON.parse(putCall.body);
    const updatedPositionJson = JSON.parse(body.position_json);

    expect(updatedPositionJson[`CHART-${chartId}`]).toBeDefined();
    expect(updatedPositionJson[`CHART-${chartId}`].meta.chartId).toBe(chartId);
    expect(updatedPositionJson.row1.children).toContain(`CHART-${chartId}`);
  } finally {
    SupersetClient.get = originalGet;
    SupersetClient.put = originalPut;
    mockNanoid.mockRestore();
  }
});

test('addChartToDashboard creates new row when no existing row has space', async () => {
  const dashboardId = 123;
  const chartId = 456;
  const tabId = 'TABS_ID';
  const sliceName = 'Test Chart';

  const positionJson = {
    [tabId]: {
      type: 'TABS',
      id: tabId,
      children: ['row1'],
    },
    row1: {
      type: 'ROW',
      id: 'row1',
      children: ['CHART-1'],
      parents: ['ROOT_ID', 'GRID_ID', tabId],
      meta: {},
    },
    'CHART-1': {
      type: 'CHART',
      id: 'CHART-1',
      children: [],
      parents: ['ROOT_ID', 'GRID_ID', tabId, 'row1'],
      meta: {
        width: GRID_COLUMN_COUNT,
        height: 50,
        chartId: 100,
        sliceName: 'Existing Chart',
      },
    },
  };

  const mockDashboard = {
    id: dashboardId,
    position_json: JSON.stringify(positionJson),
  };

  const { SupersetClient } = require('@superset-ui/core');
  const originalGet = SupersetClient.get;
  const originalPut = SupersetClient.put;

  SupersetClient.get = jest.fn().mockResolvedValueOnce({
    json: { result: mockDashboard },
  });

  let putRequestBody: any = null;
  SupersetClient.put = jest.fn().mockImplementationOnce((request: any) => {
    putRequestBody = request;
    return Promise.resolve({
      json: { result: mockDashboard },
    });
  });

  const mockRowId = 'test-row-id';
  const mockNanoid = jest.spyOn(require('nanoid'), 'nanoid');
  mockNanoid.mockReturnValueOnce(mockRowId);

  try {
    await addChartToDashboard(dashboardId, chartId, tabId, sliceName);

    expect(SupersetClient.put).toHaveBeenCalled();
    const body = JSON.parse(putRequestBody.body);
    const updatedPositionJson = JSON.parse(body.position_json);

    expect(updatedPositionJson[`ROW-${mockRowId}`]).toBeDefined();
    expect(updatedPositionJson[`ROW-${mockRowId}`].type).toBe('ROW');

    expect(updatedPositionJson[tabId].children).toContain(`ROW-${mockRowId}`);

    expect(updatedPositionJson[`CHART-${chartId}`]).toBeDefined();
    expect(updatedPositionJson[`ROW-${mockRowId}`].children).toContain(
      `CHART-${chartId}`,
    );
  } finally {
    SupersetClient.get = originalGet;
    SupersetClient.put = originalPut;
    mockNanoid.mockRestore();
  }
});

test('addChartToDashboard handles empty position_json', async () => {
  const dashboardId = 123;
  const chartId = 456;
  const tabId = 'TABS_ID';
  const sliceName = 'Test Chart';

  const mockDashboard = {
    id: dashboardId,
    position_json: null,
  };

  const { SupersetClient } = require('@superset-ui/core');
  const originalGet = SupersetClient.get;
  const originalPut = SupersetClient.put;

  SupersetClient.get = jest.fn().mockResolvedValueOnce({
    json: { result: mockDashboard },
  });

  SupersetClient.put = jest.fn().mockResolvedValueOnce({
    json: { result: mockDashboard },
  });

  const mockNanoid = jest.spyOn(require('nanoid'), 'nanoid');
  mockNanoid.mockReturnValue('test-id');

  try {
    await expect(
      addChartToDashboard(dashboardId, chartId, tabId, sliceName),
    ).rejects.toThrow(`Tab ${tabId} not found in positionJson`);
  } finally {
    SupersetClient.get = originalGet;
    SupersetClient.put = originalPut;
    mockNanoid.mockRestore();
  }
});

// ZetaIQ: the `explore.save.folder` extension renders in the dialog and picks the folders the save
// creates things in (save-paths spec §7.4).
const registerSaveFolder = (
  value: { chart: string | null; dashboard: string | null; valid: boolean } = {
    chart: 'Plant A',
    dashboard: null,
    valid: true,
  },
) => {
  sessionStorage.clear();
  const seen: ExploreSaveFolderProps[] = [];
  getExtensionsRegistry().set('explore.save.folder', props => {
    seen.push(props);
    const { onChange } = props;
    useEffect(() => {
      onChange(value);
    }, [onChange]);
    return <div data-test="save-folder-slot" />;
  });
  return seen;
};

const tableStore = () =>
  mockStore({
    ...initialState,
    explore: { ...initialState.explore, datasource: { type: 'table' } },
  });

const saveAsNewChart = (store: ReturnType<typeof mockStore>) => {
  const createSlice = jest.fn().mockResolvedValue({ id: 42 });
  const utils = setup(
    {
      ...defaultProps,
      actions: {
        ...defaultProps.actions,
        setFormData: jest.fn(),
        createSlice,
      },
    },
    store,
  );
  fireEvent.click(utils.getByRole('radio', { name: 'Save as...' }));
  fireEvent.change(utils.getByTestId('new-chart-name'), {
    target: { value: 'Copy' },
  });
  fireEvent.click(utils.getByRole('button', { name: 'Save' }));
  return createSlice;
};

const hidden = (store: ReturnType<typeof mockStore>) =>
  store
    .getActions()
    .some(
      ({ type, isVisible }) =>
        type === saveModalActions.SET_SAVE_CHART_MODAL_VISIBILITY && !isVisible,
    );

afterEach(() => getExtensionsRegistry().set('explore.save.folder', undefined));

test('the explore.save.folder extension renders with the chart, action and dashboards', async () => {
  const seen = registerSaveFolder();
  const { getByTestId, getByRole } = setup();
  expect(getByTestId('save-folder-slot')).toBeInTheDocument();

  fireEvent.click(getByRole('radio', { name: 'Save as...' }));
  expect(seen[seen.length - 1]).toEqual(
    expect.objectContaining({
      chartId: 1,
      action: 'saveas',
      sourceChartId: 1,
      dashboardIds: [],
    }),
  );

  fireEvent.change(getByTestId('mock-async-select'), {
    target: { value: 'New dashboard' },
  });
  expect(seen[seen.length - 1].dashboardIds).toEqual([]);
});

test('the explore.save.folder extension gets the chosen dashboard id', async () => {
  const dashboardId = 7;
  fetchMock.removeRoutes();
  fetchMock.get(`glob:*/api/v1/dashboard/${dashboardId}/tabs`, {
    result: { tab_tree: [] },
  });
  fetchMock.get(`glob:*/api/v1/dashboard/${dashboardId}`, {
    result: {
      id: dashboardId,
      dashboard_title: 'Plant A',
      owners: [{ id: 1 }],
    },
  });
  const seen = registerSaveFolder();
  const admin = {
    userId: 1,
    username: 'admin',
    isActive: true,
    permissions: {},
    roles: { Admin: [['can_write', 'Dashboard']] },
  };
  setup(
    { ...defaultProps, dashboardId },
    mockStore({ ...initialState, user: admin }),
  );
  await waitFor(() =>
    expect(seen[seen.length - 1].dashboardIds).toEqual([dashboardId]),
  );
});

test('a new chart passes no chart ids to the explore.save.folder extension', () => {
  const seen = registerSaveFolder();
  setup(
    defaultProps,
    mockStore({
      ...initialState,
      explore: { ...initialState.explore, slice: null },
    }),
  );
  expect(seen[seen.length - 1]).toEqual(
    expect.objectContaining({
      chartId: null,
      action: 'saveas',
      sourceChartId: null,
    }),
  );
});

test('a new chart is created in the folder the extension picked', async () => {
  const store = tableStore();
  registerSaveFolder();
  const createSlice = saveAsNewChart(store);
  await waitFor(() => expect(hidden(store)).toBe(true));
  expect(createSlice).toHaveBeenCalledWith('Copy', [], null, 'Plant A');
});

test('Save waits for the extension to report a valid folder', () => {
  registerSaveFolder({ chart: null, dashboard: null, valid: false });
  const { getByRole } = setup();
  fireEvent.click(getByRole('radio', { name: 'Save as...' }));
  expect(getByRole('button', { name: 'Save' })).toBeDisabled();
});

// Review Focus 4: overwriting a chart while adding it to a new dashboard folders only the dashboard.
test('overwrite with a new dashboard sends the header only on the dashboard', async () => {
  const store = mockStore({
    ...initialState,
    explore: {
      ...initialState.explore,
      datasource: { type: 'table' },
      slice: {
        ...initialState.explore.slice,
        editors: [{ id: 1 }],
        owners: [{ id: 1 }],
      },
    },
    user: { userId: 1 },
  });
  registerSaveFolder({ chart: 'Plant A', dashboard: 'Dash F', valid: true });
  const createDashboard = jest.fn().mockResolvedValue({ id: 9 });
  const updateSlice = jest.fn().mockResolvedValue({ id: 1 });
  fetchMock.get('glob:*/api/v1/dashboard/9', {
    result: { id: 9, dashboard_title: 'New dashboard', owners: [] },
  });
  const utils = setup(
    {
      ...defaultProps,
      actions: {
        ...defaultProps.actions,
        setFormData: jest.fn(),
        createDashboard,
        updateSlice,
        getSliceDashboards: jest.fn().mockResolvedValue([]),
      },
    },
    store,
  );
  fireEvent.click(utils.getByRole('radio', { name: 'Save (Overwrite)' }));
  fireEvent.change(utils.getByTestId('new-chart-name'), {
    target: { value: 'Overwritten' },
  });
  fireEvent.change(utils.getByTestId('mock-async-select'), {
    target: { value: 'New dashboard' },
  });
  expect(utils.getByRole('radio', { name: 'Save (Overwrite)' })).toBeChecked();
  expect(utils.getByRole('button', { name: 'Save' })).toBeEnabled();
  fireEvent.click(utils.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(createDashboard).toHaveBeenCalled());
  await waitFor(() => expect(updateSlice).toHaveBeenCalled());
  expect(createDashboard).toHaveBeenCalledWith(expect.anything(), 'Dash F');
  expect(updateSlice.mock.calls[0]).toHaveLength(4); // no folder for an overwrite
});

test('a chart that fails after its new dashboard was created removes that empty dashboard', async () => {
  const store = tableStore();
  registerSaveFolder({ chart: 'Plant A', dashboard: 'Dash F', valid: true });
  const del = jest
    .spyOn(SupersetClient, 'delete')
    .mockResolvedValue({} as any);
  fetchMock.get('glob:*/api/v1/dashboard/9', {
    result: { id: 9, dashboard_title: 'New dashboard', owners: [] },
  });
  const utils = setup(
    {
      ...defaultProps,
      actions: {
        ...defaultProps.actions,
        setFormData: jest.fn(),
        createDashboard: jest.fn().mockResolvedValue({ id: 9 }),
        createSlice: jest.fn().mockRejectedValue(new Error('400')),
      },
    },
    store,
  );
  fireEvent.click(utils.getByRole('radio', { name: 'Save as...' }));
  fireEvent.change(utils.getByTestId('new-chart-name'), {
    target: { value: 'Copy' },
  });
  fireEvent.change(utils.getByTestId('mock-async-select'), {
    target: { value: 'New dashboard' },
  });
  fireEvent.click(utils.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(del).toHaveBeenCalledWith({ endpoint: '/api/v1/dashboard/9' }),
  );
  del.mockRestore();
});

test('no folder field without the explore.save.folder extension', () => {
  const { queryByTestId } = setup();
  expect(queryByTestId('save-folder-slot')).not.toBeInTheDocument();
});

test('addChartToDashboard sends If-Match and, refused once, rebuilds on a fresh read', async () => {
  const tab = (children: string[]) => ({
    TAB: { type: 'TAB', id: 'TAB', children },
  });
  // Someone else added ROW-theirs between the first read and the PUT.
  const reads = [
    { layout: tab([]), etag: '"v1:access"' },
    {
      layout: {
        ...tab(['ROW-theirs']),
        'ROW-theirs': { type: 'ROW', id: 'ROW-theirs', children: [] },
      },
      etag: '"v2:access"',
    },
  ];
  const get = jest
    .spyOn(SupersetClient, 'get')
    .mockImplementation((async () => {
      const { layout, etag } = reads.shift()!;
      return {
        json: { result: { id: 1, position_json: JSON.stringify(layout) } },
        response: new Response('{}', { headers: { ETag: etag } }),
      };
    }) as any);
  const put = jest
    .spyOn(SupersetClient, 'put')
    .mockRejectedValueOnce(new Response('{}', { status: 412 }))
    .mockResolvedValueOnce({ json: {} } as any);

  await addChartToDashboard(1, 9, 'TAB', 'Mine');

  expect(get).toHaveBeenCalledTimes(2);
  expect(put.mock.calls.map(([req]: any) => req.headers['If-Match'])).toEqual([
    '"v1"',
    '"v2"',
  ]);
  const sent = JSON.parse(JSON.parse(put.mock.calls[1][0].body!).position_json);
  expect(sent['ROW-theirs']).toBeDefined();
  expect(sent['CHART-9']).toBeDefined();
  get.mockRestore();
  put.mockRestore();
});

test('addChartToDashboard gives up after a second 412', async () => {
  const get = jest.spyOn(SupersetClient, 'get').mockResolvedValue({
    json: {
      result: {
        id: 1,
        position_json: JSON.stringify({
          TAB: { type: 'TAB', id: 'TAB', children: [] },
        }),
      },
    },
    response: new Response('{}', { headers: { ETag: '"v:access"' } }),
  } as any);
  const put = jest
    .spyOn(SupersetClient, 'put')
    .mockRejectedValue(new Response('{}', { status: 412 }));

  await expect(addChartToDashboard(1, 9, 'TAB', 'Mine')).rejects.toBeTruthy();
  expect(put).toHaveBeenCalledTimes(2);
  get.mockRestore();
  put.mockRestore();
});

const staleSetup = (
  // the chart GET answers with the version saved now
  freshHeaders: Record<string, string> = { ETag: '"now:access"' },
  newDashboard?: string,
) => {
  fetchMock.removeRoutes();
  fetchMock.get('glob:*/api/v1/chart/1', {
    body: { result: { id: 1 } },
    headers: freshHeaders,
  });
  fetchMock.get('glob:*/api/v1/dashboard/7', {
    body: { result: { id: 7, dashboard_title: newDashboard } },
  });
  const actions = {
    setFormData: jest.fn(),
    getSliceDashboards: jest.fn().mockResolvedValue([]),
    saveSliceFailed: jest.fn(),
    updateSlice: jest
      .fn()
      .mockRejectedValueOnce(
        new StaleSaveError({
          changedBy: 'Priya',
          changedAt: 'Nov 17, 2026 10:00 AM',
          lines: ['Priya changed: chart settings'],
        }),
      )
      .mockResolvedValue({ id: 1 }),
    createSlice: jest.fn().mockResolvedValue({ id: 2 }),
    createDashboard: jest.fn().mockResolvedValue({ id: 7 }),
  };
  const view = setup(
    { ...defaultProps, actions, sliceName: 'title' },
    mockStore({
      ...initialState,
      explore: { ...initialState.explore, datasource: { type: 'table' } },
    }),
  );
  fireEvent.click(view.getByRole('radio', { name: 'Save (Overwrite)' }));
  if (newDashboard) {
    fireEvent.change(view.getByTestId('mock-async-select'), {
      target: { value: newDashboard },
    });
  }
  fireEvent.click(view.getByRole('button', { name: 'Save' }));
  return { ...view, actions };
};

test('a refused chart overwrite shows who changed what', async () => {
  const { findByText, getByText } = staleSetup();

  expect(
    await findByText('This chart was changed after you opened it'),
  ).toBeInTheDocument();
  expect(
    getByText('Changed by Priya at Nov 17, 2026 10:00 AM.'),
  ).toBeInTheDocument();
  expect(getByText('Priya changed: chart settings')).toBeInTheDocument();
});

test('chart Overwrite re-reads the version and resends with it', async () => {
  const { findByRole, actions } = staleSetup();

  fireEvent.click(
    await findByRole('button', { name: 'Overwrite their changes' }),
  );

  await waitFor(() => expect(actions.updateSlice).toHaveBeenCalledTimes(2));
  expect(actions.updateSlice.mock.calls[1][0].version_uuid).toBe('now');
  expect(fetchMock.callHistory.calls('glob:*/api/v1/chart/1')).toHaveLength(1);
});

test('a chart Overwrite that fails leaves the chart version for the next Save', async () => {
  const { findByRole, getByRole, actions } = staleSetup();
  const overwrite = await findByRole('button', {
    name: 'Overwrite their changes',
  });
  actions.updateSlice
    .mockReset()
    .mockRejectedValueOnce(new Response('{}', { status: 500 }))
    .mockResolvedValue({ id: 1 });

  fireEvent.click(overwrite);
  await waitFor(() => expect(actions.updateSlice).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(getByRole('button', { name: 'Save' })).toBeEnabled(),
  );
  fireEvent.click(getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(actions.updateSlice).toHaveBeenCalledTimes(2));
  // the retry carried the version saved now; the next Save the one loaded
  expect(actions.updateSlice.mock.calls[0][0].version_uuid).toBe('now');
  expect(actions.updateSlice.mock.calls[1][0]).toEqual(
    initialState.explore.slice,
  );
});

test('chart Save as a copy uses save-as', async () => {
  const { findByRole, actions } = staleSetup();

  fireEvent.click(await findByRole('button', { name: 'Save as a copy' }));

  await waitFor(() => expect(actions.createSlice).toHaveBeenCalledTimes(1));
  expect(actions.updateSlice).toHaveBeenCalledTimes(1);
});

test('a chart Overwrite whose fresh read has no ETag sends no save', async () => {
  const { findByRole, actions } = staleSetup({});

  fireEvent.click(
    await findByRole('button', { name: 'Overwrite their changes' }),
  );

  await waitFor(() => expect(actions.saveSliceFailed).toHaveBeenCalled());
  expect(actions.updateSlice).toHaveBeenCalledTimes(1);
});

test('a refused overwrite into a new dashboard reuses it on Overwrite', async () => {
  const { findByRole, actions } = staleSetup(undefined, 'Fresh dashboard');

  fireEvent.click(
    await findByRole('button', { name: 'Overwrite their changes' }),
  );

  await waitFor(() => expect(actions.updateSlice).toHaveBeenCalledTimes(2));
  expect(actions.createDashboard).toHaveBeenCalledTimes(1);
  expect(actions.updateSlice.mock.calls[1][1]).toEqual(
    actions.updateSlice.mock.calls[0][1],
  );
});

test('a refused overwrite into a new dashboard reuses it on Save as a copy', async () => {
  const { findByRole, actions } = staleSetup(undefined, 'Fresh dashboard');

  fireEvent.click(await findByRole('button', { name: 'Save as a copy' }));

  await waitFor(() => expect(actions.createSlice).toHaveBeenCalledTimes(1));
  expect(actions.createDashboard).toHaveBeenCalledTimes(1);
});

// ZetaIQ: a chart made from a dashboard being edited (?zeta_draft) is attached by that dashboard's
// own Save: the dialog names the dashboard but links nothing, records the chart in the draft and
// goes back to the edit (src/dashboard/util/editDraft).
const editDraftOf = (over: Partial<EditDraft> = {}): EditDraft => ({
  key: 'd5',
  dashboardId: 5,
  title: 'Fleet health',
  folder: null,
  layout: {},
  info: {},
  base: null,
  returnPath: '/superset/dashboard/5/?edit=true&zeta_draft=d5',
  createdChartIds: [],
  pendingChartIds: [],
  ...over,
});

/** Opens the dialog from a draft, as Save as; `save` then clicks the button (the form gives way to a spinner). */
const openFromDraft = (draft: EditDraft | null = editDraftOf()) => {
  window.history.replaceState(
    null,
    '',
    `/explore/?zeta_draft=${draft?.key ?? 'gone'}`,
  );
  const store = tableStore();
  const seen = registerSaveFolder(); // clears the tab's storage
  if (draft) saveDraft(draft);
  // the recent dashboard must not be picked instead
  sessionStorage.setItem('save_chart_recent_dashboard', '10');
  const createSlice = jest.fn().mockResolvedValue({ id: 42 });
  const utils = setup(
    {
      ...defaultProps,
      actions: {
        ...defaultProps.actions,
        setFormData: jest.fn(),
        createSlice,
      },
    },
    store,
  );
  fireEvent.click(utils.getByRole('radio', { name: 'Save as...' }));
  fireEvent.change(utils.getByTestId('new-chart-name'), {
    target: { value: 'Copy' },
  });
  const save = (button: 'Save' | 'Save & go to dashboard') =>
    fireEvent.click(utils.getByRole('button', { name: button }));
  return { ...utils, createSlice, seen, store, save };
};

afterEach(() => {
  window.history.replaceState(null, '', '/');
  sessionStorage.clear();
});

test('from a dashboard being edited: shown, locked, nothing linked, and back to the edit', async () => {
  const { getByTestId, createSlice, seen, save } = openFromDraft();
  const select = getByTestId('mock-async-select') as HTMLInputElement;
  expect(select.value).toBe('Fleet health');
  expect(select).toBeDisabled();
  expect(seen[seen.length - 1]).toMatchObject({
    dashboardIds: [5],
    dashboardPath: null,
  });
  save('Save & go to dashboard');
  await waitFor(() => expect(createSlice).toHaveBeenCalled());
  expect(createSlice).toHaveBeenCalledWith('Copy', [], null, 'Plant A');
  await waitFor(() =>
    expect(window.location.pathname + window.location.search).toBe(
      '/superset/dashboard/5/?edit=true&zeta_draft=d5',
    ),
  );
  expect(readDraft('d5')).toMatchObject({
    createdChartIds: [42],
    pendingChartIds: [42],
  });
  // nothing asked of (or written to) the stored dashboard
  expect(fetchMock.callHistory.calls(fetchDashboardEndpoint)).toHaveLength(0);
});

test('from a dashboard being edited, a plain Save records the chart and stays in Explore', async () => {
  const { createSlice, store, save } = openFromDraft();
  save('Save');
  await waitFor(() => expect(hidden(store)).toBe(true));
  expect(createSlice).toHaveBeenCalledWith('Copy', [], null, 'Plant A');
  expect(window.location.pathname).toBe('/explore/');
  expect(window.location.search).toContain('zeta_draft=d5');
  expect(readDraft('d5')?.createdChartIds).toEqual([42]);
});

test('a chart for a dashboard not stored yet starts in its folder and goes back to it', async () => {
  const { createSlice, seen, save } = openFromDraft(
    editDraftOf({
      key: 'u-1',
      dashboardId: 0,
      title: '[ untitled dashboard ]',
      folder: 'Ops',
      returnPath: '/superset/dashboard/new/?edit=true&folder=Ops&zeta_draft=u-1',
    }),
  );
  expect(seen[seen.length - 1]).toMatchObject({
    dashboardIds: [],
    dashboardPath: 'Ops',
  });
  save('Save & go to dashboard');
  await waitFor(() => expect(createSlice).toHaveBeenCalled());
  await waitFor(() =>
    expect(window.location.pathname + window.location.search).toBe(
      '/superset/dashboard/new/?edit=true&folder=Ops&zeta_draft=u-1',
    ),
  );
  expect(readDraft('u-1')?.createdChartIds).toEqual([42]);
});

test('a draft that is gone (another tab) saves the chart with no dashboard', async () => {
  const { getByTestId, createSlice, store, save } = openFromDraft(null);
  const select = getByTestId('mock-async-select') as HTMLInputElement;
  expect(select.value).toBe('');
  expect(select).toBeEnabled();
  save('Save');
  await waitFor(() => expect(hidden(store)).toBe(true));
  expect(createSlice).toHaveBeenCalledWith('Copy', [], null, 'Plant A');
  expect(fetchMock.callHistory.calls(fetchDashboardEndpoint)).toHaveLength(0);
});
