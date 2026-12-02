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
 * Modified by ZetaIQ: a chart opened from a dashboard is saved to that dashboard only;
 * an `explore.save.folder` extension picks the folders the save creates things in.
 * Modified by ZetaIQ: an overwrite sends If-Match and a 412 offers a copy or Overwrite;
 * adding to a dashboard retries once on a 412.
 * Modified by ZetaIQ: a chart made from a dashboard being edited (?zeta_draft) is recorded in the
 * edit's draft, not linked; the dashboard's own Save attaches it.
 */
/* eslint camelcase: 0 */
import {
  ChangeEvent,
  FormEvent,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from 'react';
import { Dispatch } from 'redux';
import { nanoid } from 'nanoid';
import rison from 'rison';
import { connect, useDispatch } from 'react-redux';
import { useHistory } from 'react-router-dom';
import {
  InfoTooltip,
  Button,
  AsyncSelect,
  Form,
  FormItem,
  Modal,
  Input,
  Loading,
  Divider,
  Flex,
  Typography,
  TreeSelect,
  type SelectValue,
} from '@superset-ui/core/components';
import { t } from '@apache-superset/core/translation';
import { logging } from '@apache-superset/core/utils';
import {
  DatasourceType,
  getExtensionsRegistry,
  isDefined,
  SupersetClient,
} from '@superset-ui/core';
import { css, styled, useTheme } from '@apache-superset/core/theme';
import { Alert } from '@apache-superset/core/components';
import { Radio } from '@superset-ui/core/components/Radio';
import { GRID_COLUMN_COUNT } from 'src/dashboard/util/constants';
import { canUserEditDashboard } from 'src/dashboard/util/permissionUtils';
import { setSaveChartModalVisibility } from 'src/explore/actions/saveModalActions';
import {
  SaveActionType,
  ChartStatusType,
  ExplorePageInitialData,
} from 'src/explore/types';
import { UserWithPermissionsAndRoles } from 'src/types/bootstrapTypes';
import {
  removeChartState,
  updateChartState,
} from 'src/dashboard/actions/dashboardState';
import { Dashboard } from 'src/types/Dashboard';
import { canOverwriteSlice as canOverwriteSliceFor } from 'src/explore/exploreUtils/canOverwriteSlice';
import { TabNode, TabTreeNode } from '../types';
import { CHART_WIDTH, CHART_HEIGHT } from 'src/dashboard/constants';
import { ifMatch, versionOf } from 'src/dashboard/live/versionTracker';
import {
  fetchEtag,
  StaleSaveError,
  StaleSummary,
} from 'src/dashboard/live/changeSummary';
import { StaleSaveModal } from 'src/dashboard/components/StaleSaveModal';
import {
  pageDraft,
  pageDraftKey,
  recordCreatedChart,
} from 'src/dashboard/util/editDraft';

// Session storage key for recent dashboard
const SK_DASHBOARD_ID = 'save_chart_recent_dashboard';

/**
 * Creates URLSearchParams with save action and slice ID, removing form_data_key.
 * Exported for testing purposes.
 */
export const createRedirectParams = (
  windowLocationSearch: string,
  chart: { id: number },
  action: string,
): URLSearchParams => {
  const searchParams = new URLSearchParams(windowLocationSearch);
  searchParams.set('save_action', action);
  searchParams.delete('form_data_key');
  searchParams.set('slice_id', chart.id.toString());
  return searchParams;
};

const putChartIntoLayout = async (
  dashboardId: number,
  chartId: number,
  tabId: string,
  sliceNameParam: string | undefined,
): Promise<void> => {
  const dashboardResponse = await SupersetClient.get({
    endpoint: `/api/v1/dashboard/${dashboardId}`,
  });
  const etag = dashboardResponse.response?.headers?.get('ETag') ?? null;

  const dashboardData = dashboardResponse.json.result;

  let positionJson = dashboardData.position_json;
  if (typeof positionJson === 'string') {
    positionJson = JSON.parse(positionJson);
  }
  positionJson = positionJson || {};

  const chartKey = `CHART-${chartId}`;

  // Find a row in the tab with available space
  const tabChildren = positionJson[tabId]?.children || [];
  let targetRowKey: string | null = null;

  for (const childKey of tabChildren) {
    const child = positionJson[childKey];
    if (child?.type === 'ROW') {
      const rowChildren = child.children || [];
      const totalWidth = rowChildren.reduce((sum: number, key: string) => {
        const component = positionJson[key];
        return sum + (component?.meta?.width || 0);
      }, 0);

      if (totalWidth + CHART_WIDTH <= GRID_COLUMN_COUNT) {
        targetRowKey = childKey;
        break;
      }
    }
  }

  const updatedPositionJson = { ...positionJson };

  // Create a new row if no existing row has space
  if (!targetRowKey) {
    targetRowKey = `ROW-${nanoid()}`;
    updatedPositionJson[targetRowKey] = {
      type: 'ROW',
      id: targetRowKey,
      children: [],
      parents: ['ROOT_ID', 'GRID_ID', tabId],
      meta: {
        background: 'BACKGROUND_TRANSPARENT',
      },
    };

    if (positionJson[tabId]) {
      updatedPositionJson[tabId] = {
        ...positionJson[tabId],
        children: [...(positionJson[tabId].children || []), targetRowKey],
      };
    } else {
      throw new Error(`Tab ${tabId} not found in positionJson`);
    }
  }

  updatedPositionJson[chartKey] = {
    type: 'CHART',
    id: chartKey,
    children: [],
    parents: ['ROOT_ID', 'GRID_ID', tabId, targetRowKey],
    meta: {
      width: CHART_WIDTH,
      height: CHART_HEIGHT,
      chartId,
      sliceName: sliceNameParam ?? `Chart ${chartId}`,
    },
  };

  // Add chart to the target row
  updatedPositionJson[targetRowKey] = {
    ...updatedPositionJson[targetRowKey],
    children: [...(updatedPositionJson[targetRowKey].children || []), chartKey],
  };

  await SupersetClient.put({
    endpoint: `/api/v1/dashboard/${dashboardId}`,
    headers: {
      'Content-Type': 'application/json',
      ...ifMatch(versionOf(etag)),
    },
    body: JSON.stringify({
      position_json: JSON.stringify(updatedPositionJson),
    }),
  });
};

/**
 * Adds a chart to a dashboard tab by updating the position_json.
 * The whole layout is sent, so the PUT carries the read's version; if
 * someone saved in between (412) it re-reads, rebuilds and retries once.
 * Exported for testing purposes.
 */
export const addChartToDashboard = async (
  dashboardId: number,
  chartId: number,
  tabId: string,
  sliceNameParam: string | undefined,
): Promise<void> => {
  try {
    await putChartIntoLayout(dashboardId, chartId, tabId, sliceNameParam);
  } catch (error) {
    if ((error as Response)?.status !== 412) throw error;
    await putChartIntoLayout(dashboardId, chartId, tabId, sliceNameParam);
  }
};

interface SaveModalProps {
  addDangerToast: (msg: string) => void;
  actions: Record<string, any>;
  form_data?: Record<string, any>;
  user: UserWithPermissionsAndRoles;
  alert?: string;
  sliceName?: string;
  slice?: Record<string, any>;
  can_overwrite?: boolean;
  datasource?: Record<string, any>;
  dashboardId: '' | number | null;
  isVisible: boolean;
  dispatch: Dispatch;
  metadata?: ExplorePageInitialData['metadata'];
}

export const StyledModal = styled(Modal)`
  .ant-modal-body {
    overflow: visible;
  }
`;

const SaveModal = ({
  addDangerToast,
  actions,
  form_data,
  user,
  alert: alertProp,
  sliceName = '',
  slice,
  can_overwrite,
  datasource,
  dashboardId: dashboardIdProp,
  isVisible,
  metadata,
}: SaveModalProps) => {
  const dispatch = useDispatch();
  const history = useHistory();
  const theme = useTheme();
  // ZetaIQ: made from a dashboard being edited (?zeta_draft): the chart is attached by that
  // dashboard's own Save, so nothing here links it; the draft records it and Save & go returns to
  // the edit. A param without its draft (another tab) saves with no dashboard.
  const fromDraft = useMemo(() => pageDraftKey() !== null, []);
  const draft = useMemo(() => pageDraft(), []);

  const canOverwriteSlice = useCallback(
    (): boolean =>
      canOverwriteSliceFor({ slice, user, canOverwrite: can_overwrite }),
    [can_overwrite, slice, user],
  );

  const [newSliceName, setNewSliceName] = useState<string | undefined>(
    sliceName,
  );
  const [datasetName, setDatasetName] = useState<string>(datasource?.name);
  const [action, setAction] = useState<SaveActionType>(
    canOverwriteSlice() ? ChartStatusType.overwrite : ChartStatusType.saveas,
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [dashboard, setDashboard] = useState<
    { label: string; value: string | number } | undefined
  >(undefined);
  const [tabsData, setTabsData] = useState<TabTreeNode[]>([]);
  // a refused overwrite (someone else saved the chart first)
  const [stale, setStale] = useState<{
    summary: StaleSummary;
    gotodash: boolean;
  } | null>(null);
  const [selectedTab, setSelectedTab] = useState<
    { label: string; value: string | number } | undefined
  >(undefined);

  const isNewDashboard = useCallback(
    (): boolean => typeof dashboard?.value === 'string',
    [dashboard?.value],
  );

  // ZetaIQ: the folder extension picks the folders the save creates things in (save-paths spec §7.4).
  const SaveFolderExtension = getExtensionsRegistry().get(
    'explore.save.folder',
  );
  const [folder, setFolder] = useState<{
    chart: string | null;
    dashboard: string | null;
    valid: boolean;
  }>({ chart: null, dashboard: null, valid: !SaveFolderExtension });
  const onFolderChange = useCallback(
    (value: {
      chart: string | null;
      dashboard: string | null;
      valid: boolean;
    }) => setFolder(value),
    [],
  );
  const chosenDashboardId = dashboard?.value;
  const chosenDashboardIds = useMemo(
    () => (typeof chosenDashboardId === 'number' ? [chosenDashboardId] : []),
    [chosenDashboardId],
  );

  const loadDashboard = useCallback(async (id: number) => {
    const response = await SupersetClient.get({
      endpoint: `/api/v1/dashboard/${id}`,
    });
    return response.json.result;
  }, []);

  const loadTabs = useCallback(
    async (dashboardId: number) => {
      try {
        const response = await SupersetClient.get({
          endpoint: `/api/v1/dashboard/${dashboardId}/tabs`,
        });

        const { result } = response.json;
        if (!result || !Array.isArray(result.tab_tree)) {
          logging.warn('Invalid tabs response format');
          setTabsData([]);
          return [];
        }
        const tabTree = result.tab_tree;
        const gridTabIds = new Set<string>();
        const convertToTreeData = (nodes: TabNode[]): TabTreeNode[] =>
          nodes.map(node => {
            const isGridTab =
              Array.isArray(node.parents) && node.parents.includes('GRID_ID');
            if (isGridTab) {
              gridTabIds.add(node.value);
            }
            return {
              value: node.value,
              title: node.title,
              key: node.value,
              children:
                node.children && node.children.length > 0
                  ? convertToTreeData(node.children)
                  : undefined,
            };
          });

        const treeData = convertToTreeData(tabTree);

        // Add "Out of tab" option at the beginning
        if (gridTabIds.size > 0) {
          const tabsDataWithOutOfTab = [
            {
              value: 'OUT_OF_TAB',
              title: 'Out of tab',
              key: 'OUT_OF_TAB',
              children: undefined,
            },
            ...treeData,
          ];

          setTabsData(tabsDataWithOutOfTab);
          setSelectedTab({ value: 'OUT_OF_TAB', label: 'Out of tab' });
        } else if (treeData.length > 0) {
          const firstTab = treeData[0];
          setTabsData(treeData);
          setSelectedTab({ value: firstTab.value, label: firstTab.title });
        } else {
          setTabsData([]);
        }

        return treeData;
      } catch (error) {
        logging.error('Error loading tabs:', error);
        setTabsData([]);
        return [];
      }
    },
    [setTabsData, setSelectedTab],
  );

  useEffect(() => {
    const initializeDashboard = async () => {
      if (fromDraft) return;
      let dashboardId = dashboardIdProp;
      if (!dashboardId) {
        let lastDashboard = null;
        try {
          lastDashboard = sessionStorage.getItem(SK_DASHBOARD_ID);
        } catch (error) {
          // continue regardless of error
        }
        dashboardId = lastDashboard && parseInt(lastDashboard, 10);
      }
      if (dashboardId) {
        try {
          const result = (await loadDashboard(dashboardId)) as Dashboard;
          if (
            canUserEditDashboard(result, user) &&
            !result.is_managed_externally
          ) {
            setDashboard({ label: result.dashboard_title, value: result.id });
            await loadTabs(dashboardId);
          }
        } catch (error) {
          logging.warn(error);
          addDangerToast(
            t('An error occurred while loading dashboard information.'),
          );
        }
      } else {
        const metadataDashboards = metadata?.dashboards;
        if (metadataDashboards?.length) {
          // Fallback: the chart is already on one or more dashboards (from Explore API
          // metadata). Pre-populate with the first dashboard the user can edit so the
          // "Save & go to dashboard" button works out of the box.
          try {
            let editable: Dashboard | undefined;
            for (const { id } of metadataDashboards) {
              // eslint-disable-next-line no-await-in-loop
              const result = await loadDashboard(id).catch(() => null);
              if (
                result &&
                canUserEditDashboard(result, user) &&
                !result.is_managed_externally
              ) {
                editable = result as Dashboard;
                break;
              }
            }
            if (editable) {
              setDashboard({
                label: editable.dashboard_title,
                value: editable.id,
              });
              await loadTabs(editable.id);
            }
          } catch (error) {
            logging.warn(error);
          }
        }
      }
    };
    initializeDashboard();
  }, [
    fromDraft,
    dashboardIdProp,
    user,
    metadata,
    loadDashboard,
    loadTabs,
    addDangerToast,
  ]);

  const handleDatasetNameChange = useCallback(
    (e: FormEvent<HTMLInputElement>) => {
      // @ts-expect-error
      setDatasetName(e.target.value);
    },
    [],
  );

  const onSliceNameChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setNewSliceName(event.target.value);
    },
    [],
  );

  const onDashboardChange = useCallback(
    async (value: SelectValue) => {
      // AsyncSelect's onChange is typed with the broad antd SelectValue, but
      // this Select is single-mode with labeled options, so the runtime value
      // is either a { label, value } object or null/undefined when cleared.
      const newDashboard =
        value && typeof value === 'object' && !Array.isArray(value)
          ? (value as { label: string; value: string | number })
          : undefined;
      setDashboard(newDashboard);
      setTabsData([]);
      setSelectedTab(undefined);

      if (newDashboard && typeof newDashboard.value === 'number') {
        await loadTabs(newDashboard.value);
      }
    },
    [loadTabs],
  );

  const changeAction = useCallback((newAction: SaveActionType) => {
    setAction(newAction);
  }, []);

  const onHide = useCallback(() => {
    dispatch(setSaveChartModalVisibility(false));
  }, [dispatch]);

  const addChartToDashboardTab = useCallback(
    async (
      dashboardId: number,
      chartId: number,
      tabId: string,
      sliceNameParam: string | undefined,
    ) => {
      try {
        await addChartToDashboard(dashboardId, chartId, tabId, sliceNameParam);
      } catch (error) {
        throw new Error(`Error adding chart to dashboard tab: ${error}`);
      }
    },
    [],
  );

  const saveOrOverwrite = useCallback(
    async (
      gotodash: boolean,
      // the stale-save choices: save as a copy, or overwrite from `version`
      override: { action?: SaveActionType; version?: string | null } = {},
    ) => {
      const saveAction = override.action ?? action;
      setIsLoading(true);
      const tableState = form_data?.table_state;
      const sliceId = slice?.slice_id;
      const vizType = form_data?.viz_type;
      if (sliceId && vizType && tableState) {
        dispatch(updateChartState(sliceId, vizType, tableState));
      }

      //  Create or retrieve dashboard
      type DashboardGetResponse = {
        id: number;
        url: string;
        dashboard_title: string;
      };

      try {
        // Persist the form data before any datasource conversion. Saving a
        // Query as a dataset rewrites form_data through changeDatasource, so
        // re-applying this render's Query-backed copy afterwards would undo
        // that conversion right before createSlice reads the store, making
        // the chart API receive datasource_type="query". Dashboard assignment
        // does not travel through form_data -- create/updateSlice receive it
        // as an explicit argument.
        const formData = form_data || {};
        // oxlint-disable-next-line react/immutability -- upstream mutation, kept as is
        delete formData.url_params;
        actions.setFormData({ ...formData });

        if (datasource?.type === DatasourceType.Query) {
          const { schema, sql, database } = datasource;
          const { templateParams } = datasource;

          await actions.saveDataset({
            schema,
            sql,
            database,
            templateParams,
            datasourceName: datasetName,
          });
        }

        //  Get chart dashboards
        let sliceDashboards: number[] = [];
        if (slice && saveAction === 'overwrite') {
          sliceDashboards = await actions.getSliceDashboards(slice);
        }

        let dashboardResult: DashboardGetResponse | null = null;
        let selectedTabId: string | undefined;
        let createdDashboardId: number | undefined;
        if (dashboard) {
          let validId = dashboard.value;
          if (isNewDashboard()) {
            const response = await (SaveFolderExtension
              ? actions.createDashboard(dashboard.label, folder.dashboard)
              : actions.createDashboard(dashboard.label));
            validId = response.id;
            // it exists now: a retry (after a refused overwrite) reuses it
            setDashboard({ label: dashboard.label, value: validId });
            createdDashboardId = response.id;
          }

          try {
            dashboardResult = await loadDashboard(validId as number);
          } catch (error) {
            actions.saveSliceFailed();
            return;
          }

          if (isDefined(dashboardResult) && isDefined(dashboardResult?.id)) {
            sliceDashboards = sliceDashboards.includes(dashboardResult.id)
              ? sliceDashboards
              : [...sliceDashboards, dashboardResult.id];
            if (
              saveAction === ChartStatusType.saveas &&
              selectedTab?.value !== 'OUT_OF_TAB'
            ) {
              selectedTabId = selectedTab?.value as string;
            }
          }
        }

        //  Update or create slice
        let value: { id: number };
        if (saveAction === 'overwrite') {
          value = await actions.updateSlice(
            'version' in override
              ? { ...slice, version_uuid: override.version }
              : slice,
            newSliceName,
            sliceDashboards,
            dashboardResult
              ? {
                  title: dashboardResult.dashboard_title,
                  new: isNewDashboard(),
                }
              : null,
          );
        } else {
          const addedTo = dashboardResult
            ? {
                title: dashboardResult.dashboard_title,
                new: isNewDashboard(),
              }
            : null;
          try {
            value = await (SaveFolderExtension
              ? actions.createSlice(
                  newSliceName,
                  sliceDashboards,
                  addedTo,
                  folder.chart,
                )
              : actions.createSlice(newSliceName, sliceDashboards, addedTo));
          } catch (error) {
            // ZetaIQ: the empty dashboard made for this chart a moment ago must not stay behind.
            if (createdDashboardId && dashboard) {
              // gone again: a retry creates a new one
              setDashboard({ label: dashboard.label, value: dashboard.label });
              await SupersetClient.delete({
                endpoint: `/api/v1/dashboard/${createdDashboardId}`,
              }).catch(() =>
                addDangerToast(
                  t(
                    'The new dashboard "%s" was left empty in its folder',
                    dashboard.label,
                  ),
                ),
              );
            }
            // createSlice already reported the failure (saveSliceFailed); the dialog stays open.
            return;
          }
          if (dashboardResult && selectedTabId) {
            try {
              await addChartToDashboardTab(
                dashboardResult.id,
                value.id,
                selectedTabId,
                newSliceName,
              );
            } catch (error) {
              logging.error('Error adding chart to dashboard tab:', error);
              addDangerToast(
                t(
                  'Chart was saved but could not be added to the selected tab.',
                ),
              );
            }
          }
        }

        if (draft) {
          // made for the dashboard being edited; an overwrite is of a chart recorded already, or not its own
          if (saveAction !== 'overwrite') recordCreatedChart(draft.key, value.id);
          if (gotodash) {
            dispatch(removeChartState(value.id));
            history.push(draft.returnPath);
            return;
          }
        }

        try {
          if (dashboardResult) {
            sessionStorage.setItem(SK_DASHBOARD_ID, `${dashboardResult.id}`);
          } else {
            sessionStorage.removeItem(SK_DASHBOARD_ID);
          }
        } catch (error) {
          // continue regardless of error
        }

        // Go to new dashboard url
        if (gotodash && dashboardResult) {
          let { url } = dashboardResult;
          // OUT_OF_TAB is a synthetic 'no tab' sentinel — it isn't a real
          // dashboard anchor, so skip appending it as a URL fragment.
          if (selectedTab?.value && selectedTab.value !== 'OUT_OF_TAB') {
            url += `#${selectedTab.value}`;
          }
          dispatch(removeChartState(value.id));
          history.push(url);
          return;
        }
        const searchParams = createRedirectParams(
          window.location.search,
          value,
          saveAction,
        );
        history.replace(`/explore/?${searchParams.toString()}`, {
          saveAction,
        });

        setIsLoading(false);
        onHide();
      } catch (error) {
        if (!(error instanceof StaleSaveError)) throw error;
        setStale({ summary: error.summary, gotodash });
      } finally {
        setIsLoading(false);
      }
    },
    [
      form_data,
      slice,
      dispatch,
      datasource,
      datasetName,
      actions,
      action,
      dashboard,
      isNewDashboard,
      loadDashboard,
      selectedTab,
      newSliceName,
      addChartToDashboardTab,
      addDangerToast,
      SaveFolderExtension,
      folder,
      history,
      onHide,
      draft,
    ],
  );

  const renderStaleSave = () =>
    stale && (
      <StaleSaveModal
        title={t('This chart was changed after you opened it')}
        summary={stale.summary}
        onHide={() => setStale(null)}
        onDiscard={() => {
          setStale(null);
          onHide();
          // the saved chart, without this tab's unsaved form data
          history.push(`/explore/?slice_id=${slice?.slice_id}`);
        }}
        onCopy={() => {
          setStale(null);
          saveOrOverwrite(stale.gotodash, {
            action: ChartStatusType.saveas,
          }).catch(() => actions.saveSliceFailed());
        }}
        onOverwrite={() => {
          setStale(null);
          // This one save is sent against the version saved now (still
          // guarded); `slice.version_uuid` stays until a save lands and
          // Explore reloads the chart.
          fetchEtag(`/api/v1/chart/${slice?.slice_id}`)
            .then(etag =>
              saveOrOverwrite(stale.gotodash, { version: versionOf(etag) }),
            )
            .catch(() => actions.saveSliceFailed());
        }}
      />
    );

  const loadDashboards = useCallback(
    async (search: string, page: number, pageSize: number) => {
      const queryParams = rison.encode({
        columns: ['id', 'dashboard_title'],
        filters: [
          {
            col: 'dashboard_title',
            opr: 'ct',
            value: search,
          },
          {
            col: 'id',
            opr: 'is_editable',
            value: true,
          },
          {
            col: 'is_managed_externally',
            opr: 'eq',
            value: false,
          },
        ],
        page,
        page_size: pageSize,
        order_column: 'dashboard_title',
      });

      const { json } = await SupersetClient.get({
        endpoint: `/api/v1/dashboard/?q=${queryParams}`,
      });
      const { result, count } = json;
      return {
        data: result.map(
          (dashboardItem: { id: number; dashboard_title: string }) => ({
            value: dashboardItem.id,
            label: dashboardItem.dashboard_title,
          }),
        ),
        totalCount: count,
      };
    },
    [],
  );

  const onTabChange = useCallback(
    (value: string) => {
      if (value) {
        const findTabInTree = (data: TabTreeNode[]): TabTreeNode | null => {
          for (const item of data) {
            if (item.value === value) {
              return item;
            }
            if (item.children) {
              const found = findTabInTree(item.children);
              if (found) return found;
            }
          }
          return null;
        };

        const foundTab = findTabInTree(tabsData);
        if (foundTab) {
          setSelectedTab({
            value: foundTab.value,
            label: foundTab.title,
          });
        }
      } else {
        setSelectedTab(undefined);
      }
    },
    [tabsData],
  );

  const info = useMemo(() => {
    const newDashboard = isNewDashboard();
    let chartWillBeCreated = false;
    if (slice && (action !== 'overwrite' || !canOverwriteSlice())) {
      chartWillBeCreated = true;
    }
    if (chartWillBeCreated && newDashboard) {
      return t('A new chart and dashboard will be created.');
    }
    if (chartWillBeCreated) {
      return t('A new chart will be created.');
    }
    if (newDashboard) {
      return t('A new dashboard will be created.');
    }
    return null;
  }, [isNewDashboard, slice, action, canOverwriteSlice]);

  const renderSaveChartModal = () => (
    <Form data-test="save-modal-body" layout="vertical">
      <FormItem data-test="radio-group">
        <Radio
          id="overwrite-radio"
          disabled={!canOverwriteSlice()}
          checked={action === 'overwrite'}
          onChange={() => changeAction('overwrite')}
          data-test="save-overwrite-radio"
        >
          {t('Save (Overwrite)')}
        </Radio>
        {slice && !canOverwriteSlice() && (
          <div>
            <Typography.Text type="secondary">
              {slice.is_managed_externally
                ? t(
                    "This chart is managed externally and can't be overwritten in Superset.",
                  )
                : t(
                    'Must be a chart editor to overwrite this chart. Save as a new chart instead.',
                  )}
            </Typography.Text>
          </div>
        )}
        <Radio
          id="saveas-radio"
          data-test="saveas-radio"
          checked={action === ChartStatusType.saveas}
          onChange={() => changeAction('saveas')}
        >
          {t('Save as...')}
        </Radio>
      </FormItem>
      <Divider />
      <FormItem label={t('Chart name')} required>
        <Input
          name="new_slice_name"
          type="text"
          placeholder={t('Name')}
          value={newSliceName}
          onChange={onSliceNameChange}
          data-test="new-chart-name"
        />
      </FormItem>
      {datasource?.type === 'query' && (
        <FormItem
          label={
            <Flex align="center" gap={theme.sizeUnit}>
              {t('Dataset Name')}
              <InfoTooltip
                data-test="info-tooltip-icon"
                tooltip={t('A reusable dataset will be saved with your chart.')}
                placement="right"
              />
            </Flex>
          }
          required
        >
          <Input
            name="dataset_name"
            type="text"
            placeholder={t('Dataset Name')}
            value={datasetName}
            onChange={handleDatasetNameChange}
            data-test="new-dataset-name"
          />
        </FormItem>
      )}
      <FormItem
        label={t('Add to dashboard')}
        data-test="save-chart-modal-select-dashboard-form"
      >
        {/* Modified by ZetaIQ: opened from a dashboard, the chart is saved there only. */}
        <AsyncSelect
          allowClear={!dashboardIdProp && !draft}
          allowNewOptions={!dashboardIdProp && !draft}
          disabled={!!dashboardIdProp || !!draft}
          ariaLabel={t('Select a dashboard')}
          options={loadDashboards}
          onChange={onDashboardChange}
          value={draft ? { label: draft.title, value: draft.key } : dashboard}
          placeholder={
            <div>
              <b>{t('Select')}</b>
              {t(' a dashboard OR ')}
              <b>{t('create')}</b>
              {t(' a new one')}
            </div>
          }
        />
      </FormItem>
      {action === ChartStatusType.saveas && (
        <FormItem
          label={t('Add to tabs')}
          data-test="save-chart-modal-select-tabs-form"
        >
          <TreeSelect
            showSearch
            allowClear
            treeDefaultExpandAll
            treeData={tabsData}
            onChange={onTabChange}
            value={selectedTab?.value}
            disabled={
              !dashboard ||
              typeof dashboard.value === 'string' ||
              tabsData.length === 0
            }
            placeholder={t('Select a tab')}
          />
        </FormItem>
      )}
      {SaveFolderExtension && (
        <SaveFolderExtension
          chartId={slice?.slice_id ?? null}
          action={action}
          sourceChartId={
            action === ChartStatusType.saveas ? (slice?.slice_id ?? null) : null
          }
          dashboardIds={
            draft
              ? draft.dashboardId
                ? [draft.dashboardId]
                : []
              : chosenDashboardIds
          }
          newDashboardName={isNewDashboard() ? (dashboard?.label ?? null) : null}
          dashboardPath={draft?.folder ?? null}
          onChange={onFolderChange}
        />
      )}
      {info && <Alert type="info" message={info} closable={false} />}
      {alertProp && (
        <Alert
          css={{ marginTop: info ? 16 : undefined }}
          type="warning"
          message={alertProp}
          closable={false}
        />
      )}
    </Form>
  );

  const renderFooter = () => (
    <div data-test="save-modal-footer">
      <Button
        id="btn_cancel"
        buttonSize="small"
        onClick={onHide}
        buttonStyle="secondary"
      >
        {t('Cancel')}
      </Button>
      <Button
        id="btn_modal_save_goto_dash"
        buttonSize="small"
        disabled={
          isLoading ||
          !newSliceName ||
          !(dashboard || draft) ||
          !folder.valid ||
          (datasource?.type !== DatasourceType.Table && !datasetName)
        }
        onClick={() => saveOrOverwrite(true)}
      >
        {t('Save & go to dashboard')}
      </Button>
      <Button
        id="btn_modal_save"
        buttonSize="small"
        buttonStyle="primary"
        onClick={() => saveOrOverwrite(false)}
        disabled={
          isLoading ||
          !newSliceName ||
          !folder.valid ||
          (datasource?.type !== DatasourceType.Table && !datasetName)
        }
        data-test="btn-modal-save"
      >
        {t('Save')}
      </Button>
    </div>
  );

  return (
    <StyledModal
      show={isVisible}
      onHide={onHide}
      title={t('Save chart')}
      footer={renderFooter()}
    >
      {isLoading ? (
        <div
          css={css`
            display: flex;
            justify-content: center;
          `}
        >
          <Loading position="normal" />
        </div>
      ) : (
        renderSaveChartModal()
      )}
      {renderStaleSave()}
    </StyledModal>
  );
};

interface StateProps {
  datasource: any;
  slice: any;
  can_overwrite: boolean;
  user: UserWithPermissionsAndRoles;
  dashboards: any;
  alert: any;
  isVisible: boolean;
  metadata?: ExplorePageInitialData['metadata'];
}

function mapStateToProps({
  explore,
  saveModal,
  user,
}: Record<string, any>): StateProps {
  return {
    datasource: explore.datasource,
    slice: explore.slice,
    can_overwrite: explore.can_overwrite,
    user,
    dashboards: saveModal.dashboards,
    alert: saveModal.saveModalAlert,
    isVisible: saveModal.isVisible,
    metadata: explore.metadata,
  };
}

export default connect(mapStateToProps)(SaveModal);

// User for testing purposes need to revisit once we convert this to functional component
export { SaveModal as PureSaveModal };
