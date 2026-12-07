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
 * Modified by ZetaIQ: a native filter save adopts the version it created.
 * Modified by ZetaIQ: writes count as own writes, so live events wait for them.
 * Modified by ZetaIQ: a failed filter save shows an error and rethrows, so the filters window stays open
 * and its later writes (display controls, links) do not run.
 */
import {
  Filter,
  FilterConfiguration,
  Filters,
  makeApi,
  Divider,
  ChartCustomization,
  ChartCustomizationDivider,
} from '@superset-ui/core';
import { Dispatch } from 'redux';
import { t } from '@apache-superset/core/translation';
import { addDangerToast } from 'src/components/MessageToasts/actions';
import { RootState } from 'src/dashboard/types';
import { cloneDeep, omit } from 'lodash-es';
import { setDataMaskForFilterChangesComplete } from 'src/dataMask/actions';
import { HYDRATE_DASHBOARD } from './hydrate';
import {
  adoptOwnWrite,
  dashboardInfoChanged,
  nativeFiltersConfigChanged,
} from './dashboardInfo';
import { SaveFilterChangesType } from '../components/nativeFilters/FiltersConfigModal/types';
import { trackOwnWrite } from '../live/versionTracker';
import { NEW_DASHBOARD_ID } from '../util/constants';

export const SET_NATIVE_FILTERS_CONFIG_BEGIN =
  'SET_NATIVE_FILTERS_CONFIG_BEGIN';
export interface SetNativeFiltersConfigBegin {
  type: typeof SET_NATIVE_FILTERS_CONFIG_BEGIN;
  filterConfig: FilterConfiguration;
}

export const SET_NATIVE_FILTERS_CONFIG_COMPLETE =
  'SET_NATIVE_FILTERS_CONFIG_COMPLETE';
export interface SetNativeFiltersConfigComplete {
  type: typeof SET_NATIVE_FILTERS_CONFIG_COMPLETE;
  filterChanges: Array<
    Filter | Divider | ChartCustomization | ChartCustomizationDivider
  >;
  deletedIds?: string[];
}

export const SET_NATIVE_FILTERS_CONFIG_FAIL = 'SET_NATIVE_FILTERS_CONFIG_FAIL';
export interface SetNativeFiltersConfigFail {
  type: typeof SET_NATIVE_FILTERS_CONFIG_FAIL;
  filterConfig: FilterConfiguration;
}
export const SET_IN_SCOPE_STATUS_OF_FILTERS = 'SET_IN_SCOPE_STATUS_OF_FILTERS';
export interface SetInScopeStatusOfFilters {
  type: typeof SET_IN_SCOPE_STATUS_OF_FILTERS;
  filterConfig: FilterConfiguration;
}

const isFilterChangesEmpty = (filterChanges: SaveFilterChangesType) =>
  Object.values(filterChanges).every(
    array => Array.isArray(array) && !array.length,
  );

// ZetaIQ: what the /filters endpoint answers, worked out in the page: every filter after the changes, in order.
const mergeFilterChanges = (
  current: Filters | undefined,
  changes: SaveFilterChangesType,
): Filter[] => {
  const merged: Record<string, Filters[string] | Filter | Divider> = {
    ...(current ?? {}),
  };
  changes.modified.forEach(filter => {
    merged[filter.id] = filter;
  });
  (changes.deleted ?? []).forEach(id => {
    delete merged[id];
  });
  const order = [
    ...(changes.reordered ?? []).filter(id => id in merged),
    ...Object.keys(merged).filter(
      id => !(changes.reordered ?? []).includes(id),
    ),
  ];
  return order.map(id => merged[id]) as Filter[];
};

export const setFilterConfiguration =
  (filterChanges: SaveFilterChangesType) =>
  async (dispatch: Dispatch, getState: () => RootState) => {
    if (isFilterChangesEmpty(filterChanges)) {
      return;
    }

    const { id } = getState().dashboardInfo;
    const oldFilters = getState().nativeFilters?.filters;

    dispatch({
      type: SET_NATIVE_FILTERS_CONFIG_BEGIN,
      filterChanges,
    });

    const updateFilters = makeApi<SaveFilterChangesType, { result: Filter[] }>({
      method: 'PUT',
      endpoint: `/api/v1/dashboard/${id}/filters`,
    });
    try {
      // Modified by ZetaIQ: a dashboard not stored yet keeps its filters in the page; its first Save
      // sends them (docs/specs/2026-11-19-dashboard-save-paths-design.md §7.3).
      let result: (Filter | Divider)[];
      if (id === NEW_DASHBOARD_ID) {
        result = mergeFilterChanges(oldFilters, filterChanges);
      } else {
        const response = await trackOwnWrite(updateFilters(filterChanges));
        // a single-field write: no If-Match, but it moves the version
        dispatch(adoptOwnWrite(id, response));
        result = response.result;
      }
      // chartsInScope/tabsInScope are derived from the live layout, and the
      // response carries the persisted copy for every filter - including the
      // ones this save never touched, whose copy is whatever was stored when
      // the dashboard was last saved. Dropping them lets the reducers keep the
      // scopes calculateScopes already computed for this session.
      const savedFilters = result.map(
        filter => omit(filter, ['chartsInScope', 'tabsInScope']) as Filter,
      );
      dispatch({
        type: SET_NATIVE_FILTERS_CONFIG_COMPLETE,
        filterChanges: savedFilters,
        deletedIds: filterChanges.deleted,
      });
      dispatch(nativeFiltersConfigChanged(savedFilters));
      dispatch(setDataMaskForFilterChangesComplete(filterChanges, oldFilters));
    } catch (err) {
      dispatch({
        type: SET_NATIVE_FILTERS_CONFIG_FAIL,
        filterConfig: filterChanges,
      });
      dispatch(addDangerToast(t('The filters could not be saved. Try again.')));
      throw err;
    }
  };

export const setInScopeStatusOfFilters =
  (
    filterScopes: {
      filterId: string;
      chartsInScope: number[];
      tabsInScope: string[];
    }[],
  ) =>
  async (dispatch: Dispatch, getState: () => RootState) => {
    const filters = getState().nativeFilters?.filters;
    const filtersWithScopes = filterScopes.map(scope => ({
      ...filters[scope.filterId],
      chartsInScope: scope.chartsInScope,
      tabsInScope: scope.tabsInScope,
    }));
    dispatch({
      type: SET_IN_SCOPE_STATUS_OF_FILTERS,
      filterConfig: filtersWithScopes,
    });
    const metadata = cloneDeep(getState().dashboardInfo.metadata);
    const filterConfig =
      (metadata.native_filter_configuration as FilterConfiguration) || [];
    const mergedFilterConfig = filterConfig.map(filter => {
      const filterWithScope = filtersWithScopes.find(
        scope => scope.id === filter.id,
      );
      if (!filterWithScope) {
        return filter;
      }
      return {
        ...filter,
        chartsInScope: filterWithScope.chartsInScope,
        tabsInScope: filterWithScope.tabsInScope,
      };
    });
    metadata.native_filter_configuration = mergedFilterConfig;
    dispatch(
      dashboardInfoChanged({
        metadata,
      }),
    );
  };

type BootstrapData = {
  nativeFilters: {
    filters: Filters;
    filtersState: object;
  };
};

export interface SetBootstrapData {
  type: typeof HYDRATE_DASHBOARD;
  data: BootstrapData;
}

export const SET_FOCUSED_NATIVE_FILTER = 'SET_FOCUSED_NATIVE_FILTER';
export interface SetFocusedNativeFilter {
  type: typeof SET_FOCUSED_NATIVE_FILTER;
  id: string;
}
export const UNSET_FOCUSED_NATIVE_FILTER = 'UNSET_FOCUSED_NATIVE_FILTER';
export interface UnsetFocusedNativeFilter {
  type: typeof UNSET_FOCUSED_NATIVE_FILTER;
}

export function setFocusedNativeFilter(id: string): SetFocusedNativeFilter {
  return {
    type: SET_FOCUSED_NATIVE_FILTER,
    id,
  };
}
export function unsetFocusedNativeFilter(): UnsetFocusedNativeFilter {
  return {
    type: UNSET_FOCUSED_NATIVE_FILTER,
  };
}

export const SET_HOVERED_NATIVE_FILTER = 'SET_HOVERED_NATIVE_FILTER';
export interface SetHoveredNativeFilter {
  type: typeof SET_HOVERED_NATIVE_FILTER;
  id: string;
}
export const UNSET_HOVERED_NATIVE_FILTER = 'UNSET_HOVERED_NATIVE_FILTER';
export interface UnsetHoveredNativeFilter {
  type: typeof UNSET_HOVERED_NATIVE_FILTER;
}

export function setHoveredNativeFilter(id: string): SetHoveredNativeFilter {
  return {
    type: SET_HOVERED_NATIVE_FILTER,
    id,
  };
}
export function unsetHoveredNativeFilter(): UnsetHoveredNativeFilter {
  return {
    type: UNSET_HOVERED_NATIVE_FILTER,
  };
}

export const SET_HOVERED_CHART_CUSTOMIZATION =
  'SET_HOVERED_CHART_CUSTOMIZATION';
export interface SetHoveredChartCustomization {
  type: typeof SET_HOVERED_CHART_CUSTOMIZATION;
  id: string;
}
export const UNSET_HOVERED_CHART_CUSTOMIZATION =
  'UNSET_HOVERED_CHART_CUSTOMIZATION';
export interface UnsetHoveredChartCustomization {
  type: typeof UNSET_HOVERED_CHART_CUSTOMIZATION;
}

export function setHoveredChartCustomization(
  id: string,
): SetHoveredChartCustomization {
  return {
    type: SET_HOVERED_CHART_CUSTOMIZATION,
    id,
  };
}
export function unsetHoveredChartCustomization(): UnsetHoveredChartCustomization {
  return {
    type: UNSET_HOVERED_CHART_CUSTOMIZATION,
  };
}

export const UPDATE_CASCADE_PARENT_IDS = 'UPDATE_CASCADE_PARENT_IDS';
export interface UpdateCascadeParentIds {
  type: typeof UPDATE_CASCADE_PARENT_IDS;
  id: string;
  parentIds: string[];
}
export function updateCascadeParentIds(
  id: string,
  parentIds: string[],
): UpdateCascadeParentIds {
  return {
    type: UPDATE_CASCADE_PARENT_IDS,
    id,
    parentIds,
  };
}

export type AnyFilterAction =
  | SetNativeFiltersConfigBegin
  | SetNativeFiltersConfigComplete
  | SetNativeFiltersConfigFail
  | SetInScopeStatusOfFilters
  | SetBootstrapData
  | SetFocusedNativeFilter
  | UnsetFocusedNativeFilter
  | SetHoveredNativeFilter
  | UnsetHoveredNativeFilter
  | SetHoveredChartCustomization
  | UnsetHoveredChartCustomization
  | UpdateCascadeParentIds;
