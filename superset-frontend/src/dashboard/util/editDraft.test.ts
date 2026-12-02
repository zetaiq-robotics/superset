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
 * ZetaIQ: the unsaved edit carried across a trip to the chart editor.
 */
import { SupersetClient } from '@superset-ui/core';
import { logging } from '@apache-superset/core/utils';
import { DASHBOARD_HEADER_ID } from 'src/dashboard/util/constants';
import type { RootState } from 'src/dashboard/types';
import { hydrateDashboard } from 'src/dashboard/actions/hydrate';
import {
  chartIdsOf,
  clearDraft,
  dropPageDraft,
  EditDraft,
  openDraft,
  readDraft,
  recordCreatedChart,
  saveDraft,
  settlePageDraft,
  withDraft,
} from './editDraft';

const chartAt = (id: string, chartId: number) => ({
  [id]: { id, type: 'CHART', children: [], meta: { chartId } },
});

const draft = (over: Partial<EditDraft> = {}): EditDraft => ({
  key: 'd5',
  dashboardId: 5,
  title: 'Edited',
  folder: null,
  layout: { ...chartAt('CHART-a', 11) },
  info: { css: '.x{}', metadata: { color_scheme: 'bnbColors' } },
  base: 'v1',
  returnPath: '/superset/dashboard/5/?edit=true&zeta_draft=d5',
  createdChartIds: [],
  pendingChartIds: [],
  ...over,
});

const goTo = (search: string) =>
  window.history.replaceState(null, '', `/superset/dashboard/5/${search}`);

afterEach(() => {
  sessionStorage.clear();
  jest.restoreAllMocks();
  goTo('');
});

test('a saved draft reads back; a cleared or broken one reads as none', () => {
  saveDraft(draft());
  expect(readDraft('d5')?.title).toBe('Edited');
  clearDraft('d5');
  expect(readDraft('d5')).toBeNull();
  sessionStorage.setItem('zeta_draft:d5', '{not json');
  expect(readDraft('d5')).toBeNull();
  expect(readDraft(null)).toBeNull();
});

test('a full session storage behaves as no draft', () => {
  jest.spyOn(logging, 'warn').mockImplementation(() => {});
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  expect(saveDraft(draft())).toBe(false);
  expect(readDraft('d5')).toBeNull();
});

test('created charts accumulate, once each, and wait to be placed', () => {
  saveDraft(draft());
  recordCreatedChart('d5', 21);
  recordCreatedChart('d5', 22);
  recordCreatedChart('d5', 21);
  expect(readDraft('d5')).toMatchObject({
    createdChartIds: [21, 22],
    pendingChartIds: [21, 22],
  });
  recordCreatedChart('gone', 1); // no draft: nothing to record into
  expect(readDraft('gone')).toBeNull();
});

const editorState = (over: Record<string, unknown> = {}) =>
  ({
    dashboardInfo: {
      id: 5,
      dashboard_title: 'Stored title',
      css: '.x{}',
      slug: null,
      metadata: { native_filter_configuration: [{ id: 'f1' }] },
      versions: { base: 'v1', latest: 'v1' },
      ...over,
    },
    dashboardState: { colorScheme: 'bnbColors', colorNamespace: null },
    dashboardLayout: {
      present: {
        ...chartAt('CHART-a', 11),
        [DASHBOARD_HEADER_ID]: { meta: { text: 'Edited title' } },
      },
    },
  }) as unknown as RootState;

test('opening a draft snapshots the edit and marks the page so Back returns to it', () => {
  goTo('?foo=1');
  const url = openDraft(editorState());
  expect(url).toBe('/chart/add?zeta_draft=d5');
  expect(window.location.search).toBe('?foo=1&edit=true&zeta_draft=d5');
  expect(readDraft('d5')).toMatchObject({
    dashboardId: 5,
    title: 'Edited title',
    base: 'v1',
    returnPath: '/superset/dashboard/5/?foo=1&edit=true&zeta_draft=d5',
    info: {
      css: '.x{}',
      metadata: {
        native_filter_configuration: [{ id: 'f1' }],
        color_scheme: 'bnbColors',
      },
    },
  });
});

test('a new dashboard is keyed by its uuid and keeps its folder; earlier charts stay recorded', () => {
  window.history.replaceState(
    null,
    '',
    '/superset/dashboard/new/?edit=true&folder=Ops%2FFloor',
  );
  saveDraft(draft({ key: 'u-1', createdChartIds: [21], pendingChartIds: [21] }));
  const url = openDraft(editorState({ id: 0, isNew: true, uuid: 'u-1' }));
  expect(url).toBe('/chart/add?zeta_draft=u-1');
  expect(readDraft('u-1')).toMatchObject({
    dashboardId: 0,
    folder: 'Ops/Floor',
    createdChartIds: [21],
    // placed on the layout by now: the snapshot holds it
    pendingChartIds: [],
  });
});

test('withDraft restores the edit: its layout, title and info, the charts on it and the new ones', async () => {
  const get = jest.spyOn(SupersetClient, 'get').mockResolvedValue({
    json: {
      result: [
        {
          id: 12,
          params: '{"viz_type":"table","metric":"m"}',
          slice_name: 'Dragged in',
          url: '/explore/?slice_id=12',
          viz_type: 'table',
          datasource_id: 3,
          datasource_type: 'table',
          description: null,
          description_markeddown: '',
          editors: [{ id: 1 }],
          changed_on_delta_humanized: 'now',
          changed_on_utc: '2026-12-01T00:00:00',
        },
        {
          id: 21,
          params: '{"viz_type":"line"}',
          slice_name: 'Made here',
          url: '/explore/?slice_id=21',
          viz_type: 'line',
          datasource_id: 4,
          datasource_type: 'table',
          editors: [],
          changed_on_utc: '2026-12-01T00:00:00',
        },
      ],
    },
  } as any);
  const stored = {
    id: 5,
    dashboard_title: 'Stored',
    css: '',
    metadata: {},
    position_data: {},
    etag: 'v2',
  };
  const linked = [
    { id: 11, slice_id: 11, form_data: { slice_id: 11 } },
    // removed in the edit: it must not come back
    { id: 13, slice_id: 13, form_data: { slice_id: 13 } },
  ];
  const d = draft({
    layout: {
      ROOT_ID: { type: 'ROOT', id: 'ROOT_ID', children: ['GRID_ID'] },
      GRID_ID: {
        type: 'GRID',
        id: 'GRID_ID',
        children: ['ROW-1'],
        parents: ['ROOT_ID'],
      },
      'ROW-1': {
        type: 'ROW',
        id: 'ROW-1',
        children: ['CHART-a', 'CHART-b'],
        parents: ['ROOT_ID', 'GRID_ID'],
      },
      ...chartAt('CHART-a', 11),
      ...chartAt('CHART-b', 12),
    },
    createdChartIds: [21],
    pendingChartIds: [21],
  });

  const out = await withDraft(d, stored as any, linked as any);

  expect(String(get.mock.calls[0][0].endpoint)).toContain(
    "value:!(12,21)",
  );
  expect(out.dashboard).toMatchObject({
    id: 5,
    dashboard_title: 'Edited',
    css: '.x{}',
    metadata: { color_scheme: 'bnbColors' },
    // the version the edits started from: a newer save is still caught
    etag: 'v1',
  });
  // the new chart is on the layout itself, in a new row on the grid
  const placed = out.dashboard.position_data as Record<string, any>;
  expect(chartIdsOf(placed)).toEqual([11, 12, 21]);
  expect(placed.GRID_ID.children).toHaveLength(2);
  expect(out.charts.map(c => c.id)).toEqual([11, 12, 21]);
  expect(out.charts[1]).toMatchObject({
    slice_id: 12,
    slice_name: 'Dragged in',
    form_data: {
      slice_id: 12,
      viz_type: 'table',
      metric: 'm',
      datasource: '3__table',
    },
  });
  expect(out.datasources).toEqual(['3__table', '4__table']);
});

// Live 2026-12-02: a chart made from a new dashboard was in its charts but not on its (empty) grid.
test.each([
  ['a new dashboard', 0, 'u-1'],
  ['a stored dashboard', 5, 'd5'],
])(
  'restoring %s puts a chart made for it on the grid',
  async (_label, dashboardId, key) => {
    jest.spyOn(SupersetClient, 'get').mockResolvedValue({
      json: {
        result: [
          {
            id: 99,
            params: '{"viz_type":"table"}',
            slice_name: 'Draft check chart',
            url: '/explore/?slice_id=99',
            viz_type: 'table',
            datasource_id: 3,
            datasource_type: 'table',
            changed_on_utc: '2026-12-02T00:00:00',
          },
        ],
      },
    } as any);
    // a new dashboard's layout as the editor holds it, kept by openDraft
    const layout = {
      DASHBOARD_VERSION_KEY: 'v2',
      ROOT_ID: { type: 'ROOT', id: 'ROOT_ID', children: ['GRID_ID'] },
      GRID_ID: {
        type: 'GRID',
        id: 'GRID_ID',
        children: [],
        parents: ['ROOT_ID'],
      },
      HEADER_ID: { id: 'HEADER_ID', type: 'HEADER', meta: { text: 'New' } },
    };
    const restored = await withDraft(
      draft({
        key,
        dashboardId,
        layout,
        createdChartIds: [99],
        pendingChartIds: [99],
      }),
      { id: dashboardId, metadata: {}, position_data: null } as any,
      [],
    );
    const dispatch = jest.fn((action: unknown) => action);
    const action = hydrateDashboard({
      history: { replace: jest.fn() },
      dashboard: restored.dashboard,
      charts: restored.charts,
      dataMask: {},
      activeTabs: null,
      chartStates: null,
      editMode: true,
    } as any)(dispatch as any, (() => ({
      user: { roles: {}, userId: 1 },
      common: { conf: {} },
      dashboardState: {},
    })) as any) as any;

    const present = action.data.dashboardLayout.present;
    const holder = Object.values(present).find(
      (item: any) => item?.type === 'CHART' && item.meta?.chartId === 99,
    ) as any;
    expect(holder).toBeDefined();
    const row = present[holder.parents[holder.parents.length - 1]];
    expect(row.type).toBe('ROW');
    expect(present.GRID_ID.children).toContain(row.id);
    // the draft itself is not changed by the restore
    expect(layout.GRID_ID.children).toEqual([]);
  },
);

test('withDraft asks for nothing when every chart is already linked', async () => {
  const get = jest.spyOn(SupersetClient, 'get');
  const out = await withDraft(
    draft(),
    { id: 5, metadata: {}, position_data: null } as any,
    [{ id: 11, slice_id: 11, form_data: { slice_id: 11 } }] as any,
  );
  expect(get).not.toHaveBeenCalled();
  expect(out.charts).toHaveLength(1);
});

test('a Save keeps the created charts on the layout and deletes the ones dropped from it', async () => {
  goTo('?edit=true&zeta_draft=d5');
  saveDraft(draft({ createdChartIds: [11, 21] }));
  const del = jest
    .spyOn(SupersetClient, 'delete')
    .mockResolvedValue({} as any);

  await settlePageDraft({ ...chartAt('CHART-a', 11) });

  expect(del).toHaveBeenCalledTimes(1);
  expect(del.mock.calls[0][0].endpoint).toBe('/api/v1/chart/?q=!(21)');
  expect(readDraft('d5')).toBeNull();
});

test('a Save with nothing dropped deletes nothing; without a draft nothing happens', async () => {
  const del = jest.spyOn(SupersetClient, 'delete');
  await settlePageDraft({});
  goTo('?edit=true&zeta_draft=d5');
  saveDraft(draft({ createdChartIds: [11] }));
  await settlePageDraft({ ...chartAt('CHART-a', 11) });
  expect(del).not.toHaveBeenCalled();
  expect(readDraft('d5')).toBeNull();
});

test('Discard deletes every created chart, then leaves; one already gone does not stop the rest', async () => {
  goTo('?edit=true&zeta_draft=d5');
  saveDraft(draft({ createdChartIds: [21, 22] }));
  const del = jest
    .spyOn(SupersetClient, 'delete')
    .mockRejectedValueOnce(new Response('{}', { status: 404 }))
    .mockResolvedValue({} as any);
  const leave = jest.fn();

  dropPageDraft(leave);
  expect(leave).not.toHaveBeenCalled(); // the deletes go first: a page load would cancel them
  await new Promise(resolve => setTimeout(resolve, 0));

  expect(del.mock.calls.map(c => c[0].endpoint)).toEqual([
    '/api/v1/chart/?q=!(21,22)',
    '/api/v1/chart/21',
    '/api/v1/chart/22',
  ]);
  expect(leave).toHaveBeenCalledTimes(1);
  expect(readDraft('d5')).toBeNull();
});

test('Discard without a draft leaves at once', () => {
  const leave = jest.fn();
  dropPageDraft(leave);
  expect(leave).toHaveBeenCalledTimes(1);
});
