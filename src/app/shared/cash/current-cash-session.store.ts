// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { isApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { OverrideService } from '@core/override/override.service';
import { TerminalStore } from '@core/terminal/terminal.store';
import { CashSession } from './cash-session.models';

/**
 * Cash session of the register this terminal works on (`GET /registers/{id}/current-session`).
 * Shared with the POS: `canSell()` gates selling ("sin caja abierta -> /cash"); `refresh()` after
 * opening or closing. A user without a paired terminal (an admin) picks a register with `choose()`.
 */
@Injectable({ providedIn: 'root' })
export class CurrentCashSessionStore {
  private readonly api = inject(ApiClient);
  private readonly terminal = inject(TerminalStore);
  private readonly auth = inject(AuthStore);
  private readonly overrides = inject(OverrideService);

  private readonly chosen = signal<string | null>(null);

  /** Register of the paired terminal, else of the login, else the one chosen by an admin. */
  readonly registerId = computed(
    () => this.terminal.registerId() ?? this.auth.registerId() ?? this.chosen(),
  );
  /** True when the register comes from the terminal (it cannot be changed by the user). */
  readonly fromTerminal = computed(() => !!(this.terminal.registerId() ?? this.auth.registerId()));

  readonly session = signal<CashSession | null>(null);
  /** Suggested opening float returned with the 404 when there is no session. */
  readonly suggestedFloat = signal<string | null>(null);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly error = signal<unknown>(null);

  readonly status = computed(() => this.session()?.status ?? null);
  /** A session is OPEN (sales allowed). CLOSING rejects new sales. */
  readonly hasOpenSession = computed(() => this.status() === 'OPEN');
  /**
   * The register has a session this user may not see (403): another cashier opened it, and only that cashier or a
   * supervisor can see or use it. Distinct from a missing session, which is a 404.
   */
  readonly takenByOther = computed(() => isSessionOfOther(this.error()));
  /** The OPEN session was released from its cashier: nobody sells in it until someone takes it (`claim()`). */
  readonly released = computed(() => this.hasOpenSession() && this.session()?.holder_id === null);
  /**
   * The session on screen belongs to someone else (its holder: the opener, or who took it after a release) and is not
   * shared with this user. A supervisor sees and closes it, but the backend refuses his sales in it
   * (`EnsureCanSellAsync`: only its holder, or a shared session).
   */
  readonly openedByOther = computed(() => {
    const session = this.session();
    const user = this.auth.user();
    if (!session || this.released()) return false;
    const holder = session.holder_id === undefined ? session.opened_by : session.holder_id;
    if (!holder || !user || holder === user.id) return false;
    return !(session.allow_shared && this.auth.hasPermission('cash.session.use_shared'));
  });
  /** Name of whoever holds the session on screen (falls back to its opener). */
  readonly holderName = computed(() => {
    const session = this.session();
    return session?.holder_name ?? session?.opened_by_name ?? null;
  });
  /** This user can sell in the session of the register. */
  readonly canSell = computed(
    () => this.hasOpenSession() && !this.released() && !this.openedByOther(),
  );

  choose(registerId: string | null): void {
    this.chosen.set(registerId);
    this.session.set(null);
    this.loaded.set(false);
  }

  /** Reloads the current session; `session` becomes null when the register has none (404). */
  async refresh(): Promise<void> {
    const id = this.registerId();
    if (!id) {
      this.session.set(null);
      this.loaded.set(true);
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    try {
      const s = await firstValueFrom(
        this.api.get<CashSession>(`/registers/${id}/current-session`, { skipErrorToast: true }),
      );
      this.session.set(s);
      this.suggestedFloat.set(null);
      this.error.set(null); // a concurrent load may have failed meanwhile: the latest answer wins
    } catch (e) {
      if (isApiError(e) && e.status === 404) {
        this.session.set(null);
        this.suggestedFloat.set(e.extra<string | null>('suggested_float') ?? null);
      } else {
        // Not ours to sell in: drop any session kept from before, so nothing can still sell in it.
        if (isSessionOfOther(e)) this.session.set(null);
        this.error.set(e);
      }
    } finally {
      this.loading.set(false);
      this.loaded.set(true);
    }
  }

  /**
   * Frees the OPEN session of the register from its cashier without closing it (`cash.session.release`; whoever lacks it
   * is asked for the PIN of an admin). Works by register, since the caller may not see the session of someone else.
   */
  async release(): Promise<void> {
    const id = this.registerId();
    if (!id) return;
    const session = await firstValueFrom(
      this.overrides.run(
        (token): Observable<CashSession> =>
          this.api.post<CashSession>(`/registers/${id}/current-session/release`, null, {
            skipErrorToast: true,
            ...(token ? { overrideToken: token } : {}),
          }),
        { permission: 'cash.session.release', context: { register_id: id } },
      ),
    );
    this.error.set(null);
    this.set(session);
  }

  /** This user takes the released session and sells in it from now on. */
  async claim(): Promise<void> {
    const session = this.session();
    if (!session) return;
    this.set(
      await firstValueFrom(this.api.post<CashSession>(`/cash-sessions/${session.id}/claim`)),
    );
  }

  /** Used right after a mutation returned the new session state (open, start/cancel closing). */
  set(session: CashSession | null): void {
    this.session.set(session);
    this.loaded.set(true);
  }
}

/**
 * The 403 of `current-session` for a session opened by another cashier. A 403 that asks for a password change
 * (`PASSWORD_CHANGE_REQUIRED`, handled by the error interceptor) means something else.
 */
function isSessionOfOther(e: unknown): boolean {
  return (
    isApiError(e) &&
    e.status === 403 &&
    e.code === 'FORBIDDEN' &&
    e.problem.detail !== 'PASSWORD_CHANGE_REQUIRED'
  );
}
