// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, computed, inject, signal } from '@angular/core';
import { Subscription, finalize } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { AuthStore } from '@core/auth/auth.store';

export interface BranchOption {
  id: string;
  code: string;
  name: string;
  status?: string;
}

/**
 * Branch the branch-scoped screens (stock, adjustments, alerts...) operate on. Defaults to the user's branch;
 * users with `settings.branches.manage` can pick another one (`<app-branch-select />`).
 * Screens re-query with `effect(() => scope.branchId())`.
 */
@Injectable({ providedIn: 'root' })
export class BranchScope {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);

  private readonly chosen = signal<string | null>(null);
  readonly branches = signal<BranchOption[]>([]);
  /** A load succeeded once: `ensureLoaded()` no longer loads (it retries while none has). */
  private initialized = false;
  /** A load was ever started: later branch changes refresh the list, even after a failed load (lazy until then). */
  private requested = false;
  private request: Subscription | null = null;

  /** Effective branch: the chosen one, else the user's. `null` lets the backend default to the token's branch. */
  readonly branchId = computed(() => this.chosen() ?? this.auth.branchId());
  readonly canChoose = computed(
    () => this.auth.hasPermission('settings.branches.manage') && this.branches().length > 1,
  );

  select(id: string | null): void {
    this.chosen.set(id && id !== this.auth.branchId() ? id : null);
  }

  /**
   * Branches were created, renamed or (de)activated: load the list again if a load was ever started, whether it
   * succeeded, failed or is still in flight (it may predate the change; the new load cancels it).
   */
  invalidate(): void {
    if (this.requested) this.load();
  }

  /** Loads the branch list once (only for users allowed to see more than their own branch). */
  ensureLoaded(): void {
    if (this.initialized || this.request) return;
    this.load();
  }

  /** The latest load wins: a new one cancels the request still in flight. */
  private load(): void {
    if (!this.auth.hasPermission('settings.branches.manage')) return;
    this.requested = true;
    this.request?.unsubscribe();
    this.request = this.api
      .get<{ data: BranchOption[] }>('/branches', { skipErrorToast: true })
      .pipe(finalize(() => (this.request = null)))
      .subscribe({
        next: (r) => {
          this.initialized = true;
          const active = r.data.filter((b) => (b.status ?? 'ACTIVE') === 'ACTIVE');
          // A chosen branch that is no longer active stays listed, so the selector keeps showing the branch the
          // screens operate on; nothing switches the target behind the operator's back.
          const chosen = r.data.find((b) => b.id === this.chosen());
          this.branches.set(chosen && !active.includes(chosen) ? [...active, chosen] : active);
        },
        // The selector keeps its last list; the next branch change retries, and so does the next entry to a
        // branch-scoped screen while no load has succeeded.
        error: () => undefined,
      });
  }
}
