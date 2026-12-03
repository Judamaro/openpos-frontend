// SPDX-License-Identifier: AGPL-3.0-or-later
import { computed, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { CursorPage, isInvalidCursor } from '@core/api/pagination';

/**
 * Signal-based accumulator for cursor-paginated endpoints ("load more" tables).
 * `fetch(cursor)` returns one page; `reset()` reloads from the start, `loadMore()` appends the next page.
 * A next page refused with `invalid_cursor` (the server no longer accepts the cursor, e.g. after a sort change or an
 * upgrade) reloads the list from the first page once instead of showing an error.
 *
 * @example
 * readonly list = new CursorList<User>((cursor) => api.list({ q: this.q(), cursor }));
 * this.list.reset();
 */
export class CursorList<T> {
  readonly items = signal<T[]>([]);
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly nextCursor = signal<string | null>(null);
  readonly hasMore = computed(() => this.nextCursor() !== null);
  readonly empty = computed(() => !this.loading() && !this.error() && this.items().length === 0);
  private generation = 0;
  private recovered = false;

  constructor(private readonly fetch: (cursor: string | null) => Observable<CursorPage<T>>) {}

  reset(): void {
    this.generation++;
    this.items.set([]);
    this.nextCursor.set(null);
    this.load(null);
  }

  loadMore(): void {
    const cursor = this.nextCursor();
    if (cursor && !this.loading()) this.load(cursor);
  }

  /** Replaces an item in place (after editing it). */
  replace(match: (x: T) => boolean, item: T): void {
    this.items.update((l) => l.map((x) => (match(x) ? item : x)));
  }

  remove(match: (x: T) => boolean): void {
    this.items.update((l) => l.filter((x) => !match(x)));
  }

  private load(cursor: string | null): void {
    const gen = this.generation;
    this.loading.set(true);
    this.error.set(false);
    this.fetch(cursor).subscribe({
      next: (page) => {
        if (gen !== this.generation) return;
        this.items.update((l) => (cursor ? [...l, ...page.data] : page.data));
        this.nextCursor.set(page.next_cursor);
        this.loading.set(false);
        if (!cursor) this.recovered = false;
      },
      error: (e: unknown) => {
        if (gen !== this.generation) return;
        if (cursor && !this.recovered && isInvalidCursor(e)) {
          this.recovered = true;
          this.reset();
          return;
        }
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }
}
