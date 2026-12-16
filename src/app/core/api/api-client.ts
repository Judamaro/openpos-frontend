// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpClient, HttpContext, HttpParams, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { uuid7 } from '@shared/util/uuid7';
import {
  IDEMPOTENCY_KEY,
  IF_MATCH,
  OVERRIDE_TOKEN,
  REQUEST_USER,
  SKIP_AUTH,
  SKIP_ERROR_TOAST,
} from './api-context';

export type QueryValue =
  string | number | boolean | null | undefined | readonly (string | number | boolean)[];

export interface RequestOptions {
  params?: Record<string, QueryValue>;
  /** Entity version -> `If-Match: "<version>"`. */
  version?: number | string;
  /** `Idempotency-Key` header. Pass `true` to generate a fresh UUID v7 (keep it to retry the same logical operation). */
  idempotencyKey?: string | true;
  /** Supervisor override token -> `X-Override-Token`. */
  overrideToken?: string;
  skipErrorToast?: boolean;
  skipAuth?: boolean;
  /** The user the request is made for: after a 401 it is not replayed if another user signed in meanwhile. */
  asUser?: string;
  headers?: Record<string, string>;
}

function buildParams(params?: Record<string, QueryValue>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v === null || v === undefined || v === '') continue;
    if (Array.isArray(v)) v.forEach((x) => (p = p.append(k, String(x))));
    else p = p.set(k, String(v));
  }
  return p;
}

function buildContext(o: RequestOptions): HttpContext {
  const ctx = new HttpContext();
  if (o.idempotencyKey)
    ctx.set(IDEMPOTENCY_KEY, o.idempotencyKey === true ? uuid7() : o.idempotencyKey);
  if (o.version !== undefined) ctx.set(IF_MATCH, o.version);
  if (o.overrideToken) ctx.set(OVERRIDE_TOKEN, o.overrideToken);
  if (o.skipErrorToast) ctx.set(SKIP_ERROR_TOAST, true);
  if (o.skipAuth) ctx.set(SKIP_AUTH, true);
  if (o.asUser) ctx.set(REQUEST_USER, o.asUser);
  return ctx;
}

/**
 * Typed wrapper over HttpClient. Paths are relative to the API base (`/sales`, not `/api/v1/sales`);
 * the base-url interceptor prefixes them. Errors are normalised to `ApiError` by the error interceptor.
 *
 * @example
 * api.post<Sale>('/sales', body, { idempotencyKey: true });
 * api.patch<Product>(`/products/${id}`, patch, { version: product.version });
 */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly http = inject(HttpClient);

  private opts(o: RequestOptions) {
    return { params: buildParams(o.params), context: buildContext(o), headers: o.headers };
  }

  get<T>(path: string, o: RequestOptions = {}): Observable<T> {
    return this.http.get<T>(path, this.opts(o));
  }
  post<T>(path: string, body: unknown = null, o: RequestOptions = {}): Observable<T> {
    return this.http.post<T>(path, body, this.opts(o));
  }
  put<T>(path: string, body: unknown = null, o: RequestOptions = {}): Observable<T> {
    return this.http.put<T>(path, body, this.opts(o));
  }
  patch<T>(path: string, body: unknown = null, o: RequestOptions = {}): Observable<T> {
    return this.http.patch<T>(path, body, this.opts(o));
  }
  delete<T = void>(path: string, o: RequestOptions = {}): Observable<T> {
    return this.http.delete<T>(path, this.opts(o));
  }
  /** Binary download keeping the full response (for `Content-Disposition`). */
  getBlob(path: string, o: RequestOptions = {}): Observable<HttpResponse<Blob>> {
    return this.http.get(path, { ...this.opts(o), responseType: 'blob', observe: 'response' });
  }
  /** Binary result of a POST (e.g. a reprint rendered as ESC/POS). */
  postBlob(path: string, body: unknown = null, o: RequestOptions = {}): Observable<Blob> {
    return this.http.post(path, body, { ...this.opts(o), responseType: 'blob' });
  }
  /** Multipart upload. */
  upload<T>(
    path: string,
    form: FormData,
    o: RequestOptions & { method?: 'POST' | 'PUT' } = {},
  ): Observable<T> {
    return this.http.request<T>(o.method ?? 'POST', path, { ...this.opts(o), body: form });
  }
}
