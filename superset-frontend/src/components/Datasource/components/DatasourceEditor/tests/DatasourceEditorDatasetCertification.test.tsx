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
import fetchMock from 'fetch-mock';
import { Constants } from '@superset-ui/core/components';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  waitFor,
} from 'spec/helpers/testing-library';
import {
  cleanupAsyncOperations,
  createProps,
  DATASOURCE_ENDPOINT,
  dismissDatasourceWarning,
  fastRender,
  setupDatasourceEditorMocks,
} from './DatasourceEditor.test.utils';

beforeEach(() => {
  fetchMock.get(DATASOURCE_ENDPOINT, [], { name: DATASOURCE_ENDPOINT });
  setupDatasourceEditorMocks();
});

afterEach(async () => {
  jest.useRealTimers();
  await cleanupAsyncOperations();
  fetchMock.clearHistory().removeRoutes();
});

// ZetaIQ: certification is not used, so the Settings tab offers none. A dataset
// certified before keeps it: no edit here sets dataset_certification_changed,
// so DatasourceModal leaves extra.certification as it is.
test('the Settings tab offers no certification', async () => {
  const testProps = createProps();
  fastRender(testProps);
  await dismissDatasourceWarning();

  await userEvent.click(await screen.findByRole('tab', { name: 'Settings' }));

  expect(await screen.findByText('Default URL')).toBeInTheDocument();
  expect(screen.queryByText('Certification')).not.toBeInTheDocument();
  expect(screen.queryByPlaceholderText('Certified by')).not.toBeInTheDocument();
  expect(
    screen.queryByPlaceholderText('Certification details'),
  ).not.toBeInTheDocument();
});

test('a Settings edit leaves an existing certification as it is', async () => {
  const testProps = createProps();
  const extra =
    '{"certification":{"certified_by":"Data Team","details":"Reviewed"}}';
  testProps.datasource.extra = extra;
  fastRender(testProps);
  await dismissDatasourceWarning();

  await userEvent.click(await screen.findByRole('tab', { name: 'Settings' }));

  const defaultUrl = (await screen.findByText('Default URL'))
    .closest('.ant-form-item')
    ?.querySelector('input');
  expect(defaultUrl).not.toBeNull();

  jest.useFakeTimers();
  fireEvent.change(defaultUrl as HTMLInputElement, {
    target: { value: '/dashboard/7/' },
  });
  act(() => {
    jest.advanceTimersByTime(Constants.FAST_DEBOUNCE);
  });
  jest.useRealTimers();

  await waitFor(() => {
    const { calls } = testProps.onChange.mock;
    const last = calls[calls.length - 1]?.[0];
    expect(last).toEqual(
      expect.objectContaining({ default_endpoint: '/dashboard/7/', extra }),
    );
    expect(last?.dataset_certification_changed).toBeFalsy();
  });
});
