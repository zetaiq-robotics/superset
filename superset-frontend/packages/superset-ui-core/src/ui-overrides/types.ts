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
import {
  ReactNode,
  MouseEventHandler,
  ReactElement,
  ComponentType,
} from 'react';
import type { Editor } from 'brace';
import type { QueryData } from '../chart/types/QueryResponse';
import type {
  BaseFormData,
  LatestQueryFormData,
  QueryFormData,
} from '../query';
import type { JsonResponse } from '../connection';
import type { MenuItem } from '../components/Menu';

/**
 * A function which returns text (or marked-up text)
 * If what you want is a react component, don't use this. Use React.ComponentType instead.
 */
type ReturningDisplayable<P = void> = (props: P) => string | ReactElement;

/**
 * A function which returns the drill by options for a given dataset and chart's formData.
 */
export type LoadDrillByOptions = (
  datasetId: number,
  formData: BaseFormData,
) => Promise<JsonResponse>;

/**
 * This type defines all available extensions of Superset's default UI.
 * Namespace the keys here to follow the form of 'some_domain.functionality.item'.
 * Take care to name your keys well, as the name describes what this extension point's role is in Superset.
 *
 * When defining a new option here, take care to keep any parameters to functions (or components) minimal.
 * Any removal or alteration to a parameter will be considered a breaking change.
 */
interface MenuObjectChildProps {
  label: string;
  name?: string;
  icon?: React.ReactNode;
  index?: number;
  url?: string;
  isFrontendRoute?: boolean;
  perm?: string | boolean;
  view?: string;
  disable?: boolean;
}

// loose typing to avoid any circular dependencies
// refer to SSHTunnelSwitch component for strict typing
type SwitchProps = {
  db: object;
  changeMethods: {
    onParametersChange: (event: any) => void;
  };
  clearValidationErrors: () => void;
};

type ConfigDetailsProps = {
  embeddedId: string;
};

type RightMenuItemIconProps = {
  menuChild: MenuObjectChildProps;
};

type DatabaseDeleteRelatedExtensionProps = {
  database: object;
};

type DatasetDeleteRelatedExtensionProps = {
  dataset: object;
};

/**
 * Interface for extensions to database connections
 */
export interface DatabaseConnectionExtension {
  /**
   * Display title text for the extension show when creating a database connection
   */
  title: string;
  /**
   * url or dataURI (recommended) of a logo to use in place of a title.  title is fallback display if no logo is provided
   */
  logo?: ComponentType<any>;
  /**
   * Descriptive text displayed under the logo or title to provide user with more context about the configuration section
   */
  description: ComponentType<any>;
  /**
   * React component to render for display in the database connection configuration
   */
  component: ComponentType<any>;
  /**
   * Is the database extension enabled?
   */
  enabled: () => boolean;

  /**
   * Callbacks
   */
  // TODO: we need to move the db types to superset-ui/core in order to import them correctly
  onSave: (componentState: any, db: any) => any;
  onEdit?: (componentState: any) => void;
  onDelete?: (db: any) => void;
}

/**
 * Interface for extensions SQL Form.
 * These will be passed from the SQLEditor
 *
 * @param queryEditorId the queryEditor's id
 * @param setQueryEditorAndSaveSqlWithDebounce Debounced function that saves a query into the query editor
 * @param startQuery Callback that starts a query from the query editor
 */
export interface SQLFormExtensionProps {
  queryEditorId: string;
  setQueryEditorAndSaveSqlWithDebounce: (sql: string) => void;
  startQuery: (ctasArg?: any, ctas_method?: any) => void;
}

export interface SQLResultTableExtensionProps {
  queryId: string;
  orderedColumnKeys: string[];
  data: Record<string, unknown>[];
  height: number;
  filterText?: string;
  expandedColumns?: string[];
  allowHTML?: boolean;
}

export interface SQLTablePreviewExtensionProps {
  dbId: number;
  catalog?: string;
  schema: string;
  tableName: string;
}

/**
 * Interface for extensions to Slice Header
 */
export interface SliceHeaderExtension {
  sliceId: number;
  dashboardId: number;
}

/**
 * Interface for extensions to the Slice Header more-options menu
 */
export interface SliceHeaderMenuExtension extends SliceHeaderExtension {
  sliceName: string;
}

/**
 * Interface for extensions to Embed Modal
 */
export interface DashboardEmbedModalExtensions {
  dashboardId: string;
  show: boolean;
  onHide: () => void;
}

export interface ButtonProps {
  name: ReactNode;
  onClick?: MouseEventHandler<HTMLElement>;
  'data-test'?: string;
  buttonStyle:
    | 'primary'
    | 'secondary'
    | 'dashed'
    | 'link'
    | 'warning'
    | 'success'
    | 'tertiary';
}

export interface SubMenuProps {
  buttons?: Array<ButtonProps>;
  name?: string | ReactNode;
  activeChild?: string;
}

export interface CustomAutoCompleteArgs {
  queryEditorId: string;
  dbId?: string | number;
  catalog?: string | null;
  schema?: string;
}

interface AutocompleteItem {
  name: string;
  value: string;
  score: number;
  meta: string;
  label?: string;
  docHTML?: string;
  docText?: string;
}

export interface CustomAutocomplete extends AutocompleteItem {
  insertMatch?: (editor: Editor, data: AutocompleteItem) => void;
}

export interface DateFilterControlProps {
  name: string;
  onChange: (timeRange: string) => void;
  value?: string;
  onOpenPopover?: () => void;
  onClosePopover?: () => void;
  overlayStyle?: 'Modal' | 'Popover';
  isOverflowingFilterBar?: boolean;
}

export interface ExploreChartHeaderProps {
  chartId: number;
  queriesResponse: QueryData[] | null;
  sliceFormData: QueryFormData | null;
  queryFormData: QueryFormData;
  lastRendered: number;
  latestQueryFormData: LatestQueryFormData;
  chartUpdateEndTime: number | null;
  chartUpdateStartTime: number;
  queryController: AbortController | null;
  triggerQuery: boolean;
}

// Modified by ZetaIQ: an extension can replace Explore's datasource panel (chart builder spec §8, F1).
export interface ExploreDatasourcePanelBaseProps {
  formData: QueryFormData;
  datasource: unknown;
  controls: unknown;
  actions: unknown;
  width: number;
}

export interface ExploreDatasourcePanelProps extends ExploreDatasourcePanelBaseProps {
  /** The stock panel, for charts the extension doesn't handle. */
  Fallback: ComponentType<ExploreDatasourcePanelBaseProps>;
}

// Modified by ZetaIQ: the dashboard editor's chart picker can be scoped by a folder control.
export type DashboardSlicesFolderFilter = {
  col: 'id';
  opr: 'zeta_path';
  value: string;
};

export interface DashboardSlicesFolderProps {
  /** Re-fetches the picker's charts with these filters added; [] clears them. */
  onFilter(filters: DashboardSlicesFolderFilter[]): void;
  /** Ids of the charts the picker lists. */
  chartIds: number[];
}

// Modified by ZetaIQ: the folder field of a dashboard's first Save and of "Save as".
export interface DashboardSaveFolderProps {
  /** "new": a dashboard not stored yet; "saveas": a copy of a stored one. */
  mode: 'new' | 'saveas';
  /** The folder to start at: the one the page was opened in, if any. */
  sourcePath: string | null;
  /** "saveas": the dashboard being copied (the field starts at its folder). */
  dashboardId?: number;
  /** Called on every change; Save waits for `valid`. */
  onChange(path: string | null, valid: boolean): void;
}

// Modified by ZetaIQ: the folder of everything a dashboard or chart import creates.
export interface ImportFolderProps {
  onChange(path: string | null, valid: boolean): void;
}

// Modified by ZetaIQ: a field in Explore's save dialog that files the saved chart.
export interface ExploreSaveFolderProps {
  /** The chart open in Explore; null for a new chart. */
  chartId: number | null;
  action: 'overwrite' | 'saveas';
  /** The chart a "Save as" starts from; null otherwise. */
  sourceChartId: number | null;
  /** The existing dashboard chosen in the dialog, if any. */
  dashboardIds: number[];
  /** The name of a new dashboard being created with the chart, if any. */
  newDashboardName: string | null;
  /** The folder of a dashboard not stored yet that the chart is made for (its edit's draft). */
  dashboardPath?: string | null;
  /**
   * Called on every change: the folder for a chart the save creates, the folder for a new dashboard,
   * and whether both are valid. Save waits for `valid`; the folders travel as X-Zeta-Path
   * (docs/specs/2026-11-19-dashboard-save-paths-design.md §7.4).
   */
  onChange(value: {
    chart: string | null;
    dashboard: string | null;
    valid: boolean;
  }): void;
}

/**
 * Modified by ZetaIQ: a dashboard link as the links group of the filters window edits it. The stored shape
 * (json_metadata.zeta_links) belongs to the extension that renders `dashboard.links.form`.
 */
export type ZetaLinkDraft = { id: string; title: string } & Record<
  string,
  unknown
>;

export type Extensions = Partial<{
  'alertsreports.header.icon': ComponentType;
  'load.drillby.options': LoadDrillByOptions;
  'embedded.documentation.configuration_details': ComponentType<ConfigDetailsProps>;
  'embedded.documentation.description': ReturningDisplayable;
  'embedded.documentation.url': string;
  'embedded.modal': ComponentType<DashboardEmbedModalExtensions>;
  // Modified by ZetaIQ: a component before the dashboard title (a way back to the list).
  'dashboard.nav.left': ComponentType;
  'dashboard.nav.right': ComponentType;
  // Modified by ZetaIQ: a component at the end of the filter bar's controls (dashboard links), in both orientations,
  // shown with or without filters; above the dashboard grid while viewing; and the form of one link in the filters
  // window.
  'dashboard.filterbar.end': ComponentType<{
    dashboardId: number;
    orientation: 'HORIZONTAL' | 'VERTICAL';
  }>;
  'dashboard.content.top': ComponentType<{ dashboardId: number }>;
  'dashboard.links.form': ComponentType<{
    link: ZetaLinkDraft;
    dashboardId: number;
    /** `valid`: the link can be saved as it stands (title and its dashboards set). */
    onChange: (next: ZetaLinkDraft, valid: boolean) => void;
  }>;
  // Modified by ZetaIQ: whether timed refresh can run now, and why not (e.g. the time window is fixed, so a refresh
  // would re-run the same data). Called on every render of the dashboard header and the refresh dialog, so it may
  // use React hooks.
  'dashboard.refresh.policy': () => { allowed: boolean; reason?: string };
  // Modified by ZetaIQ: a control above the dashboard editor's chart list, and a line under each chart's name.
  'dashboard.slices.folder': ComponentType<DashboardSlicesFolderProps>;
  'dashboard.slices.itemSubtitle': ComponentType<{ chartId: number }>;
  'home.submenu': ComponentType<SubMenuProps>;
  'navbar.right-menu.item.icon': ComponentType<RightMenuItemIconProps>;
  'navbar.right': ComponentType;
  'report-modal.dropdown.item.icon': ComponentType;
  'root.context.provider': ComponentType<{ children?: ReactNode }>;

  'welcome.message': ComponentType;
  'welcome.banner': ComponentType;
  'welcome.main.replacement': ComponentType;
  'ssh_tunnel.form.switch': ComponentType<SwitchProps>;
  'databaseconnection.extraOption': DatabaseConnectionExtension;
  /* Custom components to show in the database and dataset delete modals */
  'database.delete.related': ComponentType<DatabaseDeleteRelatedExtensionProps>;
  'dataset.delete.related': ComponentType<DatasetDeleteRelatedExtensionProps>;
  // Modified by ZetaIQ: a "Folder" cell per chart in the dataset editor's Usage tab.
  'dataset.usage.chartFolder': ComponentType<{ chartId: number }>;
  'sqleditor.extension.form': ComponentType<SQLFormExtensionProps>;
  'sqleditor.extension.resultTable': ComponentType<SQLResultTableExtensionProps>;
  'dashboard.slice.header': ComponentType<SliceHeaderExtension>;
  'dashboard.slice.header.menu': (
    context: SliceHeaderMenuExtension,
  ) => MenuItem[];
  'sqleditor.extension.customAutocomplete': (
    args: CustomAutoCompleteArgs,
  ) => CustomAutocomplete[] | undefined;
  'sqleditor.extension.tablePreview': [
    string,
    ComponentType<SQLTablePreviewExtensionProps>,
  ][];
  'filter.dateFilterControl': ComponentType<DateFilterControlProps>;
  'explore.chart.header': ComponentType<ExploreChartHeaderProps>;
  'explore.datasource.panel': ComponentType<ExploreDatasourcePanelProps>;
  // Modified by ZetaIQ: the folder of a dashboard or chart import.
  'import.folder': ComponentType<ImportFolderProps>;
  // Modified by ZetaIQ: the folder of a dashboard's first Save and of "Save as".
  'dashboard.save.folder': ComponentType<DashboardSaveFolderProps>;
  // Modified by ZetaIQ: a field in the save dialog body (a folder for the chart).
  'explore.save.folder': ComponentType<ExploreSaveFolderProps>;
  // Modified by ZetaIQ: true drops the datasource column for this chart. Called on
  // every Explore render, so it may use React hooks.
  'explore.datasource.hidden': (formData: QueryFormData) => boolean;
}>;
