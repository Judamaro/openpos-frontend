// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpClient, HttpContext } from '@angular/common/http';
import { SKIP_ERROR_TOAST } from '@core/api/api-context';
import { ChangeDetectorRef, OnDestroy, Pipe, PipeTransform, inject } from '@angular/core';
import { Subscription } from 'rxjs';

/**
 * `GET /assets/{id}` requires a Bearer token, so `<img src>` cannot load it directly.
 * This pipe fetches the asset through HttpClient (interceptors add the token) and returns an object URL,
 * revoked when the source changes or the view is destroyed. Accepts an asset id or a path (`/assets/...`).
 */
@Pipe({ name: 'authImage', pure: false })
export class AuthImagePipe implements PipeTransform, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly cdr = inject(ChangeDetectorRef);
  private source: string | null | undefined;
  private objectUrl: string | null = null;
  private sub?: Subscription;

  transform(src: string | null | undefined): string | null {
    if (src !== this.source) {
      this.source = src;
      this.release();
      if (src) this.load(src);
    }
    return this.objectUrl;
  }

  ngOnDestroy(): void {
    this.release();
  }

  private load(src: string): void {
    const url = src.startsWith('/') || src.startsWith('http') ? src : `/assets/${src}`;
    this.sub = this.http
      .get(url, { responseType: 'blob', context: new HttpContext().set(SKIP_ERROR_TOAST, true) })
      .subscribe({
        next: (blob) => {
          this.objectUrl = URL.createObjectURL(blob);
          this.cdr.markForCheck();
        },
        error: () => {
          this.objectUrl = null;
        },
      });
  }

  private release(): void {
    this.sub?.unsubscribe();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
  }
}
