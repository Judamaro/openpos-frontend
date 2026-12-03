// SPDX-License-Identifier: AGPL-3.0-or-later
import { signal } from '@angular/core';

/** The part of a PrimeNG table sort/lazy-load event this helper reads. */
export interface TableSortEvent {
  sortField?: string | string[] | null;
  sortOrder?: number | null;
}

/**
 * `?sort=` value of the paginated lists (spec 0.1): `field` ascending, `-field` descending. Returns null (server default)
 * when the table sends no field or one the endpoint does not accept.
 */
export function toSortParam(e: TableSortEvent, allowed: readonly string[]): string | null {
  const field = typeof e.sortField === 'string' ? e.sortField : null;
  if (!field || !allowed.includes(field)) return null;
  return e.sortOrder === -1 ? `-${field}` : field;
}

/**
 * Server-side sort of a cursor list. Bind the table with `[lazy]="true" [lazyLoadOnInit]="false"
 * (onLazyLoad)="sort.apply($event)"`; `onChange` runs only when the sort really changes and must reload from the
 * first page (a cursor is only valid for the sort it was issued with).
 */
export class ListSort {
  readonly param = signal<string | null>(null);

  constructor(
    private readonly allowed: readonly string[],
    private readonly onChange: () => void,
  ) {}

  apply(e: TableSortEvent): void {
    const next = toSortParam(e, this.allowed);
    if (next === this.param()) return;
    this.param.set(next);
    this.onChange();
  }
}
