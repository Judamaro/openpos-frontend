// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpErrorResponse } from '@angular/common/http';
import { ApiError } from '@core/api/problem';
import { isInvalidCursor } from '@core/api/pagination';
import { ListSort, toSortParam } from './list-sort';

const problem = (status: number, errors: { field: string; code: string }[]) =>
  ApiError.from(
    new HttpErrorResponse({
      status,
      error: { title: 'x', status, code: 'VALIDATION_FAILED', errors },
    }),
  );

describe('list sort', () => {
  it('maps the table sort to the backend syntax', () => {
    expect(toSortParam({ sortField: 'name', sortOrder: 1 }, ['name'])).toBe('name');
    expect(toSortParam({ sortField: 'total', sortOrder: -1 }, ['total'])).toBe('-total');
  });

  it('falls back to the server default for unknown or missing fields', () => {
    expect(toSortParam({ sortField: 'cost', sortOrder: 1 }, ['name'])).toBeNull();
    expect(toSortParam({ sortField: null }, ['name'])).toBeNull();
    expect(toSortParam({ sortField: ['name'] }, ['name'])).toBeNull();
  });

  it('reloads only when the sort changes', () => {
    let reloads = 0;
    const s = new ListSort(['name'], () => reloads++);
    s.apply({ sortField: 'name', sortOrder: 1 });
    s.apply({ sortField: 'name', sortOrder: 1 });
    expect(reloads).toBe(1);
    s.apply({ sortField: 'name', sortOrder: -1 });
    expect(s.param()).toBe('-name');
    expect(reloads).toBe(2);
  });

  it('recognises an invalid cursor', () => {
    expect(isInvalidCursor(problem(400, [{ field: 'cursor', code: 'invalid_cursor' }]))).toBe(true);
    expect(isInvalidCursor(problem(400, [{ field: 'sort', code: 'invalid_sort' }]))).toBe(false);
    expect(isInvalidCursor(new Error('x'))).toBe(false);
  });
});
