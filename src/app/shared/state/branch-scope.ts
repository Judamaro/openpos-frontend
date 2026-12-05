// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, computed, inject, signal } from '@angular/core';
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
  private loaded = false;

  /** Effective branch: the chosen one, else the user's. `null` lets the backend default to the token's branch. */
  readonly branchId = computed(() => this.chosen() ?? this.auth.branchId());
  readonly canChoose = computed(
    () => this.auth.hasPermission('settings.branches.manage') && this.branches().length > 1,
  );

  select(id: string | null): void {
    this.chosen.set(id && id !== this.auth.branchId() ? id : null);
  }

  /** Branches were created, renamed or (de)activated: load the list again. */
  invalidate(): void {
    if (!this.loaded) return;
    this.loaded = false;
    this.ensureLoaded();
  }

  /** Loads the branch list once (only for users allowed to see more than their own branch). */
  ensureLoaded(): void {
    if (this.loaded || !this.auth.hasPermission('settings.branches.manage')) return;
    this.loaded = true;
    this.api.get<{ data: BranchOption[] }>('/branches', { skipErrorToast: true }).subscribe({
      next: (r) => this.branches.set(r.data.filter((b) => (b.status ?? 'ACTIVE') === 'ACTIVE')),
      error: () => (this.loaded = false),
    });
  }
}
