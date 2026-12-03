// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpErrorResponse } from '@angular/common/http';

/** Per-field validation error (backend `errors[]`). */
export interface FieldError {
  field: string;
  code: string;
  message: string;
}

/** RFC 9457 problem details as emitted by the OpenPOS backend (plus extension members such as `existing_id`, `limit`). */
export interface ProblemDetails {
  type?: string;
  title?: string;
  status: number;
  detail?: string;
  instance?: string;
  code?: string;
  errors?: FieldError[];
  request_id?: string;
  [extra: string]: unknown;
}

/** Error thrown by every failed API call after the error interceptor normalised it. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly problem: ProblemDetails;
  readonly fieldErrors: FieldError[];
  readonly requestId: string | undefined;
  /** Seconds from the `Retry-After` header, when present. */
  readonly retryAfter: number | undefined;

  constructor(problem: ProblemDetails, retryAfter?: number) {
    super(problem.detail ?? problem.title ?? `HTTP ${problem.status}`);
    this.name = 'ApiError';
    this.problem = problem;
    this.status = problem.status;
    this.code = problem.code;
    this.fieldErrors = problem.errors ?? [];
    this.requestId = problem.request_id;
    this.retryAfter = retryAfter;
  }

  /** Extension member of the problem (`existing_id`, `limit`...). */
  extra<T = unknown>(key: string): T | undefined {
    return this.problem[key] as T | undefined;
  }

  static from(err: HttpErrorResponse): ApiError {
    const body = err.error as Partial<ProblemDetails> | string | null;
    const retry = Number(err.headers?.get('Retry-After'));
    const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : undefined;
    if (body && typeof body === 'object') {
      return new ApiError({ ...body, status: body.status ?? err.status }, retryAfter);
    }
    return new ApiError(
      {
        status: err.status,
        title: err.statusText || undefined,
        detail: typeof body === 'string' ? body : undefined,
      },
      retryAfter,
    );
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

/**
 * A failure that says nothing about the request itself: offline (0), rate limited (429) or a server error (5xx).
 * Callers keep their state (e.g. the session) and retry later instead of treating it as a rejection.
 */
export function isTransientError(e: unknown): boolean {
  const status = (e as { status?: unknown } | null)?.status;
  return typeof status === 'number' && (status === 0 || status === 429 || status >= 500);
}
