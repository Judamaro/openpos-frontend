// SPDX-License-Identifier: AGPL-3.0-or-later
import { saveBlob } from './download';

/** Escapes one CSV cell (quotes, delimiters and line breaks; leading `=+-@` are neutralised against formula injection). */
export function csvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+@]/.test(s) || (/^-/.test(s) && !/^-\d+(\.\d+)?$/.test(s))) s = `'${s}`;
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows -> CSV text with CRLF line endings. */
export function toCsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Downloads rows as a UTF-8 (BOM) CSV file generated in the browser. */
export function downloadCsv(
  filename: string,
  rows: readonly (readonly (string | number | null | undefined)[])[],
): void {
  saveBlob(new Blob(['﻿', toCsv(rows)], { type: 'text/csv;charset=utf-8' }), filename);
}
