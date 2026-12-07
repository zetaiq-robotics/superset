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
 * Added by ZetaIQ: the Links group of the filters window (dashboard links in json_metadata.zeta_links).
 */
import { act } from 'react';
import { getExtensionsRegistry, ZetaLinkDraft } from '@superset-ui/core';
import fetchMock from 'fetch-mock';
import {
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
  within,
} from 'spec/helpers/testing-library';
import { dashboardLayout } from 'spec/fixtures/mockDashboardLayout';
import FiltersConfigModal, {
  FiltersConfigModalProps,
} from './FiltersConfigModal';
import { isLinkId } from './utils';

const LINK_A = {
  id: 'ZETA_LINK-a',
  title: 'Robot views',
  group: { kind: 'tags', tags: ['robots'] },
  dropdown: true,
  new_tab: false,
};
const LINK_B = {
  id: 'ZETA_LINK-b',
  title: 'Fleet',
  group: { kind: 'pick', dashboards: ['u1'] },
  dropdown: false,
  new_tab: true,
};

type FormProps = {
  link: ZetaLinkDraft;
  dashboardId: number;
  onChange: (next: ZetaLinkDraft, valid: boolean) => void;
};
let lastForm: FormProps | null = null;
const LinkFormStub = (p: FormProps) => {
  lastForm = p;
  return (
    <div data-test="zeta-link-form">
      {`${p.link.id} ${(p.link.group as { kind: string }).kind} ${p.dashboardId}`}
    </div>
  );
};

const state = (links: unknown[] = [LINK_A, LINK_B]) => ({
  dashboardInfo: { id: 5, metadata: { zeta_links: links } },
  dashboardLayout,
});

const baseProps: FiltersConfigModalProps = {
  isOpen: true,
  createNewOnOpen: false,
  onSave: jest.fn(),
  onCancel: jest.fn(),
};

const renderModal = (
  props: Partial<FiltersConfigModalProps> = {},
  links?: unknown[],
) =>
  render(<FiltersConfigModal {...baseProps} {...props} />, {
    initialState: state(links),
    useDnd: true,
    useRedux: true,
  });

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

beforeEach(() => {
  lastForm = null;
  getExtensionsRegistry().set('dashboard.links.form', LinkFormStub);
});

afterEach(() => {
  getExtensionsRegistry().set('dashboard.links.form', undefined);
  fetchMock.removeRoutes();
  jest.restoreAllMocks();
});

test('isLinkId knows link ids', () => {
  expect(isLinkId('ZETA_LINK-a')).toBe(true);
  expect(isLinkId('NATIVE_FILTER-a')).toBe(false);
});

test('shows a Links group with the stored links, in order', () => {
  renderModal();
  expect(screen.getByText('Links (2)')).toBeInTheDocument();
  const rows = within(screen.getByTestId('link-title-container')).getAllByRole(
    'tab',
  );
  expect(rows.map(r => r.textContent)).toEqual(['Robot views', 'Fleet']);
});

test('opens on the first link when asked for the links section', () => {
  renderModal({ initialSection: 'links' });
  expect(screen.getByTestId('zeta-link-form')).toHaveTextContent(
    'ZETA_LINK-a tags 5',
  );
});

test('adds a link from New: it starts as Pick and shows as "New link"', async () => {
  renderModal({}, []);
  userEvent.hover(screen.getByTestId('new-item-dropdown-button'));
  await userEvent.click(await screen.findByText('Add link'));
  expect(screen.getByText('Links (1)')).toBeInTheDocument();
  expect(
    within(screen.getByTestId('link-title-container')).getByRole('tab'),
  ).toHaveTextContent('New link');
  expect(lastForm?.link.id).toMatch(/^ZETA_LINK-/);
  expect(lastForm?.link).toMatchObject({
    title: '',
    group: { kind: 'pick', dashboards: [] },
    dropdown: true,
    new_tab: false,
  });
});

test('an edit from the form is saved with the links in order', async () => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  renderModal({ onSave, initialSection: 'links' });
  act(() => lastForm!.onChange({ ...lastForm!.link, title: 'Robots' }, true));
  await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledWith({
      linkChanges: { links: [{ ...LINK_A, title: 'Robots' }, LINK_B] },
    }),
  );
});

test('an invalid link blocks Save', async () => {
  renderModal({ initialSection: 'links' });
  act(() => lastForm!.onChange({ ...lastForm!.link, title: '' }, false));
  expect(screen.getByRole('button', { name: /^save$/i })).toBeDisabled();
});

test('a removed link is left out of the save', async () => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  renderModal({ onSave });
  const container = screen.getByTestId('link-title-container');
  await userEvent.click(
    within(container).getAllByRole('button', { name: /remove link/i })[0],
  );
  await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledWith({ linkChanges: { links: [LINK_B] } }),
  );
});

const H = 40;
async function moveFirstLinkDown() {
  const container = screen.getByTestId('link-title-container');
  const sortables = container.querySelectorAll(
    '[aria-roledescription="sortable"]',
  );
  sortables.forEach((el, i) => {
    jest.spyOn(el.parentElement!, 'getBoundingClientRect').mockImplementation(
      () =>
        ({
          bottom: (i + 1) * H,
          height: H,
          left: 0,
          right: 200,
          top: i * H,
          width: 200,
          x: 0,
          y: i * H,
          toJSON: () => ({}),
        }) as DOMRect,
    );
  });
  const first = sortables[0] as HTMLElement;
  first.focus();
  fireEvent.keyDown(first, { code: 'Space' });
  await sleep(1);
  fireEvent.keyDown(document.activeElement ?? first, { code: 'ArrowDown' });
  await sleep(1);
  fireEvent.keyDown(document.activeElement ?? first, { code: 'Space' });
}

function withSizes<T>(run: () => Promise<T>) {
  const h = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'offsetHeight',
  );
  const w = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    'offsetWidth',
  );
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get: () => H,
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => 200,
  });
  return run().finally(() => {
    if (h) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', h);
    if (w) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', w);
  });
}

test('reorders links with the keyboard (Space, ArrowDown, Space) and saves the order', () =>
  withSizes(async () => {
    const onSave = jest.fn().mockResolvedValue(undefined);
    renderModal({ onSave });
    await moveFirstLinkDown();
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        linkChanges: { links: [LINK_B, LINK_A] },
      }),
    );
  }));

test('asks before discarding a reordered link', () =>
  withSizes(async () => {
    const onCancel = jest.fn();
    renderModal({ onCancel });
    await moveFirstLinkDown();
    await userEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(await screen.findByText('Keep editing')).toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();
  }));

test('asks before discarding a removed link', async () => {
  const onCancel = jest.fn();
  renderModal({ onCancel });
  await userEvent.click(
    within(screen.getByTestId('link-title-container')).getAllByRole('button', {
      name: /remove link/i,
    })[0],
  );
  await userEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
  expect(await screen.findByText('Keep editing')).toBeInTheDocument();
  expect(onCancel).not.toHaveBeenCalled();
});

test('a failed save keeps the window and its edits', async () => {
  const onSave = jest.fn().mockRejectedValue(new Error('412'));
  renderModal({ onSave, initialSection: 'links' });
  act(() => lastForm!.onChange({ ...lastForm!.link, title: 'Robots' }, true));
  await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  expect(screen.getByText('Links (2)')).toBeInTheDocument();
  expect(
    within(screen.getByTestId('link-title-container')).getAllByRole('tab')[0],
  ).toHaveTextContent('Robots');
});

test('links with a malformed stored value are not listed', () => {
  renderModal({}, [LINK_A, { title: 'no id' }, 'x']);
  expect(screen.getByText('Links (1)')).toBeInTheDocument();
});
