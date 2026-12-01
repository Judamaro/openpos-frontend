// SPDX-License-Identifier: AGPL-3.0-or-later

/** Deepest allowed nesting (root = depth 1). Mirrors `CategoryTree.MaxDepth` in the backend. */
export const MAX_CATEGORY_DEPTH = 4;

/** Category as returned by `GET /categories` (flat list). Shared with the POS category filter. */
export interface Category {
  id: string;
  parent_id: string | null;
  name: string;
  code_prefix: string;
  tax_profile_id: string | null;
  sort_order: number;
  color: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  depth: number;
  version: number;
}

export interface CategoryNode<T extends CategoryLike = Category> {
  data: T;
  /** 1-based depth computed from the tree (not trusted from the server). */
  depth: number;
  /** `Bebidas > Gaseosas`. */
  path: string;
  children: CategoryNode<T>[];
}

export interface CategoryLike {
  id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
}

const byOrder = (a: CategoryLike, b: CategoryLike): number =>
  a.sort_order - b.sort_order || a.name.localeCompare(b.name);

/** Builds the forest from the flat list; children sorted by `sort_order` then name. Orphans (missing parent) become roots. */
export function buildCategoryTree<T extends CategoryLike>(flat: readonly T[]): CategoryNode<T>[] {
  const ids = new Set(flat.map((c) => c.id));
  const childrenOf = new Map<string | null, T[]>();
  for (const c of flat) {
    const key = c.parent_id && ids.has(c.parent_id) && c.parent_id !== c.id ? c.parent_id : null;
    const list = childrenOf.get(key);
    if (list) list.push(c);
    else childrenOf.set(key, [c]);
  }
  const visited = new Set<string>();
  const build = (parent: string | null, depth: number, prefix: string): CategoryNode<T>[] =>
    (childrenOf.get(parent) ?? [])
      .sort(byOrder)
      .filter((c) => !visited.has(c.id))
      .map((c) => {
        visited.add(c.id);
        const path = prefix ? `${prefix} > ${c.name}` : c.name;
        return { data: c, depth, path, children: build(c.id, depth + 1, path) };
      });
  return build(null, 1, '');
}

/** Depth-first flattening of a forest. */
export function flattenCategoryTree<T extends CategoryLike>(
  nodes: readonly CategoryNode<T>[],
): CategoryNode<T>[] {
  return nodes.flatMap((n) => [n, ...flattenCategoryTree(n.children)]);
}

/** Ids of `id` and all its descendants (a category cannot be moved under itself). */
export function subtreeIds<T extends CategoryLike>(flat: readonly T[], id: string): Set<string> {
  const result = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of flat)
      if (c.parent_id && result.has(c.parent_id) && !result.has(c.id)) {
        result.add(c.id);
        grew = true;
      }
  }
  return result;
}

/** Number of levels of the subtree rooted at `node` (a leaf = 1). */
export function subtreeHeight<T extends CategoryLike>(node: CategoryNode<T>): number {
  return 1 + Math.max(0, ...node.children.map(subtreeHeight));
}

/** A child can be added under a node only if it stays within the maximum depth. */
export const canAddChild = (node: CategoryNode<CategoryLike>): boolean =>
  node.depth < MAX_CATEGORY_DEPTH;

/** Whether `node` (with its subtree) could be moved under `newParent` (null = root) without exceeding the depth. */
export function canMoveUnder<T extends CategoryLike>(
  node: CategoryNode<T>,
  newParent: CategoryNode<T> | null,
): boolean {
  return (newParent?.depth ?? 0) + subtreeHeight(node) <= MAX_CATEGORY_DEPTH;
}
