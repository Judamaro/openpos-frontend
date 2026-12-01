// SPDX-License-Identifier: AGPL-3.0-or-later
import { PermissionInfo } from './models';

export interface PermissionGroup {
  module: string;
  permissions: PermissionInfo[];
}

export type GroupState = 'all' | 'some' | 'none';

/** Groups the catalog by module, keeping the catalog order (modules in order of first appearance). */
export function groupPermissions(perms: readonly PermissionInfo[]): PermissionGroup[] {
  const groups = new Map<string, PermissionGroup>();
  for (const p of perms) {
    let g = groups.get(p.module);
    if (!g) groups.set(p.module, (g = { module: p.module, permissions: [] }));
    g.permissions.push(p);
  }
  return [...groups.values()];
}

/** Toggles one permission, returning a new set. */
export function togglePermission(selected: ReadonlySet<string>, code: string): Set<string> {
  const next = new Set(selected);
  if (!next.delete(code)) next.add(code);
  return next;
}

export function groupState(selected: ReadonlySet<string>, group: PermissionGroup): GroupState {
  const n = group.permissions.filter((p) => selected.has(p.code)).length;
  return n === 0 ? 'none' : n === group.permissions.length ? 'all' : 'some';
}

/** "Select all" of a module: everything on unless the module is already fully selected (then everything off). */
export function toggleGroup(selected: ReadonlySet<string>, group: PermissionGroup): Set<string> {
  const next = new Set(selected);
  const on = groupState(selected, group) !== 'all';
  for (const p of group.permissions) {
    if (on) next.add(p.code);
    else next.delete(p.code);
  }
  return next;
}

/** Selected codes in catalog order (stable payloads). */
export function selectedCodes(
  selected: ReadonlySet<string>,
  perms: readonly PermissionInfo[],
): string[] {
  return perms.filter((p) => selected.has(p.code)).map((p) => p.code);
}
