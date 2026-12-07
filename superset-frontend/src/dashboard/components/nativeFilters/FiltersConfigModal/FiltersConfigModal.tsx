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
 * Modified by ZetaIQ: a Links group (dashboard links, json_metadata.zeta_links) in the filters window.
 */
import { memo, useEffect, useCallback, useMemo, useState, useRef } from 'react';
import { uniq, debounce } from 'lodash-es';
import { t } from '@apache-superset/core/translation';
import {
  ChartCustomizationType,
  NativeFilterType,
  ZetaLinkDraft,
} from '@superset-ui/core';
import { useSelector } from 'react-redux';
import type { RootState } from 'src/dashboard/types';
import { styled, css, useTheme } from '@apache-superset/core/theme';
import { Constants, Form, Icons, Flex } from '@superset-ui/core/components';
import { ErrorBoundary } from 'src/components';
import { testWithId } from 'src/utils/testUtils';
import useEffectEvent from 'src/hooks/useEffectEvent';
import {
  BaseModalWrapper,
  BaseModalBody,
  BaseForm,
  BaseExpandButtonWrapper,
} from 'src/dashboard/components/nativeFilters/ConfigModal/SharedStyles';
import {
  useChartCustomizationConfiguration,
  useChartCustomizationConfigMap,
  useFilterConfigMap,
  useFilterConfiguration,
} from '../state';
import {
  FilterPanels,
  FiltersConfigFormHandle,
} from './FiltersConfigForm/FiltersConfigForm';
import Footer from './Footer/Footer';
import { useOpenModal, useRemoveCurrentFilter } from './state';
import { NativeFiltersForm, SaveChangesType, FilterChangesType } from './types';
import {
  useItemStateManager,
  useFilterOperations,
  useCustomizationOperations,
  useModalSaveLogic,
  ALLOW_DEPENDENCIES,
} from './hooks';
import {
  getFilterIds,
  getChartCustomizationIds,
  isFilterId,
  isChartCustomizationId,
  transformDividerId,
  isDivider,
  isLinkId,
  generateLinkId,
} from './utils';
import { ConfigModalContent } from './ConfigModalContent';
import ConfigModalSidebar from './ConfigModalSidebar';

export { ALLOW_DEPENDENCIES };

const StyledModalBody = styled(BaseModalBody)`
  .filters-list {
    width: ${({ theme }) => theme.sizeUnit * 50}px;
    overflow: auto;
  }
`;

const StyledMainFlex = styled(Flex)`
  height: 100%;
`;

export const FILTERS_CONFIG_MODAL_TEST_ID = 'filters-config-modal';
export const getFiltersConfigModalTestId = testWithId(
  FILTERS_CONFIG_MODAL_TEST_ID,
);

export interface FiltersConfigModalProps {
  isOpen: boolean;
  initialFilterId?: string;
  createNewOnOpen?: boolean;
  onSave: (changes: SaveChangesType) => Promise<void>;
  onCancel: () => void;
  /** 'links': open on the first link (or the empty state). */
  initialSection?: 'links';
}

const NO_LINKS: ZetaLinkDraft[] = [];

// The stored links this window can list: objects with a link id and a string title; anything else is skipped.
function storedLinks(raw: unknown): ZetaLinkDraft[] {
  if (!Array.isArray(raw)) return NO_LINKS;
  return raw.filter(
    (l): l is ZetaLinkDraft =>
      !!l &&
      typeof l === 'object' &&
      typeof l.id === 'string' &&
      isLinkId(l.id) &&
      typeof l.title === 'string',
  );
}

function getInitialRenderedItems(
  itemId: string | undefined,
  predicate: (id: string) => boolean,
): string[] {
  return itemId && predicate(itemId) ? [itemId] : [];
}

function FiltersConfigModal({
  isOpen,
  initialFilterId,
  createNewOnOpen,
  onSave,
  onCancel,
  initialSection,
}: FiltersConfigModalProps) {
  const theme = useTheme();
  const [form] = Form.useForm<NativeFiltersForm>();
  const configFormRef = useRef<FiltersConfigFormHandle>(null);

  const filterConfig = useFilterConfiguration();
  const filterConfigMap = useFilterConfigMap();
  const chartCustomizationConfig = useChartCustomizationConfiguration();
  const chartCustomizationConfigMap = useChartCustomizationConfigMap();

  const initialFilterOrder = useMemo(
    () => Object.keys(filterConfigMap),
    [filterConfigMap],
  );
  const initialCustomizationOrder = useMemo(
    () => Object.keys(chartCustomizationConfigMap),
    [chartCustomizationConfigMap],
  );

  const dashboardId = useSelector<RootState, number>(
    ({ dashboardInfo }) => dashboardInfo.id,
  );
  const rawLinks = useSelector<RootState, unknown>(
    ({ dashboardInfo }) =>
      (dashboardInfo.metadata as Record<string, unknown> | undefined)
        ?.zeta_links,
  );
  const linkConfigMap = useMemo(
    () =>
      Object.fromEntries(storedLinks(rawLinks).map(l => [l.id, l])) as Record<
        string,
        ZetaLinkDraft
      >,
    [rawLinks],
  );
  const initialLinkOrder = useMemo(
    () => Object.keys(linkConfigMap),
    [linkConfigMap],
  );
  // links edited or added in this window, by id; the stored ones otherwise
  const [linkDrafts, setLinkDrafts] = useState<Record<string, ZetaLinkDraft>>(
    {},
  );
  const [invalidLinkIds, setInvalidLinkIds] = useState<string[]>([]);
  const getLink = useCallback(
    (id: string) => linkDrafts[id] ?? linkConfigMap[id],
    [linkDrafts, linkConfigMap],
  );

  const filterState = useItemStateManager(initialFilterOrder, filterConfigMap);
  const linkState = useItemStateManager(initialLinkOrder, linkConfigMap);
  const customizationState = useItemStateManager(
    initialCustomizationOrder,
    chartCustomizationConfigMap,
  );

  const [saveAlertVisible, setSaveAlertVisible] = useState<boolean>(false);
  const [expanded, setExpanded] = useState(false);
  const [activeCollapseKeys, setActiveCollapseKeys] = useState<string[]>([
    'filters',
    'chartCustomizations',
    'links',
  ]);

  const filterIds = useMemo(
    () => uniq([...getFilterIds(filterConfig), ...filterState.newIds]),
    [filterConfig, filterState.newIds],
  );

  const chartCustomizationIds = useMemo(
    () =>
      uniq([
        ...getChartCustomizationIds(chartCustomizationConfig),
        ...customizationState.newIds,
      ]),
    [chartCustomizationConfig, customizationState.newIds],
  );

  const initialCurrentFilterId =
    initialSection === 'links'
      ? (initialLinkOrder[0] ?? '')
      : (initialFilterId ?? filterIds[0] ?? chartCustomizationIds[0] ?? '');
  const [currentItemId, setCurrentItemId] = useState<string>(
    initialCurrentFilterId,
  );

  const getActiveFilterPanelKey = (filterId: string) => [
    `${filterId}-${FilterPanels.configuration.key}`,
    `${filterId}-${FilterPanels.settings.key}`,
  ];

  const [activeFilterPanelKey, setActiveFilterPanelKey] = useState<
    string | string[]
  >(() => {
    if (initialCurrentFilterId) {
      if (isFilterId(initialCurrentFilterId)) {
        return getActiveFilterPanelKey(initialCurrentFilterId);
      }
      if (isChartCustomizationId(initialCurrentFilterId)) {
        return [
          `${initialCurrentFilterId}-${FilterPanels.configuration.key}`,
          `${initialCurrentFilterId}-${FilterPanels.settings.key}`,
        ];
      }
    }
    return [];
  });

  const unsavedFiltersIds = useMemo(
    () => filterState.newIds.filter(id => !filterState.removedItems[id]),
    [filterState.newIds, filterState.removedItems],
  );

  const isItemActive = useCallback(
    (id: string) => currentItemId === id,
    [currentItemId],
  );

  const setActiveItem = useCallback((id: string) => {
    setCurrentItemId(id);
    if (isFilterId(id)) {
      setActiveFilterPanelKey(getActiveFilterPanelKey(id));
    } else if (isChartCustomizationId(id)) {
      setActiveFilterPanelKey([
        `${id}-${FilterPanels.configuration.key}`,
        `${id}-${FilterPanels.settings.key}`,
      ]);
    }
  }, []);

  const handleModifyItem = useCallback(
    (id: string) => {
      const isFilter = isFilterId(id);
      let state = isFilter ? filterState : customizationState;
      if (isLinkId(id)) state = linkState;

      if (!state.changes.modified.includes(id)) {
        state.setChanges(prev => ({
          ...prev,
          modified: [...prev.modified, id],
        }));
      }
    },
    [filterState, customizationState, linkState],
  );

  const resetForm = useCallback(
    (isSaving = false) => {
      filterState.resetState();
      customizationState.resetState();
      linkState.resetState();
      setLinkDrafts({});
      setInvalidLinkIds([]);
      setSaveAlertVisible(false);

      const resetItemId = filterIds[0] ?? chartCustomizationIds[0] ?? '';
      setCurrentItemId(resetItemId);
      filterState.setRenderedIds(
        getInitialRenderedItems(resetItemId, isFilterId),
      );
      customizationState.setRenderedIds(
        getInitialRenderedItems(resetItemId, isChartCustomizationId),
      );

      if (filterIds.length > 0) {
        setActiveFilterPanelKey(getActiveFilterPanelKey(filterIds[0]));
      }
      if (!isSaving) {
        filterState.setOrderedIds(initialFilterOrder);
        customizationState.setOrderedIds(initialCustomizationOrder);
        linkState.setOrderedIds(initialLinkOrder);
      }

      form.resetFields(['filters']);
      form.setFieldsValue({ changed: false });
    },
    [
      form,
      filterIds,
      chartCustomizationIds,
      initialFilterOrder,
      initialCustomizationOrder,
      filterState,
      customizationState,
      linkState,
      initialLinkOrder,
    ],
  );

  const filterOperations = useFilterOperations({
    form,
    filterState,
    filterIds,
    filterConfigMap,
    handleModifyItem,
    setActiveItem,
    setSaveAlertVisible,
  });

  const modalSaveLogic = useModalSaveLogic({
    form,
    configFormRef,
    filterState,
    customizationState,
    filterIds,
    chartCustomizationIds,
    filterConfigMap,
    chartCustomizationConfigMap,
    initialFilterOrder,
    initialCustomizationOrder,
    unsavedFiltersIds,
    currentItemId,
    setActiveItem,
    onSave,
    canBeUsedAsDependency: filterOperations.canBeUsedAsDependency,
    resetForm,
    linkState,
    initialLinkOrder,
    getLink,
    invalidLinkIds,
  });

  const customizationOperations = useCustomizationOperations({
    customizationState,
    handleModifyItem,
    setActiveItem,
    setSaveAlertVisible,
  });
  // remove, undo and reorder work the same for links
  const linkOperations = useCustomizationOperations({
    customizationState: linkState,
    handleModifyItem,
    setActiveItem,
    setSaveAlertVisible,
  });

  const addLink = useCallback(() => {
    const id = generateLinkId();
    setLinkDrafts(prev => ({
      ...prev,
      [id]: {
        id,
        title: '',
        group: { kind: 'pick', dashboards: [] },
        dropdown: true,
        new_tab: false,
      },
    }));
    linkState.setNewIds([...linkState.newIds, id]);
    linkState.setOrderedIds([...linkState.orderedIds, id]);
    handleModifyItem(id);
    setActiveItem(id);
    setSaveAlertVisible(false);
  }, [linkState, handleModifyItem, setActiveItem]);

  const handleLinkChange = useCallback(
    (next: ZetaLinkDraft, valid: boolean) => {
      setLinkDrafts(prev => ({ ...prev, [next.id]: next }));
      setInvalidLinkIds(prev =>
        valid ? prev.filter(id => id !== next.id) : uniq([...prev, next.id]),
      );
      handleModifyItem(next.id);
      setSaveAlertVisible(false);
    },
    [handleModifyItem],
  );

  const getAvailableFilters = useCallback(
    (filterId: string) =>
      filterOperations.getAvailableFilters(
        filterId,
        modalSaveLogic.getItemTitle,
      ),
    [filterOperations, modalSaveLogic.getItemTitle],
  );

  const restoreItem = useCallback(
    (id: string) => {
      const isFilter = isFilterId(id);
      if (isLinkId(id)) {
        linkOperations.restoreCustomization(id);
      } else if (isFilter) {
        filterOperations.restoreFilter(id);
      } else {
        customizationOperations.restoreCustomization(id);
      }
    },
    [filterOperations, customizationOperations, linkOperations],
  );

  const handleRemoveItem = useCallback(
    (id: string) => {
      const isFilter = isFilterId(id);
      if (isLinkId(id)) {
        linkOperations.handleRemoveCustomization(id);
      } else if (isFilter) {
        filterOperations.handleRemoveFilter(id);
      } else {
        customizationOperations.handleRemoveCustomization(id);
      }
    },
    [filterOperations, customizationOperations, linkOperations],
  );

  const handleRearrangeItems = useCallback(
    (dragIndex: number, targetIndex: number, id: string) => {
      const isFilter = isFilterId(id);
      if (isLinkId(id)) {
        linkOperations.handleRearrangeCustomizations(
          dragIndex,
          targetIndex,
          id,
        );
      } else if (isFilter) {
        filterOperations.handleRearrangeFilters(dragIndex, targetIndex, id);
      } else {
        customizationOperations.handleRearrangeCustomizations(
          dragIndex,
          targetIndex,
          id,
        );
      }
    },
    [filterOperations, customizationOperations, linkOperations],
  );

  const handleCrossListMove = useCallback(
    (
      sourceId: string,
      targetIndex: number,
      sourceType: 'filter' | 'customization',
      targetType: 'filter' | 'customization',
    ) => {
      if (!sourceId || sourceType === targetType) {
        return;
      }

      const sourceState =
        sourceType === 'filter' ? filterState : customizationState;
      const targetState =
        targetType === 'filter' ? filterState : customizationState;

      const newId = transformDividerId(sourceId, targetType);

      const sourceIndex = sourceState.orderedIds.indexOf(sourceId);
      if (sourceIndex === -1) return;

      const newSourceIds = [...sourceState.orderedIds];
      newSourceIds.splice(sourceIndex, 1);
      sourceState.setOrderedIds(newSourceIds);

      const newTargetIds = [...targetState.orderedIds];
      newTargetIds.splice(targetIndex, 0, newId);
      targetState.setOrderedIds(newTargetIds);

      const formValues = form.getFieldValue('filters') || {};
      let oldData = formValues[sourceId];

      if (!oldData) {
        const sourceConfigMap =
          sourceType === 'filter'
            ? filterConfigMap
            : chartCustomizationConfigMap;
        const configData = sourceConfigMap[sourceId];
        if (configData && 'title' in configData) {
          oldData = {
            title: configData.title,
            description: configData.description,
          };
        }
      }

      const newFormValues = { ...formValues };
      const newType =
        targetType === 'customization'
          ? ChartCustomizationType.Divider
          : NativeFilterType.Divider;
      newFormValues[newId] = { ...oldData, type: newType };
      delete newFormValues[sourceId];
      form.setFieldsValue({ filters: newFormValues });

      const isNewItem = sourceState.newIds.includes(sourceId);

      if (isNewItem) {
        sourceState.setNewIds(
          sourceState.newIds.filter((id: string) => id !== sourceId),
        );
      } else {
        sourceState.setChanges((prev: FilterChangesType) => ({
          ...prev,
          deleted: [...prev.deleted, sourceId],
        }));
      }

      sourceState.setChanges((prev: FilterChangesType) => ({
        ...prev,
        modified: prev.modified.filter((id: string) => id !== sourceId),
        reordered: newSourceIds,
      }));

      targetState.setNewIds([...targetState.newIds, newId]);
      targetState.setChanges((prev: FilterChangesType) => ({
        ...prev,
        modified: [...prev.modified, newId],
        reordered: newTargetIds,
      }));

      setActiveItem(newId);
      setSaveAlertVisible(false);
    },
    [
      filterState,
      customizationState,
      form,
      filterConfigMap,
      chartCustomizationConfigMap,
      setActiveItem,
      setSaveAlertVisible,
    ],
  );

  const handleCancel = useCallback(() => {
    if (modalSaveLogic.hasUnsavedChanges) {
      setSaveAlertVisible(true);
    } else {
      resetForm();
      onCancel();
    }
  }, [modalSaveLogic.hasUnsavedChanges, resetForm, onCancel]);

  const handleConfirmCancel = useCallback(() => {
    resetForm();
    onCancel();
  }, [resetForm, onCancel]);

  const toggleExpand = useEffectEvent(() => {
    setExpanded(!expanded);
  });

  const ToggleIcon = expanded
    ? Icons.FullscreenExitOutlined
    : Icons.FullscreenOutlined;

  const [formValuesVersion, setFormValuesVersion] = useState(0);

  const itemTitles = useMemo(() => {
    const titles: Record<string, string> = {};
    [...filterIds, ...chartCustomizationIds].forEach(id => {
      titles[id] = modalSaveLogic.getItemTitle(id);
    });
    return titles;
  }, [filterIds, chartCustomizationIds, modalSaveLogic, formValuesVersion]);

  const debouncedHandleErroredItems = useMemo(
    () =>
      debounce(() => {
        setSaveAlertVisible(false);
        modalSaveLogic.handleErroredItems();
        setFormValuesVersion(prev => prev + 1);
      }, Constants.SLOW_DEBOUNCE),
    [modalSaveLogic, setSaveAlertVisible],
  );

  const handleValuesChange = useCallback(
    (changedValues: Partial<NativeFiltersForm>) => {
      debouncedHandleErroredItems();
      // DividerConfigForm doesn't call handleModifyItem on change the way
      // FiltersConfigForm does, so detect divider field changes here and mark
      // the divider as modified so canSave becomes true and the save payload
      // includes the updated divider values.
      Object.keys(changedValues?.filters ?? {}).forEach(id => {
        if (isDivider(id)) {
          handleModifyItem(id);
        }
      });
    },
    [debouncedHandleErroredItems, handleModifyItem],
  );

  const handleActiveFilterPanelChange = useCallback(
    (key: string | string[]) => setActiveFilterPanelKey(key),
    [],
  );

  useOpenModal(isOpen, filterOperations.addFilter, createNewOnOpen);

  useRemoveCurrentFilter(
    {
      ...filterState.removedItems,
      ...customizationState.removedItems,
      ...linkState.removedItems,
    },
    currentItemId,
    [
      ...filterState.orderedIds,
      ...customizationState.orderedIds,
      ...linkState.orderedIds,
    ],
    setActiveItem,
  );

  useEffect(() => {
    if (isFilterId(currentItemId)) {
      filterState.addToRendered(currentItemId);
    }
  }, [currentItemId, filterState]);

  useEffect(() => {
    if (isChartCustomizationId(currentItemId)) {
      customizationState.addToRendered(currentItemId);
    }
  }, [currentItemId, customizationState]);

  const handleSetErroredFilters = useCallback(
    (updater: (filters: string[]) => string[]) => {
      filterState.setErroredIds(updater(filterState.erroredIds));
    },
    [filterState],
  );

  const handleSetErroredCustomizations = useCallback(
    (updater: (filters: string[]) => string[]) => {
      customizationState.setErroredIds(updater(customizationState.erroredIds));
    },
    [customizationState],
  );

  return (
    <BaseModalWrapper
      open={isOpen}
      maskClosable={false}
      title={t('Add or edit display controls')}
      expanded={expanded}
      destroyOnHidden
      onCancel={handleCancel}
      onOk={modalSaveLogic.handleSave}
      centered
      data-test="filter-modal"
      footer={
        <div
          css={css`
            display: flex;
            justify-content: flex-end;
            align-items: flex-end;
          `}
        >
          <Footer
            onDismiss={() => setSaveAlertVisible(false)}
            onCancel={handleCancel}
            handleSave={modalSaveLogic.handleSave}
            canSave={modalSaveLogic.canSave}
            saveAlertVisible={saveAlertVisible}
            onConfirmCancel={handleConfirmCancel}
          />
          <BaseExpandButtonWrapper>
            <ToggleIcon
              iconSize="l"
              iconColor={theme.colorIcon}
              onClick={toggleExpand}
            />
          </BaseExpandButtonWrapper>
        </div>
      }
    >
      <ErrorBoundary>
        <StyledModalBody expanded={expanded}>
          <BaseForm
            form={form}
            onValuesChange={handleValuesChange}
            layout="vertical"
            preserve
          >
            <StyledMainFlex>
              <ConfigModalSidebar
                filterIds={filterIds}
                chartCustomizationIds={chartCustomizationIds}
                currentItemId={currentItemId}
                filterOrderedIds={filterState.orderedIds}
                filterRemovedItems={filterState.removedItems}
                filterErroredItems={filterState.erroredIds}
                customizationOrderedIds={customizationState.orderedIds}
                customizationRemovedItems={customizationState.removedItems}
                customizationErroredItems={customizationState.erroredIds}
                activeCollapseKeys={activeCollapseKeys}
                getItemTitle={modalSaveLogic.getItemTitle}
                itemTitles={itemTitles}
                onAddFilter={filterOperations.addFilter}
                onAddCustomization={
                  customizationOperations.addChartCustomization
                }
                onChange={setActiveItem}
                onRearrange={handleRearrangeItems}
                onRemove={handleRemoveItem}
                restoreItem={restoreItem}
                onCollapseChange={setActiveCollapseKeys}
                onCrossListDrop={handleCrossListMove}
                linkOrderedIds={linkState.orderedIds}
                linkRemovedItems={linkState.removedItems}
                linkErroredItems={linkState.erroredIds}
                onAddLink={addLink}
              />

              <ConfigModalContent
                currentItemId={currentItemId}
                filterIds={filterIds}
                chartCustomizationIds={chartCustomizationIds}
                filterState={{
                  orderedIds: filterState.orderedIds,
                  renderedIds: filterState.renderedIds,
                  removedItems: filterState.removedItems,
                }}
                customizationState={{
                  orderedIds: customizationState.orderedIds,
                  renderedIds: customizationState.renderedIds,
                  removedItems: customizationState.removedItems,
                }}
                filterConfigMap={filterConfigMap}
                chartCustomizationConfigMap={chartCustomizationConfigMap}
                isItemActive={isItemActive}
                expanded={expanded}
                form={form}
                configFormRef={configFormRef}
                restoreItem={restoreItem}
                getAvailableFilters={getAvailableFilters}
                activeFilterPanelKey={activeFilterPanelKey}
                handleActiveFilterPanelChange={handleActiveFilterPanelChange}
                handleSetErroredFilters={handleSetErroredFilters}
                handleSetErroredCustomizations={handleSetErroredCustomizations}
                validateDependencies={filterOperations.validateDependencies}
                getDependencySuggestion={
                  filterOperations.getDependencySuggestion
                }
                handleModifyItem={handleModifyItem}
                link={isLinkId(currentItemId) ? getLink(currentItemId) : null}
                linkCount={linkState.orderedIds.length}
                dashboardId={dashboardId}
                onLinkChange={handleLinkChange}
              />
            </StyledMainFlex>
          </BaseForm>
        </StyledModalBody>
      </ErrorBoundary>
    </BaseModalWrapper>
  );
}

export default memo(FiltersConfigModal);
