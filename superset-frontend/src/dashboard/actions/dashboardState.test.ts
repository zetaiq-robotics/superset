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
 * Modified by ZetaIQ: tests for the guarded full save and the stale-save choices.
 * Modified by ZetaIQ: a new dashboard's first Save leaves without a "Leave site?" prompt.
 */
import {
  JsonResponse,
  SupersetClient,
  isFeatureEnabled,
} from '@superset-ui/core';
import { waitFor } from 'spec/helpers/testing-library';
import { renderHook } from '@testing-library/react';
import { useBeforeUnload } from 'src/hooks/useBeforeUnload';
import {
  chartIdsOf,
  clearDraft,
  readDraft,
  saveDraft,
} from 'src/dashboard/util/editDraft';
import { logging } from '@apache-superset/core/utils';

import {
  SAVE_DASHBOARD_STARTED,
  saveDashboardRequest,
  SET_OVERRIDE_CONFIRM,
  fetchCharts,
  onRefresh,
  ON_FILTERS_REFRESH,
  ON_REFRESH,
  ON_REFRESH_SUCCESS,
  TOGGLE_FAVE_STAR,
  TOGGLE_PUBLISHED,
  fetchFaveStar,
  saveFaveStar,
  savePublished,
  persistDashboardLabelsColor,
} from 'src/dashboard/actions/dashboardState';
import {
  saveChartConfiguration,
  saveCrossFiltersSetting,
  saveFilterBarOrientation,
} from 'src/dashboard/actions/dashboardInfo';
import { setFilterConfiguration } from 'src/dashboard/actions/nativeFilters';
import { saveChartCustomization } from 'src/dashboard/actions/chartCustomizationActions';
import dashboardInfoReducer from 'src/dashboard/reducers/dashboardInfo';
import { FilterBarOrientation } from 'src/dashboard/types';
import { NEW_DASHBOARD_ID } from 'src/dashboard/util/constants';
import { refreshChart } from 'src/components/Chart/chartAction';
import { UPDATE_COMPONENTS_PARENTS_LIST } from 'src/dashboard/actions/dashboardLayout';
import { ADD_TOAST } from 'src/components/MessageToasts/actions';
import { ToastType } from 'src/components/MessageToasts/types';
import {
  DASHBOARD_GRID_ID,
  SAVE_TYPE_OVERWRITE,
  SAVE_TYPE_OVERWRITE_CONFIRMED,
  SAVE_TYPE_NEWDASHBOARD,
} from 'src/dashboard/util/constants';
import {
  filterId,
  sliceEntitiesForDashboard as sliceEntities,
} from 'spec/fixtures/mockSliceEntities';
import { emptyFilters } from 'spec/fixtures/mockDashboardFilters';
import mockDashboardData from 'spec/fixtures/mockDashboardData';
import { navigateTo, navigateWithState } from 'src/utils/navigationUtils';
import { armUnsavedChangesPrompt } from 'src/dashboard/util/unsavedChangesPrompt';

jest.mock('@superset-ui/core', () => ({
  ...jest.requireActual('@superset-ui/core'),
  isFeatureEnabled: jest.fn(),
}));

jest.mock('src/components/Chart/chartAction', () => ({
  refreshChart: jest.fn(() => () => Promise.resolve()),
}));

jest.mock('src/utils/navigationUtils', () => ({
  navigateTo: jest.fn(),
  navigateWithState: jest.fn(),
}));

const mockIsFeatureEnabled = isFeatureEnabled as jest.Mock;
const mockNavigateTo = navigateTo as jest.Mock;
const mockNavigateWithState = navigateWithState as jest.Mock;

// Real thunks against the real dashboardInfo reducer, so a write's version
// pair goes through the same path the app takes before the next full save.
function liveStore(versions: { base: string | null; latest: string | null }) {
  let state: Record<string, any> = {
    dashboardState: {
      sliceIds: [filterId],
      hasUnsavedChanges: true,
      labelsColorMapMustSync: true,
    },
    dashboardInfo: {
      id: 1,
      metadata: { color_scheme: 'supersetColors' },
      versions,
    },
    sliceEntities,
    dashboardFilters: emptyFilters,
    dashboardLayout: {
      past: [],
      present: mockDashboardData.positions,
      future: {},
    },
    charts: {},
    nativeFilters: { filters: {} },
  };
  const getState = () => state as any;
  const dispatch: any = (action: any) => {
    if (typeof action === 'function') return action(dispatch, getState);
    state = {
      ...state,
      dashboardInfo: dashboardInfoReducer(state.dashboardInfo, action),
    };
    return action;
  };
  return { dispatch, getState };
}

// eslint-disable-next-line no-restricted-globals -- TODO: Migrate from describe blocks
describe('dashboardState actions', () => {
  const mockState = {
    dashboardState: {
      sliceIds: [filterId],
      hasUnsavedChanges: true,
    },
    dashboardInfo: {
      metadata: {
        color_scheme: 'supersetColors',
      },
    },
    sliceEntities,
    dashboardFilters: emptyFilters,
    dashboardLayout: {
      past: [],
      present: mockDashboardData.positions,
      future: {},
    },
    charts: {},
  };
  const newDashboardData = mockDashboardData;

  let postStub: jest.SpyInstance;
  let getStub: jest.SpyInstance;
  let putStub: jest.SpyInstance;
  const updatedCss = '.updated_css_value {\n  color: black;\n}';

  beforeEach(() => {
    postStub = jest
      .spyOn(SupersetClient, 'post')
      .mockResolvedValue('the value you want to return' as any);
    getStub = jest.spyOn(SupersetClient, 'get').mockResolvedValue({
      json: {
        result: {
          ...mockDashboardData,
          css: updatedCss,
        },
      },
    } as any);
    putStub = jest.spyOn(SupersetClient, 'put').mockResolvedValue({
      json: {
        result: mockDashboardData,
      },
    } as any);
  });
  afterEach(() => {
    postStub.mockRestore();
    getStub.mockRestore();
    putStub.mockRestore();
  });

  function setup(stateOverrides: Record<string, unknown> = {}) {
    const state = { ...mockState, ...stateOverrides };
    const getState = jest.fn(() => state) as unknown as () => any;
    const dispatch = jest.fn();
    return { getState, dispatch, state };
  }

  // eslint-disable-next-line no-restricted-globals -- TODO: Migrate from describe blocks
  describe('saveDashboardRequest', () => {
    const findDangerToast = (dispatch: jest.Mock) =>
      dispatch.mock.calls
        .map(call => call[0])
        .find(
          action =>
            action?.type === ADD_TOAST &&
            action.payload.toastType === ToastType.Danger,
        );

    test('should dispatch UPDATE_COMPONENTS_PARENTS_LIST action', () => {
      const { getState, dispatch } = setup({
        dashboardState: { hasUnsavedChanges: false },
      });
      const thunk = saveDashboardRequest(newDashboardData, 1, 'save_dash');
      thunk(dispatch, getState);
      expect(dispatch.mock.calls.length).toBe(2);
      expect(dispatch.mock.calls[0][0].type).toBe(
        UPDATE_COMPONENTS_PARENTS_LIST,
      );
      expect(dispatch.mock.calls[1][0].type).toBe(SAVE_DASHBOARD_STARTED);
    });

    test('should post dashboard data with updated redux state', () => {
      const { getState, dispatch } = setup({
        dashboardState: { hasUnsavedChanges: false },
      });

      // start with mockDashboardData, it didn't have parents attr
      expect(
        (newDashboardData.positions[DASHBOARD_GRID_ID] as any).parents,
      ).not.toBeDefined();

      // mock redux work: dispatch an event, cause modify redux state
      const mockParentsList = ['ROOT_ID'];
      dispatch.mockImplementation(() => {
        (mockState.dashboardLayout.present[DASHBOARD_GRID_ID] as any).parents =
          mockParentsList;
      });

      // call saveDashboardRequest, it should post dashboard data with updated
      // layout object (with parents attribute)
      const thunk = saveDashboardRequest(newDashboardData, 1, 'save_dash');
      thunk(dispatch, getState);
      expect(postStub.mock.calls.length).toBe(1);
      const { jsonPayload } = postStub.mock.calls[0][0];
      const parsedJsonMetadata = JSON.parse(jsonPayload.json_metadata);
      expect(
        parsedJsonMetadata.positions[DASHBOARD_GRID_ID].parents,
      ).toStrictEqual(mockParentsList);
    });

    // ZetaIQ: a copy carries its folder (save-paths spec §7.4).
    test('a copy is sent with its folder', async () => {
      const { getState, dispatch } = setup({
        dashboardState: { hasUnsavedChanges: true },
      });
      await saveDashboardRequest(
        { ...newDashboardData, zetaPath: 'Copies' },
        1,
        SAVE_TYPE_NEWDASHBOARD,
      )(dispatch, getState);
      const call = postStub.mock.calls[0][0];
      expect(call.endpoint).toBe('/api/v1/dashboard/1/copy/');
      expect(call.headers['X-Zeta-Path']).toBe('Copies');
    });

    // ZetaIQ: a dashboard not stored yet sends its colors with its first Save, not to /colors.
    test('label colors of a dashboard not stored yet are not stored on their own', async () => {
      const { getState, dispatch } = setup({
        dashboardInfo: { id: NEW_DASHBOARD_ID, metadata: {} },
        dashboardState: {
          labelsColorMapMustSync: true,
          sharedLabelsColorsMustSync: true,
        },
      });
      await persistDashboardLabelsColor()(dispatch, getState);
      expect(putStub).not.toHaveBeenCalled();
    });

    // ZetaIQ: a new dashboard is stored only by its first Save, with its folder (save-paths spec §7.3).
    test('a new dashboard is created with its folder in one request', async () => {
      const { getState, dispatch } = setup({
        dashboardState: { hasUnsavedChanges: true },
      });
      mockNavigateTo.mockClear();
      postStub.mockResolvedValueOnce({ json: { id: 42 } } as any);
      const thunk = saveDashboardRequest(
        { ...newDashboardData, zetaPath: "Sahil's Draft/Zone ä", uuid: 'u-1' },
        NEW_DASHBOARD_ID,
        SAVE_TYPE_OVERWRITE,
      );
      await thunk(dispatch, getState);
      expect(putStub).not.toHaveBeenCalled();
      expect(postStub).toHaveBeenCalledTimes(1);
      const call = postStub.mock.calls[0][0];
      expect(call.endpoint).toBe('/api/v1/dashboard/');
      expect(call.headers['X-Zeta-Path']).toBe(
        "Sahil's%20Draft%2FZone%20%C3%A4",
      );
      expect(call.jsonPayload.uuid).toBe('u-1');
      expect(call.jsonPayload.published).toBe(true);
      expect(
        JSON.parse(call.jsonPayload.json_metadata).positions,
      ).toBeDefined();
      expect(mockNavigateTo).toHaveBeenCalledWith(
        '/superset/dashboard/42/?edit=true',
        { assign: true },
      );
      // final review I1: saved, so leaving the page must not ask "Leave site?"
      const clean = dispatch.mock.calls.findIndex(
        ([action]) =>
          action?.type === 'SET_UNSAVED_CHANGES' &&
          action.payload.hasUnsavedChanges === false,
      );
      expect(clean).toBeGreaterThanOrEqual(0);
      expect(dispatch.mock.invocationCallOrder[clean]).toBeLessThan(
        mockNavigateTo.mock.invocationCallOrder[0],
      );
    });

    test('a retry after a lost response opens the dashboard already created', async () => {
      const { getState, dispatch } = setup({
        dashboardState: { hasUnsavedChanges: true },
      });
      mockNavigateTo.mockClear();
      postStub.mockRejectedValueOnce(new Error('network'));
      getStub.mockResolvedValueOnce({ json: { result: { id: 43 } } } as any);
      const thunk = saveDashboardRequest(
        { ...newDashboardData, zetaPath: 'Mine', uuid: 'u-2' },
        NEW_DASHBOARD_ID,
        SAVE_TYPE_OVERWRITE,
      );
      await thunk(dispatch, getState);
      expect(getStub.mock.calls[0][0].endpoint).toBe('/api/v1/dashboard/u-2');
      expect(mockNavigateTo).toHaveBeenCalledWith(
        '/superset/dashboard/43/?edit=true',
        { assign: true },
      );
    });

    test('a refused first save keeps the page and says why', async () => {
      const { getState, dispatch } = setup({
        dashboardState: { hasUnsavedChanges: true },
      });
      mockNavigateTo.mockClear();
      postStub.mockRejectedValueOnce(
        new Response(JSON.stringify({ message: 'path_required' }), {
          status: 400,
        }),
      );
      getStub.mockRejectedValueOnce(new Response('{}', { status: 404 }));
      const thunk = saveDashboardRequest(
        { ...newDashboardData, uuid: 'u-3' },
        NEW_DASHBOARD_ID,
        SAVE_TYPE_OVERWRITE,
      );
      await thunk(dispatch, getState);
      expect(mockNavigateTo).not.toHaveBeenCalled();
      await waitFor(() => expect(findDangerToast(dispatch)).toBeDefined());
    });

    // eslint-disable-next-line no-restricted-globals -- TODO: Migrate from describe blocks
    describe('FeatureFlag.CONFIRM_DASHBOARD_DIFF', () => {
      beforeEach(() => {
        mockIsFeatureEnabled.mockImplementation(
          (feature: string) => feature === 'CONFIRM_DASHBOARD_DIFF',
        );
      });

      afterEach(() => {
        mockIsFeatureEnabled.mockRestore();
      });

      test('dispatches SET_OVERRIDE_CONFIRM when an inspect value has diff', async () => {
        const id = 192;
        const { getState, dispatch } = setup();
        const thunk = saveDashboardRequest(
          newDashboardData,
          id,
          SAVE_TYPE_OVERWRITE,
        );
        thunk(dispatch, getState);
        expect(getStub.mock.calls.length).toBe(1);
        expect(postStub.mock.calls.length).toBe(0);
        await waitFor(() =>
          expect(dispatch.mock.calls[2][0].type).toBe(SET_OVERRIDE_CONFIRM),
        );
        expect(
          dispatch.mock.calls[2][0].overwriteConfirmMetadata.dashboardId,
        ).toBe(id);
      });

      test('should post dashboard data with after confirm the overwrite values', async () => {
        // the overwrite re-reads the version first; it needs an ETag
        getStub.mockResolvedValue({
          json: { result: mockDashboardData },
          response: new Response('{}', { headers: { ETag: '"now"' } }),
        } as any);
        const id = 192;
        const { getState, dispatch } = setup();
        const confirmedDashboardData = {
          ...newDashboardData,
          css: updatedCss,
        };
        const thunk = saveDashboardRequest(
          confirmedDashboardData,
          id,
          SAVE_TYPE_OVERWRITE_CONFIRMED,
        );
        thunk(dispatch, getState);
        expect(postStub.mock.calls.length).toBe(0);
        await waitFor(() => expect(putStub.mock.calls.length).toBe(1));
        const { body } = putStub.mock.calls[0][0];
        expect(body).toBe(JSON.stringify(confirmedDashboardData));
      });

      test('a confirmed overwrite is sent against the version saved now, not the stale base', async () => {
        getStub.mockResolvedValue({
          json: { result: mockDashboardData },
          response: new Response('{}', { headers: { ETag: '"now:access"' } }),
        } as any);
        const { dispatch, getState } = liveStore({ base: 'a', latest: 'a' });

        await saveDashboardRequest(
          newDashboardData,
          1,
          SAVE_TYPE_OVERWRITE_CONFIRMED,
        )(dispatch, getState);

        expect(getStub.mock.calls[0][0].endpoint).toBe('/api/v1/dashboard/1');
        expect(getStub.mock.invocationCallOrder[0]).toBeLessThan(
          putStub.mock.invocationCallOrder[0],
        );
        expect(putStub.mock.calls[0][0].headers['If-Match']).toBe('"now"');
      });

      test('warns about the overwrite values when a diff is detected', async () => {
        const { getState, dispatch } = setup();
        const thunk = saveDashboardRequest(
          newDashboardData,
          192,
          SAVE_TYPE_OVERWRITE,
        );
        thunk(dispatch, getState);
        await waitFor(() =>
          expect(findDangerToast(dispatch)?.payload.text).toBe(
            'Please confirm the overwrite values.',
          ),
        );
        expect(putStub.mock.calls.length).toBe(0);
      });

      test('reports the actual error when the overwrite precheck fails', async () => {
        getStub.mockRestore();
        getStub = jest
          .spyOn(SupersetClient, 'get')
          .mockRejectedValue(new Error('precheck exploded'));
        const { getState, dispatch } = setup();
        const thunk = saveDashboardRequest(
          newDashboardData,
          192,
          SAVE_TYPE_OVERWRITE,
        );
        thunk(dispatch, getState);
        await waitFor(() =>
          expect(findDangerToast(dispatch)?.payload.text).toContain(
            'precheck exploded',
          ),
        );
        expect(putStub.mock.calls.length).toBe(0);
      });
    });

    // eslint-disable-next-line no-restricted-globals -- TODO: Migrate from describe blocks
    describe('when FeatureFlag.CONFIRM_DASHBOARD_DIFF is disabled', () => {
      beforeEach(() => {
        mockIsFeatureEnabled.mockImplementation(() => false);
      });

      afterEach(() => {
        mockIsFeatureEnabled.mockRestore();
      });

      test('never runs the overwrite precheck', async () => {
        const { getState, dispatch } = setup();
        const thunk = saveDashboardRequest(
          newDashboardData,
          192,
          SAVE_TYPE_OVERWRITE,
        );
        thunk(dispatch, getState);
        await waitFor(() => expect(putStub.mock.calls.length).toBe(1));
        expect(getStub).not.toHaveBeenCalledWith(
          expect.objectContaining({ endpoint: '/api/v1/dashboard/192' }),
        );
      });

      // An unexpected failure used to reach the overwrite-confirm handler,
      // which reported it as "Please confirm the overwrite values." even with
      // the feature flag off, hiding the real error.
      test('reports the actual error when the update throws unexpectedly', async () => {
        putStub.mockRestore();
        putStub = jest.spyOn(SupersetClient, 'put').mockImplementation(() => {
          throw new Error('unexpected boom');
        });
        const { getState, dispatch } = setup();
        const thunk = saveDashboardRequest(
          newDashboardData,
          192,
          SAVE_TYPE_OVERWRITE,
        );
        thunk(dispatch, getState);
        await waitFor(() =>
          expect(findDangerToast(dispatch)?.payload.text).toContain(
            'unexpected boom',
          ),
        );
      });
    });

    test('should navigate to the new dashboard after Save As', async () => {
      const newDashboardId = 999;
      const { getState, dispatch } = setup({
        dashboardState: { hasUnsavedChanges: true },
      });

      postStub.mockRestore();
      postStub = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
        json: {
          result: {
            ...mockDashboardData,
            id: newDashboardId,
          },
        },
      } as any);

      const thunk = saveDashboardRequest(
        newDashboardData,
        null as unknown as number,
        SAVE_TYPE_NEWDASHBOARD,
      );
      await thunk(dispatch, getState);

      await waitFor(() => expect(postStub.mock.calls.length).toBe(1));
      expect(mockNavigateTo).toHaveBeenCalledWith(
        `/dashboard/${newDashboardId}/`,
      );
    });

    // `navigateWithState` regression for the
    // dashboard-properties-changed save path. Two assertions in one shape:
    //   (a) the emitted path is router-relative (`/dashboard/<id>/`), not
    //       the pre-migration `/superset/dashboard/<id>/` literal that under
    //       subdirectory deployment would double-prefix to
    //       `/superset/superset/dashboard/<id>/`;
    //   (b) the `event: 'dashboard_properties_changed'` history-state arg is
    //       preserved verbatim. A previous attempt to swap `navigateWithState`
    //       for a plain `navigateTo` would silently drop this state object and
    //       the dashboard would lose its post-save UX cue.
    test('saves dashboard properties via navigateWithState with state preserved', async () => {
      const updatedId = 777;
      const { getState, dispatch } = setup({
        dashboardState: { hasUnsavedChanges: true },
      });

      mockNavigateWithState.mockClear();
      putStub.mockRestore();
      putStub = jest.spyOn(SupersetClient, 'put').mockResolvedValue({
        json: {
          result: { ...mockDashboardData, id: updatedId, slug: null },
          last_modified_time: 0,
        },
      } as any);

      const thunk = saveDashboardRequest(
        newDashboardData,
        updatedId,
        SAVE_TYPE_OVERWRITE,
      );
      await thunk(dispatch, getState);

      await waitFor(() => expect(putStub.mock.calls.length).toBe(1));
      await waitFor(() => expect(mockNavigateWithState).toHaveBeenCalled());

      expect(mockNavigateWithState).toHaveBeenCalledWith(
        `/dashboard/${updatedId}/`,
        { event: 'dashboard_properties_changed' },
      );
    });

    // Regression for the reserved-URL-character slug redirect. When the
    // submitted slug starts with a reserved character (e.g. `?` or `/`), the
    // backend sanitizes it out of the persisted slug
    // (BaseDashboardSchema.post_load strips `[^\w\-]`). The post-save redirect
    // must therefore be built from the sanitized slug returned in the PUT
    // response, not the raw slug the user submitted, or the first render lands
    // on a malformed/blank URL (a later reload works because it reads the
    // stored, sanitized slug).
    test('redirects using the sanitized slug from the PUT response, not the raw submitted slug', async () => {
      const updatedId = 778;
      const { getState, dispatch } = setup({
        dashboardState: { hasUnsavedChanges: true },
      });

      mockNavigateWithState.mockClear();
      putStub.mockRestore();
      putStub = jest.spyOn(SupersetClient, 'put').mockResolvedValue({
        json: {
          result: { ...mockDashboardData, id: updatedId, slug: 'test' },
          last_modified_time: 0,
        },
      } as any);

      const thunk = saveDashboardRequest(
        { ...newDashboardData, slug: '?test' },
        updatedId,
        SAVE_TYPE_OVERWRITE,
      );
      await thunk(dispatch, getState);

      await waitFor(() => expect(putStub.mock.calls.length).toBe(1));
      await waitFor(() => expect(mockNavigateWithState).toHaveBeenCalled());

      expect(mockNavigateWithState).toHaveBeenCalledWith('/dashboard/test/', {
        event: 'dashboard_properties_changed',
      });
    });

    // Regression companion: when the PUT response carries no usable slug
    // (e.g. a slug composed solely of reserved characters, which
    // BaseDashboardSchema.post_load sanitizes down to an empty string rather
    // than null), the redirect must fall back to the dashboard id rather
    // than emitting `/dashboard//` or echoing the raw submitted slug.
    test('redirects using the id when the PUT response slug is empty', async () => {
      const updatedId = 779;
      const { getState, dispatch } = setup({
        dashboardState: { hasUnsavedChanges: true },
      });

      mockNavigateWithState.mockClear();
      putStub.mockRestore();
      putStub = jest.spyOn(SupersetClient, 'put').mockResolvedValue({
        json: {
          result: { ...mockDashboardData, id: updatedId, slug: '' },
          last_modified_time: 0,
        },
      } as any);

      const thunk = saveDashboardRequest(
        { ...newDashboardData, slug: '?' },
        updatedId,
        SAVE_TYPE_OVERWRITE,
      );
      await thunk(dispatch, getState);

      await waitFor(() => expect(putStub.mock.calls.length).toBe(1));
      await waitFor(() => expect(mockNavigateWithState).toHaveBeenCalled());

      expect(mockNavigateWithState).toHaveBeenCalledWith(
        `/dashboard/${updatedId}/`,
        { event: 'dashboard_properties_changed' },
      );
    });

    // Exercise the shared mapping through the thunk. Both Superset JSON errors
    // and non-JSON proxy/WAF responses preserve the authoritative HTTP status.
    test('maps a non-JSON 403 save failure to the permission toast', async () => {
      const { getState, dispatch } = setup();
      putStub.mockRestore();
      putStub = jest.spyOn(SupersetClient, 'put').mockRejectedValue(
        new Response(
          '<html><head><title>403 Forbidden</title></head><body>Forbidden</body></html>',
          {
            status: 403,
            statusText: 'Forbidden',
            headers: { 'Content-Type': 'text/html' },
          },
        ),
      );

      const thunk = saveDashboardRequest(
        newDashboardData,
        192,
        SAVE_TYPE_OVERWRITE,
      );
      await thunk(dispatch, getState);

      await waitFor(() =>
        expect(findDangerToast(dispatch)?.payload.text).toBe(
          'You do not have permission to edit this dashboard',
        ),
      );
    });

    test('maps a Superset JSON 403 save failure to the permission-denied toast', async () => {
      const { getState, dispatch } = setup();
      putStub.mockRestore();
      putStub = jest.spyOn(SupersetClient, 'put').mockRejectedValue(
        new Response(JSON.stringify({ message: 'Forbidden' }), {
          status: 403,
          statusText: 'FORBIDDEN',
        }),
      );

      const thunk = saveDashboardRequest(
        newDashboardData,
        192,
        SAVE_TYPE_OVERWRITE,
      );
      await thunk(dispatch, getState);

      await waitFor(() =>
        expect(findDangerToast(dispatch)?.payload.text).toBe(
          'You do not have permission to edit this dashboard',
        ),
      );
    });
  });

  test('fetchCharts returns a Promise that resolves after all refreshes', async () => {
    (refreshChart as jest.Mock).mockClear();
    const { getState } = setup({
      dashboardInfo: {
        metadata: {},
        common: { conf: { SUPERSET_WEBSERVER_TIMEOUT: 60 } },
      },
    });
    const dispatch = (action: unknown): unknown => {
      if (typeof action === 'function') {
        return (action as Function)(dispatch, getState);
      }
      return action;
    };
    const chartIds = [1, 2];
    const promise = fetchCharts(chartIds, false, 0, 10)(dispatch, getState);
    await promise;

    expect(refreshChart).toHaveBeenCalledTimes(chartIds.length);
  });

  test('fetchCharts resolves for staggered refreshes', async () => {
    jest.useFakeTimers();
    (refreshChart as jest.Mock).mockClear();
    const { getState } = setup({
      dashboardInfo: {
        metadata: { stagger_time: 1000, stagger_refresh: true },
        common: { conf: { SUPERSET_WEBSERVER_TIMEOUT: 60 } },
      },
    });
    const dispatch = (action: unknown): unknown => {
      if (typeof action === 'function') {
        return (action as Function)(dispatch, getState);
      }
      return action;
    };
    const chartIds = [1, 2, 3];
    const promise = fetchCharts(chartIds, false, 1000, 10)(dispatch, getState);

    jest.runAllTimers();
    await promise;
    jest.useRealTimers();

    expect(refreshChart).toHaveBeenCalledTimes(chartIds.length);
  });

  test('fetchCharts fires each chart at evenly spaced staggered offsets', async () => {
    jest.useFakeTimers();
    (refreshChart as jest.Mock).mockClear();
    const { getState } = setup({
      dashboardInfo: {
        metadata: { stagger_time: 4000, stagger_refresh: true },
        common: { conf: { SUPERSET_WEBSERVER_TIMEOUT: 60 } },
      },
    });
    const dispatch = (action: unknown): unknown => {
      if (typeof action === 'function') {
        return (action as Function)(dispatch, getState);
      }
      return action;
    };
    // refreshTime = max(interval, stagger_time) = 4000;
    // delay between charts = 4000 / (3 - 1) = 2000.
    const chartIds = [1, 2, 3];
    const promise = fetchCharts(chartIds, false, 4000, 10)(dispatch, getState);

    // First chart fires immediately (offset = delay * 0 = 0).
    jest.advanceTimersByTime(0);
    expect(refreshChart).toHaveBeenCalledTimes(1);
    expect((refreshChart as jest.Mock).mock.calls[0][0]).toBe(1);

    // Second chart fires one window later, at t = 2000.
    jest.advanceTimersByTime(2000);
    expect(refreshChart).toHaveBeenCalledTimes(2);
    expect((refreshChart as jest.Mock).mock.calls[1][0]).toBe(2);

    // Nothing fires in between windows.
    jest.advanceTimersByTime(1999);
    expect(refreshChart).toHaveBeenCalledTimes(2);

    // Last chart fires at t = refreshTime = 4000.
    jest.advanceTimersByTime(1);
    expect(refreshChart).toHaveBeenCalledTimes(3);
    expect((refreshChart as jest.Mock).mock.calls[2][0]).toBe(3);

    jest.runAllTimers();
    await promise;
    jest.useRealTimers();
  });

  test('fetchCharts rejects for staggered refreshes when any chart refresh fails', async () => {
    jest.useFakeTimers();
    (refreshChart as jest.Mock).mockClear();
    (refreshChart as jest.Mock).mockImplementation(
      (chartKey: number) => () =>
        chartKey === 2
          ? Promise.reject(new Error('refresh failed'))
          : Promise.resolve(),
    );
    const { getState } = setup({
      dashboardInfo: {
        metadata: { stagger_time: 1000, stagger_refresh: true },
        common: { conf: { SUPERSET_WEBSERVER_TIMEOUT: 60 } },
      },
    });
    const dispatch = (action: unknown): unknown => {
      if (typeof action === 'function') {
        return (action as Function)(dispatch, getState);
      }
      return action;
    };
    const chartIds = [1, 2, 3];
    const promise = fetchCharts(chartIds, false, 1000, 10)(dispatch, getState);

    jest.runAllTimers();
    await expect(promise).rejects.toThrow('refresh failed');
    jest.useRealTimers();
    (refreshChart as jest.Mock).mockImplementation(
      () => () => Promise.resolve(),
    );
  });

  test('onRefresh dispatches success and filters refresh by default', async () => {
    const { getState } = setup({
      dashboardInfo: {
        metadata: {},
        common: { conf: { SUPERSET_WEBSERVER_TIMEOUT: 60 } },
      },
    });
    const dispatched: { type: string }[] = [];
    const dispatch = (action: unknown): unknown => {
      if (typeof action === 'function') {
        return (action as Function)(dispatch, getState);
      }
      dispatched.push(action as { type: string });
      return action;
    };

    await onRefresh([1], true, 0, 10)(dispatch as never);

    expect(dispatched.map(action => action.type)).toEqual(
      expect.arrayContaining([
        ON_REFRESH,
        ON_REFRESH_SUCCESS,
        ON_FILTERS_REFRESH,
      ]),
    );
  });

  test('onRefresh skips filter refresh when requested', async () => {
    const { getState } = setup({
      dashboardInfo: {
        metadata: {},
        common: { conf: { SUPERSET_WEBSERVER_TIMEOUT: 60 } },
      },
    });
    const dispatched: { type: string }[] = [];
    const dispatch = (action: unknown): unknown => {
      if (typeof action === 'function') {
        return (action as Function)(dispatch, getState);
      }
      dispatched.push(action as { type: string });
      return action;
    };

    await onRefresh([1], true, 0, 10, true)(dispatch as never);

    const dispatchedTypes = dispatched.map(action => action.type);
    expect(dispatchedTypes).toEqual(
      expect.arrayContaining([ON_REFRESH, ON_REFRESH_SUCCESS]),
    );
    expect(dispatchedTypes).not.toContain(ON_FILTERS_REFRESH);
  });

  test('onRefresh skips ON_REFRESH and filters refresh for lazy-loaded tabs', async () => {
    const { getState } = setup({
      dashboardInfo: {
        metadata: {},
        common: { conf: { SUPERSET_WEBSERVER_TIMEOUT: 60 } },
      },
    });
    const dispatched: { type: string }[] = [];
    const dispatch = (action: unknown): unknown => {
      if (typeof action === 'function') {
        return (action as Function)(dispatch, getState);
      }
      dispatched.push(action as { type: string });
      return action;
    };

    await onRefresh([1], true, 0, 10, false, true)(dispatch as never);

    const dispatchedTypes = dispatched.map(action => action.type);
    expect(dispatchedTypes).toContain(ON_REFRESH_SUCCESS);
    expect(dispatchedTypes).not.toContain(ON_REFRESH);
    expect(dispatchedTypes).not.toContain(ON_FILTERS_REFRESH);
  });

  // eslint-disable-next-line no-restricted-globals -- TODO: Migrate from describe blocks
  describe('fetchFaveStar race condition', () => {
    test('dispatches TOGGLE_FAVE_STAR when the dashboard ID still matches', async () => {
      const id = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      getStub.mockRestore();
      getStub = jest.spyOn(SupersetClient, 'get').mockResolvedValue({
        json: { result: [{ value: true }] },
      } as unknown as JsonResponse);

      await fetchFaveStar(id)(dispatch, getState);

      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledWith({
        type: TOGGLE_FAVE_STAR,
        isStarred: true,
      });
    });

    test('does NOT dispatch when the dashboard ID changed before the response resolved', async () => {
      const requestedId = 123;
      // User navigated to a different dashboard by the time the response comes back
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id: 456,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      getStub.mockRestore();
      getStub = jest.spyOn(SupersetClient, 'get').mockResolvedValue({
        json: { result: [{ value: true }] },
      } as unknown as JsonResponse);

      await fetchFaveStar(requestedId)(dispatch, getState);

      expect(dispatch).not.toHaveBeenCalled();
    });

    test('dispatches a danger toast on error when the dashboard ID still matches', async () => {
      const id = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      getStub.mockRestore();
      getStub = jest
        .spyOn(SupersetClient, 'get')
        .mockRejectedValue(new Error('network'));

      await fetchFaveStar(id)(dispatch, getState);

      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          type: ADD_TOAST,
          payload: expect.objectContaining({
            toastType: ToastType.Danger,
          }),
        }),
      );
    });

    test('does NOT dispatch a danger toast on error when the dashboard ID changed', async () => {
      const requestedId = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id: 456,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      getStub.mockRestore();
      getStub = jest
        .spyOn(SupersetClient, 'get')
        .mockRejectedValue(new Error('network'));

      await fetchFaveStar(requestedId)(dispatch, getState);

      expect(dispatch).not.toHaveBeenCalled();
    });

    test('does NOT dispatch a danger toast on 404 error when the dashboard ID still matches', async () => {
      const id = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      getStub.mockRestore();
      getStub = jest.spyOn(SupersetClient, 'get').mockRejectedValue(
        new Response(JSON.stringify({ message: 'Not found' }), {
          status: 404,
        }),
      );

      await fetchFaveStar(id)(dispatch, getState);

      expect(dispatch).not.toHaveBeenCalled();
    });

    test('dispatches a danger toast on a non-404 error Response when the dashboard ID still matches', async () => {
      const id = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      getStub.mockRestore();
      getStub = jest.spyOn(SupersetClient, 'get').mockRejectedValue(
        new Response(JSON.stringify({ message: 'Server error' }), {
          status: 500,
        }),
      );

      await fetchFaveStar(id)(dispatch, getState);

      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          type: ADD_TOAST,
          payload: expect.objectContaining({
            toastType: ToastType.Danger,
          }),
        }),
      );
    });
  });

  // eslint-disable-next-line no-restricted-globals -- TODO: Migrate from describe blocks
  describe('saveFaveStar race condition', () => {
    let deleteStub: jest.SpyInstance;

    beforeEach(() => {
      deleteStub = jest
        .spyOn(SupersetClient, 'delete')
        .mockResolvedValue({} as unknown as JsonResponse);
    });

    afterEach(() => {
      deleteStub.mockRestore();
    });

    test('dispatches TOGGLE_FAVE_STAR when the dashboard ID still matches (starring)', async () => {
      const id = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      postStub.mockRestore();
      postStub = jest
        .spyOn(SupersetClient, 'post')
        .mockResolvedValue({} as unknown as JsonResponse);

      await saveFaveStar(id, false)(dispatch, getState);

      expect(postStub).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledWith({
        type: TOGGLE_FAVE_STAR,
        isStarred: true,
      });
    });

    test('dispatches TOGGLE_FAVE_STAR when the dashboard ID still matches (unstarring)', async () => {
      const id = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      await saveFaveStar(id, true)(dispatch, getState);

      expect(deleteStub).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledWith({
        type: TOGGLE_FAVE_STAR,
        isStarred: false,
      });
    });

    test('does NOT dispatch when the dashboard ID changed before the response resolved', async () => {
      const requestedId = 123;
      // User navigated to a different dashboard by the time the response comes back
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id: 456,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      postStub.mockRestore();
      postStub = jest
        .spyOn(SupersetClient, 'post')
        .mockResolvedValue({} as unknown as JsonResponse);

      await saveFaveStar(requestedId, false)(dispatch, getState);

      expect(postStub).toHaveBeenCalledTimes(1);
      expect(dispatch).not.toHaveBeenCalled();
    });

    test('dispatches a danger toast on error when the dashboard ID still matches', async () => {
      const id = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      postStub.mockRestore();
      postStub = jest
        .spyOn(SupersetClient, 'post')
        .mockRejectedValue(new Error('network'));

      await saveFaveStar(id, false)(dispatch, getState);

      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          type: ADD_TOAST,
          payload: expect.objectContaining({
            toastType: ToastType.Danger,
          }),
        }),
      );
    });

    test('does NOT dispatch a danger toast on error when the dashboard ID changed', async () => {
      const requestedId = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id: 456,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      postStub.mockRestore();
      postStub = jest
        .spyOn(SupersetClient, 'post')
        .mockRejectedValue(new Error('network'));

      await saveFaveStar(requestedId, false)(dispatch, getState);

      expect(dispatch).not.toHaveBeenCalled();
    });
  });

  // eslint-disable-next-line no-restricted-globals -- TODO: Migrate from describe blocks
  describe('savePublished race condition', () => {
    test('dispatches success toast and TOGGLE_PUBLISHED when the dashboard ID still matches', async () => {
      const id = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      putStub.mockRestore();
      putStub = jest
        .spyOn(SupersetClient, 'put')
        .mockResolvedValue({} as unknown as JsonResponse);

      await savePublished(id, true)(dispatch, getState);

      // toast, toggle, and adopting the version the write created
      expect(dispatch).toHaveBeenCalledTimes(3);
      expect(dispatch.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          type: ADD_TOAST,
          payload: expect.objectContaining({
            toastType: ToastType.Success,
          }),
        }),
      );
      expect(dispatch).toHaveBeenCalledWith({
        type: TOGGLE_PUBLISHED,
        isPublished: true,
      });
    });

    test('does NOT dispatch when the dashboard ID changed before the response resolved', async () => {
      const requestedId = 123;
      // User navigated to a different dashboard by the time the response comes back
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id: 456,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      putStub.mockRestore();
      putStub = jest
        .spyOn(SupersetClient, 'put')
        .mockResolvedValue({} as unknown as JsonResponse);

      await savePublished(requestedId, true)(dispatch, getState);

      expect(putStub).toHaveBeenCalledTimes(1);
      expect(dispatch).not.toHaveBeenCalled();
    });

    test('dispatches a danger toast on error when the dashboard ID still matches', async () => {
      const id = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      putStub.mockRestore();
      putStub = jest
        .spyOn(SupersetClient, 'put')
        .mockRejectedValue(new Error('forbidden'));

      await savePublished(id, true)(dispatch, getState);

      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          type: ADD_TOAST,
          payload: expect.objectContaining({
            toastType: ToastType.Danger,
          }),
        }),
      );
    });

    test('does NOT dispatch a danger toast on error when the dashboard ID changed', async () => {
      const requestedId = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: {
          id: 456,
          metadata: { color_scheme: 'supersetColors' },
        },
      });

      putStub.mockRestore();
      putStub = jest
        .spyOn(SupersetClient, 'put')
        .mockRejectedValue(new Error('forbidden'));

      await savePublished(requestedId, true)(dispatch, getState);

      expect(dispatch).not.toHaveBeenCalled();
    });
  });

  test('savePublished shows the permission toast for a non-JSON 403', async () => {
    const id = 123;
    const { getState, dispatch } = setup({
      dashboardInfo: { id, metadata: { color_scheme: 'supersetColors' } },
    });
    putStub.mockRejectedValue(
      new Response('<html><body>Forbidden</body></html>', {
        status: 403,
        headers: { 'Content-Type': 'text/html' },
      }),
    );

    await savePublished(id, true)(dispatch, getState);

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        type: ADD_TOAST,
        payload: expect.objectContaining({
          toastType: ToastType.Danger,
          text: 'You do not have permissions to edit this dashboard.',
        }),
      }),
    );
  });

  const permissionToast = 'You do not have permissions to edit this dashboard.';
  test.each([
    [
      422,
      { message: 'Dashboard could not be updated.' },
      'Dashboard could not be updated.',
    ],
    [403, { message: 'Forbidden' }, permissionToast],
    [500, {}, permissionToast],
  ])(
    'savePublished failing with %i %j shows "%s"',
    async (status, body, text) => {
      const id = 123;
      const { getState, dispatch } = setup({
        dashboardInfo: { id, metadata: { color_scheme: 'supersetColors' } },
      });
      putStub.mockRejectedValue(new Response(JSON.stringify(body), { status }));

      await savePublished(id, true)(dispatch, getState);

      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          type: ADD_TOAST,
          payload: expect.objectContaining({
            toastType: ToastType.Danger,
            text,
          }),
        }),
      );
    },
  );
});

// ---------------------------------------------------------------------------
// Base version and If-Match (live dashboards)
// ---------------------------------------------------------------------------

// `request` carries the makeApi writes (filters, customizations,
// cross-filter settings); `put` the direct ones (save, published, colours).
function stubWrites(replaced: string, created: string, result: unknown = []) {
  const pair = { old_version_uuid: replaced, new_version_uuid: created };
  const request = jest.spyOn(SupersetClient, 'request').mockResolvedValue({
    json: async () => ({ result, ...pair }),
  } as any);
  const put = jest.spyOn(SupersetClient, 'put').mockResolvedValue({
    json: { result: mockDashboardData, ...pair },
  } as any);
  const get = jest
    .spyOn(SupersetClient, 'get')
    .mockResolvedValue({ json: { result: [] } } as any);
  return {
    request,
    put,
    get,
    restore: () => [request, put, get].forEach(s => s.mockRestore()),
  };
}

const fullSave = (dispatch: any, getState: any) =>
  saveDashboardRequest(
    mockDashboardData,
    1,
    SAVE_TYPE_OVERWRITE,
  )(dispatch, getState);

const lastPutHeaders = (put: jest.SpyInstance) =>
  put.mock.calls[put.mock.calls.length - 1][0].headers;

test('sends If-Match with the base version', async () => {
  const stubs = stubWrites('a', 'b');
  const { dispatch, getState } = liveStore({ base: 'a', latest: 'a' });

  await fullSave(dispatch, getState);

  expect(lastPutHeaders(stubs.put)['If-Match']).toBe('"a"');
  stubs.restore();
});

test('sends no If-Match when the dashboard has no version', async () => {
  const stubs = stubWrites('a', 'b');
  const { dispatch, getState } = liveStore({ base: null, latest: null });

  await fullSave(dispatch, getState);

  expect(lastPutHeaders(stubs.put)).not.toHaveProperty('If-Match');
  stubs.restore();
});

test('a small write from a tab that is behind keeps the conflict', async () => {
  // Someone else saved 'c' after this tab loaded 'a'; the tab kept editing.
  const stubs = stubWrites('c', 'd');
  const { dispatch, getState } = liveStore({ base: 'a', latest: 'c' });

  await dispatch(
    setFilterConfiguration({ modified: [], deleted: ['F-1'], reordered: [] }),
  );
  expect(getState().dashboardInfo.versions).toEqual({
    base: 'a',
    latest: 'd',
  });

  await fullSave(dispatch, getState);

  expect(lastPutHeaders(stubs.put)['If-Match']).toBe('"a"');
  stubs.restore();
});

const metadataResult = { json_metadata: '{}' };
test.each([
  [
    'filters',
    [],
    (d: any) =>
      d(
        setFilterConfiguration({
          modified: [],
          deleted: ['F-1'],
          reordered: [],
        }),
      ),
  ],
  [
    'chart customizations',
    [],
    (d: any) => d(saveChartCustomization([], ['C-1'])),
  ],
  ['colours', [], (d: any) => d(persistDashboardLabelsColor())],
  ['published toggle', [], (d: any) => d(savePublished(1, true))],
  [
    'cross-filter scoping',
    metadataResult,
    (d: any) => d(saveChartConfiguration({ chartConfiguration: {} })),
  ],
  [
    'filter bar orientation',
    metadataResult,
    (d: any) => d(saveFilterBarOrientation(FilterBarOrientation.Horizontal)),
  ],
  [
    'cross-filters setting',
    metadataResult,
    (d: any) => d(saveCrossFiltersSetting(false)),
  ],
  ['full save', [], (d: any, g: any) => fullSave(d, g)],
])(
  'own %s write from an up-to-date tab moves the base, so the next save is not refused',
  async (_name, result, write) => {
    const stubs = stubWrites('a', 'b', result);
    const { dispatch, getState } = liveStore({ base: 'a', latest: 'a' });

    await write(dispatch, getState);
    await waitFor(() =>
      expect(getState().dashboardInfo.versions).toEqual({
        base: 'b',
        latest: 'b',
      }),
    );

    await fullSave(dispatch, getState);
    expect(lastPutHeaders(stubs.put)['If-Match']).toBe('"b"');
    stubs.restore();
  },
);

test('a write that lands after navigating to another dashboard is ignored', async () => {
  const stubs = stubWrites('x', 'y');
  const { dispatch, getState } = liveStore({ base: 'a', latest: 'a' });

  await dispatch(savePublished(999, true));

  expect(getState().dashboardInfo.versions).toEqual({ base: 'a', latest: 'a' });
  stubs.restore();
});

test('the published toggle sends If-Match: * so its replaced version is read under the lock', async () => {
  const stubs = stubWrites('a', 'b');
  const { dispatch } = liveStore({ base: 'a', latest: 'a' });

  await dispatch(savePublished(1, true));

  expect(lastPutHeaders(stubs.put)['If-Match']).toBe('*');
  stubs.restore();
});

test('an overwrite whose fresh read has no ETag sends no PUT and shows an error', async () => {
  const stubs = stubWrites('a', 'b');
  stubs.get.mockResolvedValue({
    json: { result: mockDashboardData },
    response: new Response('{}'),
  } as any);
  const { dispatch, getState } = liveStore({ base: 'a', latest: 'a' });
  const seen: any[] = [];
  const recording = (action: any) => {
    seen.push(action);
    return dispatch(action);
  };

  await saveDashboardRequest(
    mockDashboardData,
    1,
    SAVE_TYPE_OVERWRITE_CONFIRMED,
  )(recording, getState);

  expect(stubs.put).not.toHaveBeenCalled();
  expect(
    seen.some(
      a => a?.type === ADD_TOAST && a.payload.toastType === ToastType.Danger,
    ),
  ).toBe(true);
  stubs.restore();
});

test('a refused colour sync is logged, never an unhandled rejection', async () => {
  const put = jest
    .spyOn(SupersetClient, 'put')
    .mockRejectedValue(new Response('{}', { status: 409 }));
  const logged = jest.spyOn(logging, 'warn').mockImplementation(() => {});
  const unhandled = jest.fn();
  process.on('unhandledRejection', unhandled);
  const { dispatch } = liveStore({ base: 'a', latest: 'a' });

  await dispatch(persistDashboardLabelsColor());
  await new Promise(resolve => setTimeout(resolve, 20));

  process.off('unhandledRejection', unhandled);
  expect(unhandled).not.toHaveBeenCalled();
  expect(logged).toHaveBeenCalled();
  put.mockRestore();
  logged.mockRestore();
});

// A pending "Leave site?" prompt: dispatch the event the browser would.
const leavePromptArmed = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

test('Save as a copy writes nothing to the original dashboard and leaves without a prompt', async () => {
  const stubs = stubWrites('a', 'b');
  const post = jest.spyOn(SupersetClient, 'post').mockResolvedValue({
    json: { result: { id: 2, last_modified_time: 1 } },
  } as any);
  // the original moved on ('c'): any write to it now would be refused
  const { dispatch, getState } = liveStore({ base: 'a', latest: 'c' });
  armUnsavedChangesPrompt(true);
  // the dashboard header's own prompt (useUnsavedChangesPrompt → useBeforeUnload), still armed
  const headerPrompt = renderHook(() => useBeforeUnload(true));
  let armedAtNavigation: boolean | undefined;
  mockNavigateTo.mockImplementationOnce(() => {
    armedAtNavigation = leavePromptArmed();
  });

  await saveDashboardRequest(
    mockDashboardData,
    1,
    SAVE_TYPE_NEWDASHBOARD,
  )(dispatch, getState);
  await new Promise(resolve => setTimeout(resolve, 20));

  expect(post.mock.calls[0][0].endpoint).toBe('/api/v1/dashboard/1/copy/');
  expect(stubs.put).not.toHaveBeenCalled();
  expect(stubs.request).not.toHaveBeenCalled();
  expect(mockNavigateTo).toHaveBeenCalledWith('/dashboard/2/');
  expect(armedAtNavigation).toBe(false);
  // the copy carries its own cross-filter configuration
  expect(
    JSON.parse(post.mock.calls[0][0].jsonPayload.json_metadata),
  ).toHaveProperty('chart_configuration');
  armUnsavedChangesPrompt(false);
  headerPrompt.unmount();
  post.mockRestore();
  stubs.restore();
});

// ZetaIQ: the first Save of a new dashboard leaves for the stored one with the
// "Leave site?" prompt already off (live 2026-11-30: still armed, it cancelled
// the page load, and the editor stayed on /dashboard/new/ with no id).
test('the first Save of a new dashboard leaves for it without a prompt', async () => {
  const post = jest
    .spyOn(SupersetClient, 'post')
    .mockResolvedValue({ json: { id: 42 } } as any);
  const { dispatch, getState } = liveStore({ base: null, latest: null });
  armUnsavedChangesPrompt(true);
  // The dashboard header's own prompt (useUnsavedChangesPrompt → useBeforeUnload) holds
  // hasUnsavedChanges until the next render: live, it was the one that cancelled the load.
  const headerPrompt = renderHook(() => useBeforeUnload(true));
  let armedAtNavigation: boolean | undefined;
  mockNavigateTo.mockImplementationOnce(() => {
    armedAtNavigation = leavePromptArmed();
  });

  await saveDashboardRequest(
    { ...mockDashboardData, zetaPath: 'QA', uuid: 'u-9' },
    NEW_DASHBOARD_ID,
    SAVE_TYPE_OVERWRITE,
  )(dispatch, getState);

  expect(mockNavigateTo).toHaveBeenCalledWith(
    '/superset/dashboard/42/?edit=true',
    { assign: true },
  );
  expect(armedAtNavigation).toBe(false);
  armUnsavedChangesPrompt(false);
  headerPrompt.unmount();
  post.mockRestore();
});

// ZetaIQ: charts made from the edit (src/dashboard/util/editDraft) are linked by the Save's
// positions; the ones taken off the layout before the Save are deleted, and the draft goes.
const withPageDraft = (createdChartIds: number[], key = 'd1') => {
  window.history.replaceState(
    null,
    '',
    `/superset/dashboard/1/?edit=true&zeta_draft=${key}`,
  );
  saveDraft({
    key,
    dashboardId: key === 'd1' ? 1 : 0,
    title: 'Edited',
    folder: null,
    layout: {},
    info: {},
    base: null,
    returnPath: '',
    createdChartIds,
    pendingChartIds: [],
  });
};
const withPositions = {
  ...mockDashboardData,
  metadata: { positions: mockDashboardData.positions },
};

test('a Save links the charts made from the edit and deletes the ones taken off it', async () => {
  const stubs = stubWrites('a', 'b');
  const del = jest
    .spyOn(SupersetClient, 'delete')
    .mockResolvedValue({} as any);
  withPageDraft([18, 999]); // 18 is on the layout, 999 was taken off
  const { dispatch, getState } = liveStore({ base: 'a', latest: 'a' });

  await saveDashboardRequest(
    withPositions,
    1,
    SAVE_TYPE_OVERWRITE,
  )(dispatch, getState);

  const sent = JSON.parse(
    JSON.parse(stubs.put.mock.calls[0][0].body).json_metadata,
  );
  expect(chartIdsOf(sent.positions)).toContain(18);
  await waitFor(() =>
    expect(del).toHaveBeenCalledWith({ endpoint: '/api/v1/chart/?q=!(999)' }),
  );
  expect(readDraft('d1')).toBeNull();
  del.mockRestore();
  stubs.restore();
});

test('a Save refused as stale keeps the draft for the next try', async () => {
  const stubs = stubWrites('a', 'b');
  stubs.put.mockRejectedValueOnce(new Response('{}', { status: 412 }));
  const del = jest.spyOn(SupersetClient, 'delete');
  withPageDraft([999]);
  const { dispatch, getState } = liveStore({ base: 'a', latest: 'a' });

  await saveDashboardRequest(
    withPositions,
    1,
    SAVE_TYPE_OVERWRITE,
  )(dispatch, getState);

  expect(readDraft('d1')?.createdChartIds).toEqual([999]);
  expect(del).not.toHaveBeenCalled();
  clearDraft('d1');
  del.mockRestore();
  stubs.restore();
});

test('the first Save of a new dashboard settles its draft before it leaves', async () => {
  const post = jest
    .spyOn(SupersetClient, 'post')
    .mockResolvedValue({ json: { id: 42 } } as any);
  const del = jest
    .spyOn(SupersetClient, 'delete')
    .mockResolvedValue({} as any);
  withPageDraft([18, 999], 'u-9');
  let deletesAtNavigation: number | undefined;
  mockNavigateTo.mockImplementationOnce(() => {
    deletesAtNavigation = del.mock.calls.length;
  });
  const { dispatch, getState } = liveStore({ base: null, latest: null });

  await saveDashboardRequest(
    { ...withPositions, zetaPath: 'QA', uuid: 'u-9' },
    NEW_DASHBOARD_ID,
    SAVE_TYPE_OVERWRITE,
  )(dispatch, getState);

  const sent = JSON.parse(post.mock.calls[0][0].jsonPayload.json_metadata);
  expect(chartIdsOf(sent.positions)).toContain(18);
  expect(del).toHaveBeenCalledWith({ endpoint: '/api/v1/chart/?q=!(999)' });
  // a page load would have cancelled the delete
  expect(deletesAtNavigation).toBe(1);
  expect(readDraft('u-9')).toBeNull();
  del.mockRestore();
  post.mockRestore();
});
