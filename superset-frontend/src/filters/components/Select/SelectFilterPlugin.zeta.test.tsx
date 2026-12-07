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
 */
// Modified by ZetaIQ: a default the viewer's options do not list falls back to the first listed option.
import { AppSection, Behavior, ChartProps } from '@superset-ui/core';
import { supersetTheme } from '@apache-superset/core/theme';
import { render, waitFor } from 'spec/helpers/testing-library';
import SelectFilterPlugin from './SelectFilterPlugin';
import transformProps from './transformProps';
import { PluginFilterSelectChartProps, PluginFilterSelectProps } from './types';

const formData = {
  sortAscending: true,
  creatable: false,
  multiSelect: true,
  enableEmptyFilter: false,
  defaultToFirstItem: false,
  inverseSelection: false,
  searchAllOptions: false,
  datasource: '3__table',
  groupby: ['fleet'],
  adhocFilters: [],
  extraFilters: [],
  extraFormData: {},
  metrics: ['count'],
  rowLimit: 1000,
  showSearch: true,
  defaultValue: ['meridian'],
  urlParams: {},
  vizType: 'filter_select',
  inputRef: { current: null },
  nativeFilterId: 'NATIVE_FILTER-fleet',
};

function renderFilter(
  options: string[],
  value: string[],
  fallback: boolean | undefined,
) {
  const setDataMask = jest.fn();
  const chartProps = new ChartProps({
    formData: {
      ...formData,
      ...(fallback !== undefined && { zetaDefaultFallback: fallback }),
    },
    height: 20,
    width: 220,
    hooks: {},
    ownState: {},
    filterState: { value },
    queriesData: [
      {
        rowcount: options.length,
        colnames: ['fleet'],
        coltypes: [1],
        data: options.map(fleet => ({ fleet })),
        applied_filters: [{ column: 'fleet' }],
        rejected_filters: [],
      },
    ],
    behaviors: [Behavior.NativeFilter],
    theme: supersetTheme,
  }) as PluginFilterSelectChartProps;
  const props = {
    ...transformProps(chartProps),
    appSection: AppSection.Dashboard,
    isRefreshing: false,
    setDataMask,
    showOverflow: false,
  } as PluginFilterSelectProps;
  render(<SelectFilterPlugin {...props} />, {
    useRedux: true,
    initialState: {
      nativeFilters: { filters: { 'NATIVE_FILTER-fleet': { name: 'Fleet' } } },
      dataMask: {},
    },
  });
  return setDataMask;
}

const lastValue = (setDataMask: jest.Mock) => {
  const mask = setDataMask.mock.calls[setDataMask.mock.calls.length - 1][0];
  return {
    value: mask.filterState.value,
    val: mask.extraFormData.filters?.[0]?.val,
  };
};

test('flag on: a default not listed for this viewer becomes the first listed option', async () => {
  const setDataMask = renderFilter(
    ['meridian-xl', 'east-mini'],
    ['meridian'],
    true,
  );
  await waitFor(() =>
    expect(lastValue(setDataMask)).toEqual({
      value: ['meridian-xl'],
      val: ['meridian-xl'],
    }),
  );
});

test("flag off: today's behaviour, the default stays as it is", async () => {
  const setDataMask = renderFilter(['meridian-xl'], ['meridian'], undefined);
  await waitFor(() => expect(setDataMask).toHaveBeenCalled());
  expect(lastValue(setDataMask)).toEqual({
    value: ['meridian'],
    val: ['meridian'],
  });
});

test('flag on: a listed default stays', async () => {
  const setDataMask = renderFilter(
    ['meridian', 'meridian-xl'],
    ['meridian'],
    true,
  );
  await waitFor(() => expect(setDataMask).toHaveBeenCalled());
  expect(lastValue(setDataMask)).toEqual({
    value: ['meridian'],
    val: ['meridian'],
  });
});

test('flag on: a value the viewer picked is not the default, so it is not replaced', async () => {
  const setDataMask = renderFilter(['meridian-xl'], ['east-mini'], true);
  await waitFor(() => expect(setDataMask).toHaveBeenCalled());
  expect(lastValue(setDataMask).value).toEqual(['east-mini']);
});
