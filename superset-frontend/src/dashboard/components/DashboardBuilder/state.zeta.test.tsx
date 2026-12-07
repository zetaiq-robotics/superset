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
// Added by ZetaIQ: a viewer sees the filter bar when the dashboard has links,
// even with no filters.
import { renderHook } from '@testing-library/react';
import { createWrapper } from 'spec/helpers/testing-library';
import { useNativeFilters } from './state';

const LINK = {
  id: 'ZETA_LINK-a',
  title: 'Robot views',
  group: { kind: 'tags', tags: ['robots'] },
  dropdown: true,
  new_tab: false,
};

const run = (zetaLinks: unknown[] | undefined) =>
  renderHook(() => useNativeFilters(), {
    wrapper: createWrapper({
      useRedux: true,
      initialState: {
        dashboardInfo: {
          dash_edit_perm: false,
          metadata: zetaLinks ? { zeta_links: zetaLinks } : {},
        },
        dashboardState: { nativeFiltersBarOpen: false },
        nativeFilters: { filters: {} },
        dataMask: {},
      },
    }),
  }).result.current;

test('a viewer of a dashboard with links and no filters gets the bar, open', () => {
  const out = run([LINK]);
  expect(out.nativeFiltersEnabled).toBe(true);
  expect(out.dashboardFiltersOpen).toBe(true);
});

test('a viewer of a dashboard with neither gets no bar, as before', () => {
  expect(run(undefined).nativeFiltersEnabled).toBe(false);
  expect(run([]).nativeFiltersEnabled).toBe(false);
});
