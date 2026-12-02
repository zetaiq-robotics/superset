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
 * ZetaIQ: a dashboard's unsaved edit, carried across a trip to the chart editor.
 *
 * "Create new chart" in the editor snapshots the edit into this tab's sessionStorage and marks the
 * page URL with ?zeta_draft=<key> (a new dashboard: its uuid; a stored one: d<id>). The chart is
 * created with no dashboard; its id is recorded here. Back on the dashboard the edit is restored
 * with the new charts placed on it. Save links them through the layout's positions (charts dropped
 * from the layout by then are deleted); Discard deletes them all. The page URL names the live draft.
 */
import rison from 'rison';
import { pick } from 'lodash-es';
import { JsonObject, SupersetClient } from '@superset-ui/core';
import { logging } from '@apache-superset/core/utils';
import { stripAppRoot } from 'src/utils/navigationUtils';
import {
  DASHBOARD_HEADER_ID,
  DASHBOARD_ROOT_ID,
  GRID_COLUMN_COUNT,
  GRID_DEFAULT_CHART_WIDTH,
} from 'src/dashboard/util/constants';
import { CHART_TYPE, ROW_TYPE } from 'src/dashboard/util/componentTypes';
import findFirstParentContainerId from 'src/dashboard/util/findFirstParentContainer';
import newComponentFactory from 'src/dashboard/util/newComponentFactory';
import type { RootState } from 'src/dashboard/types';
import type {
  HydrateChartData,
  HydrateDashboardData,
} from 'src/dashboard/actions/hydrate';

export const DRAFT_PARAM = 'zeta_draft';

export type EditDraft = {
  key: string;
  /** 0: a dashboard not stored yet. */
  dashboardId: number;
  title: string;
  /** A new dashboard's folder (its page's ?folder). */
  folder: string | null;
  layout: JsonObject;
  /** The dashboard fields an edit changes, metadata (native filters, colours) included. */
  info: JsonObject;
  /** The version the edit started from, so a save by someone else is still caught. */
  base: string | null;
  /** The editor, in edit mode, with this draft. */
  returnPath: string;
  /** Made from this edit: linked by Save, deleted by Discard. */
  createdChartIds: number[];
  /** Made since the snapshot: placed on the layout when the edit is restored. */
  pendingChartIds: number[];
};

const storageKey = (key: string) => `${DRAFT_PARAM}:${key}`;

/** A missing, unreadable or broken draft reads as none. */
export function readDraft(key: string | null | undefined): EditDraft | null {
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(storageKey(key));
    return raw ? (JSON.parse(raw) as EditDraft) : null;
  } catch {
    return null;
  }
}

/** False when the tab's storage refused it (full, or blocked): the trip then has no draft. */
export function saveDraft(draft: EditDraft): boolean {
  try {
    sessionStorage.setItem(storageKey(draft.key), JSON.stringify(draft));
    return true;
  } catch (error) {
    logging.warn('The dashboard edit could not be kept', error);
    return false;
  }
}

export function clearDraft(key: string): void {
  try {
    sessionStorage.removeItem(storageKey(key));
  } catch {
    // nothing kept, nothing to clear
  }
}

export function recordCreatedChart(key: string, chartId: number): void {
  const draft = readDraft(key);
  if (!draft) return;
  const add = (ids: number[]) => (ids.includes(chartId) ? ids : [...ids, chartId]);
  saveDraft({
    ...draft,
    createdChartIds: add(draft.createdChartIds),
    pendingChartIds: add(draft.pendingChartIds),
  });
}

/** The draft this page's URL names. */
export const pageDraftKey = (): string | null =>
  new URLSearchParams(window.location.search).get(DRAFT_PARAM);
export const pageDraft = (): EditDraft | null => readDraft(pageDraftKey());

export const chartIdsOf = (layout: JsonObject): number[] =>
  Object.values(layout)
    .filter(item => item?.type === CHART_TYPE && item.meta?.chartId)
    .map(item => item.meta.chartId as number);

/**
 * Snapshots the editor's edit, marks this page's URL with the draft (so Back from the chart editor
 * restores it too) and answers the New chart page's address for it.
 */
export function openDraft(state: RootState): string {
  const { dashboardInfo, dashboardLayout, dashboardState } = state;
  const info = dashboardInfo as typeof dashboardInfo & {
    isNew?: boolean;
    uuid?: string;
  };
  const key = info.isNew ? String(info.uuid) : `d${info.id}`;
  const url = new URL(window.location.href);
  url.searchParams.set('edit', 'true');
  url.searchParams.set(DRAFT_PARAM, key);
  window.history.replaceState(window.history.state, '', url);
  const layout = dashboardLayout.present as JsonObject;
  const metadata = (info.metadata ?? {}) as JsonObject;
  saveDraft({
    key,
    dashboardId: info.isNew ? 0 : info.id,
    title: layout[DASHBOARD_HEADER_ID]?.meta?.text ?? info.dashboard_title,
    folder: url.searchParams.get('folder'),
    layout,
    info: {
      ...pick(info, [
        'css',
        'slug',
        'description',
        'certified_by',
        'certification_details',
        'editors',
        'tags',
        'theme',
      ]),
      // as the header's Save sends them
      metadata: {
        ...metadata,
        color_scheme: metadata.color_scheme || dashboardState.colorScheme,
        color_namespace:
          metadata.color_namespace || dashboardState.colorNamespace,
      },
    },
    base: info.versions?.base ?? null,
    returnPath: stripAppRoot(url.pathname) + url.search + url.hash,
    createdChartIds: readDraft(key)?.createdChartIds ?? [],
    // the ones made so far are on the layout being kept
    pendingChartIds: [],
  });
  return `/chart/add?${DRAFT_PARAM}=${encodeURIComponent(key)}`;
}

type ChartRow = {
  id: number;
  params?: string | null;
  slice_name: string;
  url: string;
  viz_type: string;
  datasource_id: number;
  datasource_type: string;
  description?: string;
  description_markeddown?: string;
  editors?: { id: number }[];
  changed_on_delta_humanized?: string;
  changed_on_utc: string;
};

/** Charts by id in hydrate's shape (one list request); ones the person cannot read are left out. */
async function loadCharts(ids: number[]): Promise<HydrateChartData[]> {
  const { json } = await SupersetClient.get({
    endpoint: `/api/v1/chart/?q=${rison.encode({
      columns: [
        'id',
        'params',
        'slice_name',
        'url',
        'viz_type',
        'datasource_id',
        'datasource_type',
        'description',
        'description_markeddown',
        'editors.id',
        'changed_on_delta_humanized',
        'changed_on_utc',
      ],
      filters: [{ col: 'id', opr: 'in', value: ids }],
      page_size: ids.length,
    })}`,
  });
  return ((json?.result ?? []) as ChartRow[]).map(row => ({
    id: row.id,
    slice_id: row.id,
    slice_url: row.url,
    slice_name: row.slice_name,
    form_data: {
      ...JSON.parse(row.params || '{}'),
      slice_id: row.id,
      viz_type: row.viz_type,
      datasource: `${row.datasource_id}__${row.datasource_type}`,
    },
    description: row.description ?? '',
    description_markeddown: row.description_markeddown ?? '',
    editors: row.editors ?? [],
    modified: row.changed_on_delta_humanized ?? '',
    changed_on: row.changed_on_utc,
  }));
}

/** New rows of charts at the end of the first top-level container (the grid, or the first tab). */
function placeCharts(layout: JsonObject, chartIds: number[]): JsonObject {
  if (!chartIds.length || !layout[DASHBOARD_ROOT_ID]) return layout;
  const parent = layout[findFirstParentContainerId(layout)];
  const parents = [...(parent.parents ?? []), parent.id];
  let row: { id: string; children: string[] } | undefined;
  let width = 0;
  chartIds.forEach(chartId => {
    if (!row || width + GRID_DEFAULT_CHART_WIDTH > GRID_COLUMN_COUNT) {
      row = newComponentFactory(ROW_TYPE, undefined, parents);
      layout[row.id] = row;
      parent.children = [...(parent.children ?? []), row.id];
      width = 0;
    }
    const holder = newComponentFactory(CHART_TYPE, { chartId }, [
      ...parents,
      row.id,
    ]);
    layout[holder.id] = holder;
    row.children.push(holder.id);
    width += GRID_DEFAULT_CHART_WIDTH;
  });
  return layout;
}

/**
 * What the editor hydrates from with a draft: its layout, title and fields over the dashboard, the
 * charts on that layout (charts linked but removed in the edit stay off), and the new ones, which
 * hydrate appends to the layout. `datasources`: the loaded charts' datasources, to fetch.
 */
export async function withDraft(
  draft: EditDraft,
  dashboard: HydrateDashboardData,
  charts: HydrateChartData[],
): Promise<{
  dashboard: HydrateDashboardData;
  charts: HydrateChartData[];
  datasources: string[];
}> {
  // a copy: the stored draft stays as it was snapshotted
  const layout = placeCharts(
    JSON.parse(JSON.stringify(draft.layout)) as JsonObject,
    draft.pendingChartIds.filter(id => !chartIdsOf(draft.layout).includes(id)),
  );
  const onLayout = chartIdsOf(layout);
  const kept = charts.filter(c => onLayout.includes(c.id ?? c.slice_id));
  const have = new Set(kept.map(c => c.id ?? c.slice_id));
  const missing = onLayout.filter(id => !have.has(id));
  // unreadable: the edit is still restored; those charts stay in its positions for the Save
  const loaded = missing.length
    ? await loadCharts(missing).catch(error => {
        logging.warn('Charts of the dashboard edit did not load', error);
        return [];
      })
    : [];
  return {
    dashboard: {
      ...dashboard,
      ...draft.info,
      dashboard_title: draft.title,
      position_data: layout,
      etag: draft.base ?? dashboard.etag,
    } as HydrateDashboardData,
    charts: [...kept, ...loaded],
    datasources: [
      ...new Set(loaded.map(c => c.form_data?.datasource as string)),
    ],
  };
}

/** Bulk delete (archives); if the batch is refused (one already gone), one by one. */
function deleteCharts(ids: number[]): Promise<void> {
  if (!ids.length) return Promise.resolve();
  return SupersetClient.delete({
    endpoint: `/api/v1/chart/?q=${rison.encode(ids)}`,
  })
    .catch(() =>
      Promise.all(
        ids.map(id =>
          SupersetClient.delete({ endpoint: `/api/v1/chart/${id}` }).catch(
            error => logging.warn(`Chart ${id} was not deleted`, error),
          ),
        ),
      ),
    )
    .then(() => undefined);
}

/** A save succeeded with this layout: the created charts on it are linked, the others go. */
export function settlePageDraft(layout: JsonObject): Promise<void> {
  const draft = pageDraft();
  if (!draft) return Promise.resolve();
  clearDraft(draft.key);
  const kept = chartIdsOf(layout);
  return deleteCharts(draft.createdChartIds.filter(id => !kept.includes(id)));
}

/** The edit is discarded: its created charts go, then `leave` (at once when there are none). */
export function dropPageDraft(leave: () => void): void {
  const draft = pageDraft();
  if (!draft) {
    leave();
    return;
  }
  clearDraft(draft.key);
  if (!draft.createdChartIds.length) {
    leave();
    return;
  }
  // a page load would cancel the deletes: they go first
  deleteCharts(draft.createdChartIds).finally(leave);
}
