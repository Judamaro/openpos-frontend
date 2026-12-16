// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, firstValueFrom, map, of, tap } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { isApiError, isTransientError } from '@core/api/problem';
import { TerminalStore } from '@core/terminal/terminal.store';
import { AuthTokens, Cashier } from './auth.models';
import { AuthStore } from './auth.store';
import { landingUrl } from './landing';

const LAST_USER_KEY = 'openpos.lastUser';
/** Longest `Retry-After` the start-up waits for before giving up on restoring the session for now. */
const MAX_RESTORE_WAIT_S = 10;

/** Sign-in / sign-out flows (password, PIN, switch cashier, lock) on top of `AuthStore`. */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);
  private readonly terminal = inject(TerminalStore);
  private readonly router = inject(Router);

  /** Last user that signed in on this terminal (preselected on the PIN screen after a lock). */
  readonly lastUserId = signal<string | null>(readLastUser());
  readonly branchName = signal<string | null>(null);

  /** Where an unauthenticated user goes: PIN screen on a paired terminal, password login otherwise. */
  loginUrl(): string {
    return this.terminal.isPaired() ? '/auth/pin' : '/auth/login';
  }

  login(username: string, password: string): Observable<AuthTokens> {
    return this.api
      .post<AuthTokens>(
        '/auth/login',
        { username: username.trim().toLowerCase(), password },
        { skipErrorToast: true },
      )
      .pipe(tap((t) => this.onSession(t)));
  }

  pinLogin(userId: string, pin: string): Observable<AuthTokens> {
    return this.api
      .post<AuthTokens>('/auth/pin-login', { user_id: userId, pin }, { skipErrorToast: true })
      .pipe(tap((t) => this.onSession(t)));
  }

  changePassword(current: string, next: string): Observable<void> {
    return this.api
      .post<void>('/me/password', { current, new: next }, { skipErrorToast: true })
      .pipe(map(() => undefined));
  }

  cashiers(): Observable<Cashier[]> {
    return this.api
      .get<{ data: Cashier[] }>('/terminals/current/cashiers', {
        skipAuth: true,
        skipErrorToast: true,
      })
      .pipe(map((r) => r.data));
  }

  /** Revokes the server session (best effort) and clears local state. The cash session is untouched. */
  async logout(): Promise<void> {
    if (this.auth.accessToken()) {
      await firstValueFrom(
        this.api
          .post('/auth/logout', null, { skipErrorToast: true })
          .pipe(catchError(() => of(null))),
      );
    }
    this.auth.clearSession();
    this.branchName.set(null);
  }

  /** "Cerrar sesión". */
  async signOut(): Promise<void> {
    await this.logout();
    await this.router.navigateByUrl(this.loginUrl());
  }

  /** "Cambiar cajero" / idle lock: logout and show the PIN screen (last user preselected). */
  async switchCashier(preselect = false): Promise<void> {
    const last = this.auth.user()?.id ?? this.lastUserId();
    await this.logout();
    await this.router.navigate(['/auth/pin'], {
      queryParams: preselect && last ? { user: last } : {},
    });
  }

  /** Goes to the forced password change, the (safe) return URL or the role landing page. */
  async navigateAfterLogin(t: AuthTokens, returnUrl?: string | null): Promise<void> {
    if (t.must_change_password) {
      await this.router.navigate(['/auth/change-password'], {
        queryParams: returnUrl ? { returnUrl } : {},
      });
      return;
    }
    const safe = returnUrl && /^\/(?!\/|auth)/.test(returnUrl) ? returnUrl : landingUrl(this.auth);
    await this.router.navigateByUrl(safe);
  }

  /** Loads the branch name for the topbar (best effort). */
  loadBranchName(branchId: string | null): void {
    if (!branchId) {
      this.branchName.set(null);
      return;
    }
    this.api
      .get<{ name: string }>(`/branches/${branchId}`, { skipErrorToast: true })
      .pipe(catchError(() => of(null)))
      .subscribe((b) => this.branchName.set(b?.name ?? null));
  }

  /**
   * Restores the session from the stored refresh token (app initializer). Rate limited, it waits for `Retry-After`
   * (up to {@link MAX_RESTORE_WAIT_S} s) and tries once more. Offline, rate limited or a server error keeps the token
   * (a later request refreshes it); only a rejected token ends the session.
   */
  async restore(): Promise<void> {
    const session = this.auth.refreshToken();
    if (!session) return;
    for (let attempt = 0; ; attempt++) {
      try {
        await firstValueFrom(this.auth.refresh());
        return;
      } catch (e) {
        const wait = isApiError(e) && e.status === 429 ? (e.retryAfter ?? 1) : null;
        if (attempt === 0 && wait !== null && wait <= MAX_RESTORE_WAIT_S) {
          await new Promise((r) => setTimeout(r, wait * 1000));
          continue;
        }
        // A session that replaced this one meanwhile is kept.
        if (!isTransientError(e) && this.auth.refreshToken() === session) this.auth.clearSession();
        return;
      }
    }
  }

  private onSession(t: AuthTokens): void {
    this.auth.setSession(t);
    this.lastUserId.set(t.user.id);
    try {
      localStorage.setItem(LAST_USER_KEY, t.user.id);
    } catch {
      /* ignore */
    }
  }
}

function readLastUser(): string | null {
  try {
    return localStorage.getItem(LAST_USER_KEY);
  } catch {
    return null;
  }
}
