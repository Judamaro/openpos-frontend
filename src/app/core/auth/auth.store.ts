// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, finalize, map, shareReplay, tap } from 'rxjs';
import { SKIP_AUTH, SKIP_ERROR_TOAST } from '@core/api/api-context';
import { TerminalStore } from '@core/terminal/terminal.store';
import { AuthLimits, AuthTokens, AuthUser, MyPermissions } from './auth.models';

const STORAGE_KEY = 'openpos.auth';

/** A refresh answered after the session it was made for was replaced or ended: its result was discarded. */
export class SessionChangedError extends Error {
  constructor() {
    super('The session changed while it was being refreshed');
    this.name = 'SessionChangedError';
  }
}

function readRefreshToken(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? ((JSON.parse(raw) as { refresh_token?: string }).refresh_token ?? null) : null;
  } catch {
    return null;
  }
}

function writeRefreshToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(STORAGE_KEY, JSON.stringify({ refresh_token: token }));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable: session lives in memory only */
  }
}

/**
 * Session state. Access token lives in memory only; the refresh token is persisted in `localStorage['openpos.auth']`.
 * Login flows live in `SessionService`.
 */
@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly terminal = inject(TerminalStore);

  readonly accessToken = signal<string | null>(null);
  readonly refreshToken = signal<string | null>(readRefreshToken());
  readonly user = signal<AuthUser | null>(null);
  readonly permissions = signal<ReadonlySet<string>>(new Set());
  readonly limits = signal<AuthLimits | null>(null);
  readonly branchId = signal<string | null>(null);
  readonly terminalId = signal<string | null>(null);
  readonly registerId = signal<string | null>(null);
  readonly mustChangePassword = signal(false);

  /**
   * Which sign-in the state belongs to: it changes on each sign-in and sign-out, not when a refresh rotates the
   * tokens of the same session. A request is never replayed for a session other than the one that sent it.
   */
  readonly session = signal(0);

  /** True when there is an access token, or a refresh token that can obtain one. */
  readonly isAuthenticated = computed(() => !!this.accessToken() || !!this.refreshToken());

  private inFlight$: Observable<AuthTokens> | null = null;
  /** The refresh token the request in flight was made with (the session it belongs to). */
  private inFlightToken: string | null = null;

  /** Stores a sign-in response: a new session. */
  setSession(t: AuthTokens): void {
    this.session.update((n) => n + 1);
    this.applyTokens(t);
  }

  /** Stores the tokens and claims of a sign-in or a refresh. */
  private applyTokens(t: AuthTokens): void {
    this.accessToken.set(t.access_token);
    this.refreshToken.set(t.refresh_token);
    writeRefreshToken(t.refresh_token);
    this.user.set(t.user);
    this.permissions.set(new Set(t.permissions));
    this.limits.set(t.limits);
    this.branchId.set(t.branch_id);
    this.terminalId.set(t.terminal_id);
    this.registerId.set(t.register_id);
    this.mustChangePassword.set(t.must_change_password);
  }

  clearSession(): void {
    this.session.update((n) => n + 1);
    this.accessToken.set(null);
    this.refreshToken.set(null);
    writeRefreshToken(null);
    this.user.set(null);
    this.permissions.set(new Set());
    this.limits.set(null);
    this.branchId.set(null);
    this.terminalId.set(null);
    this.registerId.set(null);
    this.mustChangePassword.set(false);
  }

  /** `null`/`undefined`/'' means "no permission required". */
  hasPermission(permission: string | null | undefined): boolean {
    return !permission || this.permissions().has(permission);
  }

  hasAnyPermission(permissions: readonly string[]): boolean {
    return permissions.length === 0 || permissions.some((p) => this.permissions().has(p));
  }

  /**
   * Single-flight `POST /auth/refresh`: concurrent callers of the same session share one request. A refresh answered
   * after the session changed (another sign-in, a logout) does not touch the new session: it fails with
   * {@link SessionChangedError}.
   */
  refresh(): Observable<AuthTokens> {
    const refresh_token = this.refreshToken();
    if (this.inFlight$ && this.inFlightToken === refresh_token) return this.inFlight$;
    const request$: Observable<AuthTokens> = this.http
      .post<AuthTokens>('/auth/refresh', { refresh_token }, { context: this.noAuthContext() })
      .pipe(
        map((t) => {
          if (this.refreshToken() !== refresh_token) throw new SessionChangedError();
          this.applyTokens(t);
          return t;
        }),
        finalize(() => {
          if (this.inFlight$ === request$) this.inFlight$ = null;
        }),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
    this.inFlight$ = request$;
    this.inFlightToken = refresh_token;
    return request$;
  }

  /** Re-reads effective permissions/limits (after TOKEN_STALE or a role change) via `GET /me/permissions`. */
  reloadPermissions(): Observable<MyPermissions> {
    const branch = this.branchId();
    return this.http
      .get<MyPermissions>('/me/permissions', {
        params: branch ? { branch_id: branch } : {},
        context: new HttpContext().set(SKIP_ERROR_TOAST, true),
      })
      .pipe(
        tap((p) => {
          this.permissions.set(new Set(p.permissions));
          this.limits.set(p.limits);
          this.mustChangePassword.set(p.must_change_password);
        }),
      );
  }

  /** Clears the session and goes to the sign-in screen (PIN on a paired terminal, password otherwise). */
  logoutAndRedirect(): void {
    this.clearSession();
    void this.router.navigateByUrl(this.terminal.isPaired() ? '/auth/pin' : '/auth/login');
  }

  private noAuthContext() {
    return new HttpContext().set(SKIP_AUTH, true).set(SKIP_ERROR_TOAST, true);
  }
}
