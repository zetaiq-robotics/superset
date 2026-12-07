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
// Added by ZetaIQ: the stored dashboard links (json_metadata.zeta_links) the
// server's ZetaLinkSchema accepts. An import skips that schema, and every
// metadata save sends the links back, so one bad link would refuse them all.
import type { ZetaLinkDraft } from '@superset-ui/core';

const ID = /^ZETA_LINK-[A-Za-z0-9_-]{1,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const only = (o: Obj, keys: string[]) =>
  Object.keys(o).every(k => keys.includes(k));

const text = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.length >= 1 && v.length <= max;

const texts = (v: unknown, most: number, ok: (s: unknown) => boolean) =>
  Array.isArray(v) && v.length >= 1 && v.length <= most && v.every(ok);

function validGroup(g: unknown): boolean {
  if (!isObj(g)) return false;
  switch (g.kind) {
    case 'folder':
      return (
        only(g, ['kind', 'folder', 'subfolders']) &&
        text(g.folder, 512) &&
        (g.subfolders === undefined || typeof g.subfolders === 'boolean')
      );
    case 'tags':
      return only(g, ['kind', 'tags']) && texts(g.tags, 10, t => text(t, 250));
    case 'pick':
      return (
        only(g, ['kind', 'dashboards']) &&
        texts(g.dashboards, 50, u => typeof u === 'string' && UUID.test(u))
      );
    default:
      return false;
  }
}

export default function zetaLinks(raw: unknown): ZetaLinkDraft[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (l): l is ZetaLinkDraft =>
        isObj(l) &&
        only(l, ['id', 'title', 'group', 'dropdown', 'new_tab']) &&
        typeof l.id === 'string' &&
        ID.test(l.id) &&
        text(l.title, 60) &&
        validGroup(l.group) &&
        typeof l.dropdown === 'boolean' &&
        typeof l.new_tab === 'boolean',
    )
    .slice(0, 20);
}
