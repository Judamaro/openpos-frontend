// SPDX-License-Identifier: AGPL-3.0-or-later
import { Observable, firstValueFrom } from 'rxjs';
import { isApiError } from './problem';

/** Cursor page returned by every list endpoint. */
export interface CursorPage<T> {
  data: T[];
  next_cursor: string | null;
}

/** Walks every page of a cursor endpoint (use only for bounded lists). */
export async function loadAllPages<T>(
  fetchPage: (cursor: string | null) => Observable<CursorPage<T>>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | null = null;
  do {
    const page: CursorPage<T> = await firstValueFrom(fetchPage(cursor));
    all.push(...page.data);
    cursor = page.next_cursor;
  } while (cursor);
  return all;
}

/** A cursor issued under another sort, or one that cannot be decoded (`400 VALIDATION_FAILED`, `cursor`/`invalid_cursor`). */
export function isInvalidCursor(e: unknown): boolean {
  return (
    isApiError(e) &&
    e.status === 400 &&
    e.fieldErrors.some((f) => f.field === 'cursor' && f.code === 'invalid_cursor')
  );
}
