// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { CursorList } from './cursor-list';

describe('CursorList', () => {
  it('loads the first page, appends the next and stops without cursor', () => {
    const pages: Record<string, { data: number[]; next_cursor: string | null }> = {
      first: { data: [1, 2], next_cursor: 'c2' },
      c2: { data: [3], next_cursor: null },
    };
    const fetch = vi.fn((c: string | null) => of(pages[c ?? 'first']));
    const list = new CursorList<number>(fetch);
    list.reset();
    expect(list.items()).toEqual([1, 2]);
    expect(list.hasMore()).toBe(true);
    list.loadMore();
    expect(list.items()).toEqual([1, 2, 3]);
    expect(list.hasMore()).toBe(false);
    list.loadMore();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('flags errors and clears them on reset', () => {
    let fail = true;
    const list = new CursorList<number>(() =>
      fail ? throwError(() => new Error('x')) : of({ data: [9], next_cursor: null }),
    );
    list.reset();
    expect(list.error()).toBe(true);
    fail = false;
    list.reset();
    expect(list.error()).toBe(false);
    expect(list.items()).toEqual([9]);
  });

  it('reloads from the first page once when the server refuses the cursor', () => {
    const invalid = ApiError.from(
      new HttpErrorResponse({
        status: 400,
        error: { status: 400, errors: [{ field: 'cursor', code: 'invalid_cursor', message: 'x' }] },
      }),
    );
    const fetch = vi.fn((c: string | null) =>
      c ? throwError(() => invalid) : of({ data: [1], next_cursor: 'stale' }),
    );
    const list = new CursorList<number>(fetch);
    list.reset();
    list.loadMore();
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([null, 'stale', null]);
    expect(list.error()).toBe(false);
    expect(list.items()).toEqual([1]);
  });
});
