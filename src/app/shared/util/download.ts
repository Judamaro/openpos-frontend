// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpResponse } from '@angular/common/http';

/** Extracts the file name from a `Content-Disposition` header (supports `filename*=UTF-8''...`). */
export function filenameFromContentDisposition(header: string | null | undefined): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      /* fall through */
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/.exec(header);
  return plain ? plain[1].trim() : null;
}

/** Triggers a browser download of a blob. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Saves an HTTP blob response using the server-provided file name when available. */
export function saveResponse(resp: HttpResponse<Blob>, fallbackName: string): void {
  const name =
    filenameFromContentDisposition(resp.headers.get('Content-Disposition')) ?? fallbackName;
  if (resp.body) saveBlob(resp.body, name);
}
