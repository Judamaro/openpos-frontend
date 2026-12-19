// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, defer, from, map, switchMap, throwError } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { ApiError } from '@core/api/problem';
import { PermissionCatalog } from './sensitive-permissions';

/** Error codes (403) that may be resolved with a supervisor override. */
export const OVERRIDE_ERROR_CODES: ReadonlySet<string> = new Set([
  'FORBIDDEN',
  'DISCOUNT_LIMIT_EXCEEDED',
  'ADJUSTMENT_APPROVAL_REQUIRED',
  'COUNT_APPROVAL_REQUIRED',
  'VOID_AMOUNT_ABOVE_LIMIT',
  'CASH_MOVEMENT_APPROVAL_REQUIRED',
  'DIFFERENCE_APPROVAL_REQUIRED',
  'OVER_RECEIPT_NOT_ALLOWED',
]);

/** Permission to authorize for codes that do not carry it in `detail`. */
const CODE_PERMISSION: Record<string, string> = {
  DISCOUNT_LIMIT_EXCEEDED: 'sales.discount.apply_above_limit',
  ADJUSTMENT_APPROVAL_REQUIRED: 'inventory.adjust.approve',
  COUNT_APPROVAL_REQUIRED: 'inventory.count.approve',
  VOID_AMOUNT_ABOVE_LIMIT: 'sales.void',
  CASH_MOVEMENT_APPROVAL_REQUIRED: 'cash.movement.approve',
  DIFFERENCE_APPROVAL_REQUIRED: 'cash.difference.approve',
  OVER_RECEIPT_NOT_ALLOWED: 'purchasing.receipts.over_receive',
};

export interface WithOverrideOptions {
  /** Permission to authorize; defaults to the one reported by the 403. */
  permission?: string;
  /** Free-form context stored with the override audit record (e.g. `{ sale_id }`). */
  context?: unknown;
  /** Already translated: what is being authorized (product, amounts), shown to the supervisor. */
  detail?: string;
  /**
   * Whether the action still belongs on screen (its page is open, its user signed in). When it returns false the
   * supervisor is not asked and nothing is retried: the original error propagates.
   */
  active?: () => boolean;
  /**
   * The user the action is made for: the supervisor exchange is bound to them, so after a 401 it is never replayed
   * (credentials and context) under another user's session.
   */
  asUser?: string;
}

export interface OverridePrompt {
  permission: string;
  context?: unknown;
  /** See `WithOverrideOptions.detail`. */
  detail?: string;
  /** See `WithOverrideOptions.active`: an inactive prompt is never shown nor authorized. */
  active?: () => boolean;
  /** See `WithOverrideOptions.asUser`. */
  asUser?: string;
  resolve: (token: string | null) => void;
}

const isActive = (p: OverridePrompt) => !p.active || p.active();

interface OverrideTokenResponse {
  override_token: string;
  expires_at: string;
}

/**
 * Supervisor override (CFG-02 RN-5/6): asks a supervisor for username + PIN and returns a single-use token
 * (valid 60 s) to send as `X-Override-Token`. The dialog is rendered by `OverrideDialogComponent` in the app root.
 */
@Injectable({ providedIn: 'root' })
export class OverrideService {
  private readonly api = inject(ApiClient);
  private readonly catalog = inject(PermissionCatalog);

  /** The prompt currently shown (one at a time; others wait). */
  readonly prompt = signal<OverridePrompt | null>(null);
  private readonly waiting: OverridePrompt[] = [];

  /** Opens the dialog; resolves the override token, or `null` when the user cancels. */
  request(
    permission: string,
    context?: unknown,
    active?: () => boolean,
    asUser?: string,
    detail?: string,
  ): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      const p: OverridePrompt = { permission, context, detail, active, asUser, resolve };
      if (this.prompt()) this.waiting.push(p);
      else this.show(p);
    });
  }

  /** Shows `p`, or the next waiting prompt still active; inactive ones resolve null (their caller gives up). */
  private show(p: OverridePrompt | null): void {
    while (p && !isActive(p)) {
      p.resolve(null);
      p = this.waiting.shift() ?? null;
    }
    this.prompt.set(p);
  }

  /**
   * Called by the dialog before authorizing: if the prompt on screen no longer belongs (its page was left, its user
   * signed out), it is closed with null and true is returned, so no supervisor credentials are sent for it.
   */
  dropInactive(): boolean {
    const p = this.prompt();
    if (!p || isActive(p)) return false;
    this.complete(null);
    return true;
  }

  /** Called by the dialog: `POST /auth/override`. Errors (OVERRIDE_INVALID...) are shown inline by the dialog. */
  authorize(supervisorUsername: string, pin: string): Observable<string> {
    const p = this.prompt();
    if (!p) return throwError(() => new Error('No override prompt is open'));
    return this.api
      .post<OverrideTokenResponse>(
        '/auth/override',
        {
          supervisor_username: supervisorUsername.trim().toLowerCase(),
          pin,
          permission: p.permission,
          context: p.context ?? null,
        },
        { skipErrorToast: true, ...(p.asUser ? { asUser: p.asUser } : {}) },
      )
      .pipe(map((r) => r.override_token));
  }

  /** Closes the dialog with a token, or null (cancel). */
  complete(token: string | null): void {
    const p = this.prompt();
    this.show(this.waiting.shift() ?? null);
    p?.resolve(token);
  }

  /** See `withOverride`. */
  run<T>(
    fn: (overrideToken?: string) => Observable<T>,
    opts: WithOverrideOptions = {},
  ): Observable<T> {
    return defer(() => fn()).pipe(
      catchError((err: unknown) =>
        from(this.permissionToOverride(err, opts)).pipe(
          switchMap((permission) => {
            const active = opts.active ?? (() => true);
            if (!permission || !active()) return throwError(() => err);
            return from(
              opts.active || opts.asUser || opts.detail
                ? this.request(permission, opts.context, opts.active, opts.asUser, opts.detail)
                : this.request(permission, opts.context),
            ).pipe(
              switchMap((token) =>
                token && active() ? defer(() => fn(token)) : throwError(() => err),
              ),
            );
          }),
        ),
      ),
    );
  }

  /** Permission an override could grant for this error, or null when the error is not override-able. */
  private async permissionToOverride(
    err: unknown,
    opts: WithOverrideOptions,
  ): Promise<string | null> {
    if (!(err instanceof ApiError) || err.status !== 403) return null;
    const code = err.code ?? '';
    if (!OVERRIDE_ERROR_CODES.has(code)) return null;
    if (code !== 'FORBIDDEN') return opts.permission ?? CODE_PERMISSION[code] ?? null;
    // FORBIDDEN carries the denied permission in `detail` (or PASSWORD_CHANGE_REQUIRED, which is not override-able).
    const denied = opts.permission ?? err.problem.detail;
    if (!denied || !/^[a-z0-9_.]+$/.test(denied)) return null;
    return (await this.catalog.isSensitive(denied)) ? denied : null;
  }
}

/**
 * Runs `fn()`; if it fails with a 403 that a supervisor override can solve, asks for the override
 * (supervisor + PIN) and retries ONCE with the token. If the user cancels, the original error propagates.
 *
 * IMPORTANT for callers:
 * - `fn` must send the token as `{ overrideToken }` in the ApiClient options.
 * - Create the `Idempotency-Key` OUTSIDE `fn` (e.g. `const key = uuid7()`) and pass it in both attempts so the
 *   retry is the same logical operation.
 * - Pass `skipErrorToast: true` in the request so the first 403 does not toast before the override dialog.
 * - Must be called in an injection context.
 *
 * @example
 * const key = uuid7();
 * withOverride((token) => api.post(`/sales/${id}/void`, body, { idempotencyKey: key, overrideToken: token, skipErrorToast: true }),
 *   { permission: 'sales.void', context: { sale_id: id } })
 */
export function withOverride<T>(
  fn: (overrideToken?: string) => Observable<T>,
  opts: WithOverrideOptions = {},
): Observable<T> {
  return inject(OverrideService).run(fn, opts);
}
