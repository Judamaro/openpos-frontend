// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, finalize, shareReplay, tap } from 'rxjs';
import { SKIP_AUTH, SKIP_ERROR_TOAST } from '@core/api/api-context';
import { AuthLimits, AuthTokens, AuthUser } from './auth.models';

const STORAGE_KEY = 'openpos.auth';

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
 * Skeleton for F0: F1 adds login flows (password / PIN), `/me/permissions` reload and guards.
 */
@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  readonly accessToken = signal<string | null>(null);
  readonly refreshToken = signal<string | null>(readRefreshToken());
  readonly user = signal<AuthUser | null>(null);
  readonly permissions = signal<ReadonlySet<string>>(new Set());
  readonly limits = signal<AuthLimits | null>(null);
  readonly branchId = signal<string | null>(null);
  readonly terminalId = signal<string | null>(null);
  readonly registerId = signal<string | null>(null);
  readonly mustChangePassword = signal(false);

  /** True when there is an access token, or a refresh token that can obtain one. */
  readonly isAuthenticated = computed(() => !!this.accessToken() || !!this.refreshToken());

  private inFlight$: Observable<AuthTokens> | null = null;

  /** Stores a login/refresh response. */
  setSession(t: AuthTokens): void {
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

  /** Single-flight `POST /auth/refresh`: concurrent callers share one request. */
  refresh(): Observable<AuthTokens> {
    if (this.inFlight$) return this.inFlight$;
    const refresh_token = this.refreshToken();
    const request$ = this.http
      .post<AuthTokens>('/auth/refresh', { refresh_token }, { context: this.noAuthContext() })
      .pipe(
        tap((t) => this.setSession(t)),
        finalize(() => (this.inFlight$ = null)),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
    this.inFlight$ = request$;
    return request$;
  }

  /** Clears the session and goes to the login screen. */
  logoutAndRedirect(): void {
    this.clearSession();
    void this.router.navigateByUrl('/auth/login');
  }

  private noAuthContext() {
    return new HttpContext().set(SKIP_AUTH, true).set(SKIP_ERROR_TOAST, true);
  }
}
