// SPDX-License-Identifier: AGPL-3.0-or-later
import { ApiError } from '@core/api/problem';

/** `TEMPLATE_INVALID` carries the 1-based `line` and `column` of the first problem as extension members. */
export function templateErrorPosition(e: ApiError): { line: number; column: number } | null {
  const line = e.extra<number>('line');
  const column = e.extra<number>('column');
  return typeof line === 'number' && typeof column === 'number' ? { line, column } : null;
}

/** Character offset of a 1-based line/column in `text` (clamped to the text length). */
export function offsetOf(text: string, line: number, column: number): number {
  const lines = text.split('\n');
  let offset = 0;
  for (let i = 0; i < Math.min(line - 1, lines.length); i++) offset += lines[i].length + 1;
  return Math.min(offset + Math.max(column - 1, 0), text.length);
}
