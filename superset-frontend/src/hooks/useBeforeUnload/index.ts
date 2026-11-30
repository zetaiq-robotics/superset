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
 * Modified by ZetaIQ: allowUnloadNow lets a chosen page load through.
 */
import { useEffect } from 'react';

let unloadAllowed = false;
let allowTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * ZetaIQ: let the page load that starts now through without the prompt, for a load the
 * person already chose (a new dashboard's first Save, Save as a copy, dropping edits).
 * Every listener holds its flag until the next render, so it is told directly. The pass
 * lapses after a moment, so a load that never happens leaves the prompt armed again.
 */
export function allowUnloadNow(): void {
  unloadAllowed = true;
  clearTimeout(allowTimer);
  // ponytail: fixed 2 s window covers the beforeunload task of the load just started
  allowTimer = setTimeout(() => {
    unloadAllowed = false;
  }, 2000);
}

/**
 * Custom hook to handle browser navigation/reload with unsaved changes
 * @param shouldWarn - Boolean indicating if there are unsaved changes
 * @param message - Optional custom message (most browsers ignore this and show their own)
 */
export const useBeforeUnload = (
  shouldWarn: boolean,
  message?: string,
): void => {
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!shouldWarn || unloadAllowed) return;

      event.preventDefault();
      // Most browsers require returnValue to be set, even though they ignore custom messages
      // eslint-disable-next-line no-param-reassign
      event.returnValue = message || '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [shouldWarn, message]);
};
