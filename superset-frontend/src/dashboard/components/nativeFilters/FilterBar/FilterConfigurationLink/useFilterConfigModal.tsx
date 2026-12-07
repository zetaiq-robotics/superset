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

// Modified by ZetaIQ: saves filters, then display controls, then links, each awaited; a failure stops the rest
// and keeps the window open. The window can open on its Links group.
import { useCallback, useState } from 'react';
import { useDispatch } from 'react-redux';
import { setFilterConfiguration } from 'src/dashboard/actions/nativeFilters';
import { saveChartCustomization } from 'src/dashboard/actions/chartCustomizationActions';
import { saveZetaLinks } from 'src/dashboard/actions/dashboardInfo';
import { SaveChangesType } from 'src/dashboard/components/nativeFilters/FiltersConfigModal/types';
import FiltersConfigModal from 'src/dashboard/components/nativeFilters/FiltersConfigModal/FiltersConfigModal';

interface UseFilterConfigModalProps {
  createNewOnOpen?: boolean;
  dashboardId: number;
  initialFilterId?: string;
}

interface UseFilterConfigModalReturn {
  isFilterConfigModalOpen: boolean;
  openFilterConfigModal: (initialSection?: 'links') => void;
  closeFilterConfigModal: () => void;
  handleSave: (changes: SaveChangesType) => Promise<void>;
  FilterConfigModalComponent: JSX.Element | null;
}

export const useFilterConfigModal = ({
  createNewOnOpen = false,
  dashboardId,
  initialFilterId,
}: UseFilterConfigModalProps): UseFilterConfigModalReturn => {
  const dispatch = useDispatch();
  const [isFilterConfigModalOpen, setIsFilterConfigModalOpen] = useState(false);
  const [initialSection, setInitialSection] = useState<'links'>();

  const openFilterConfigModal = useCallback((section?: 'links') => {
    // callers may hand an event over; only the literal opens the links
    setInitialSection(section === 'links' ? 'links' : undefined);
    setIsFilterConfigModalOpen(true);
  }, []);

  const closeFilterConfigModal = useCallback(() => {
    setIsFilterConfigModalOpen(false);
  }, []);

  const handleSave = useCallback(
    async (changes: SaveChangesType) => {
      // Each write shows its own error and rethrows: the later writes do not run and the window stays open.
      if (changes.filterChanges) {
        await dispatch(setFilterConfiguration(changes.filterChanges));
      }
      if (changes.customizationChanges) {
        // Await so the delete commits before the modal closes, otherwise a
        // quick "Apply filters" can re-persist the still-present control.
        await dispatch(
          saveChartCustomization(
            changes.customizationChanges.modified,
            changes.customizationChanges.deleted,
            changes.customizationChanges.reordered,
            true,
          ),
        );
      }
      if (changes.linkChanges) {
        await dispatch(saveZetaLinks(changes.linkChanges.links));
      }
      closeFilterConfigModal();
    },
    [dispatch, closeFilterConfigModal],
  );

  const FilterConfigModalComponent = isFilterConfigModalOpen ? (
    <FiltersConfigModal
      isOpen={isFilterConfigModalOpen}
      onSave={handleSave}
      onCancel={closeFilterConfigModal}
      key={`filters-for-${dashboardId}`}
      createNewOnOpen={createNewOnOpen}
      initialFilterId={initialFilterId}
      initialSection={initialSection}
    />
  ) : null;

  return {
    isFilterConfigModalOpen,
    openFilterConfigModal,
    closeFilterConfigModal,
    handleSave,
    FilterConfigModalComponent,
  };
};
