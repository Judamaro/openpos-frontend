// SPDX-License-Identifier: AGPL-3.0-or-later
import { of, throwError } from 'rxjs';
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
});
