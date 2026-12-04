// SPDX-License-Identifier: AGPL-3.0-or-later
import { PosCategory, PosVariant } from './models';

/** The category and all its descendants (the same subtree `GET /pos/search?category_id=` filters by). */
export function categorySubtree(
  categories: readonly Pick<PosCategory, 'id' | 'parent_id'>[],
  rootId: string,
): Set<string> {
  const children = new Map<string, string[]>();
  for (const c of categories) {
    if (!c.parent_id) continue;
    children.set(c.parent_id, [...(children.get(c.parent_id) ?? []), c.id]);
  }
  const ids = new Set<string>();
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    if (ids.has(id)) continue;
    ids.add(id);
    stack.push(...(children.get(id) ?? []));
  }
  return ids;
}

const byName = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

/** The catalog shown when the search box is empty: optionally one category subtree, sorted by name. */
export function browseCatalog(
  items: readonly PosVariant[],
  categoryId: string | null,
  categories: readonly Pick<PosCategory, 'id' | 'parent_id'>[],
): PosVariant[] {
  const subtree = categoryId ? categorySubtree(categories, categoryId) : null;
  return items
    .filter((v) => !subtree || (v.category_id !== null && subtree.has(v.category_id)))
    .sort((a, b) => byName.compare(a.display_name, b.display_name) || a.sku.localeCompare(b.sku));
}
