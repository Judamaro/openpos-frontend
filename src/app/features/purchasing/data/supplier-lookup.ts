// SPDX-License-Identifier: AGPL-3.0-or-later
import { computed, signal } from '@angular/core';
import { loadAllPages } from '@core/api/pagination';
import { Supplier } from './models';
import { SuppliersApi } from './suppliers.api';

/**
 * Every supplier, read once per screen (a bounded list): names for orders and receipts, which carry only the id,
 * and the active ones a new document can use.
 */
export class SupplierLookup {
  readonly all = signal<Supplier[]>([]);
  readonly loaded = signal(false);
  readonly error = signal(false);
  readonly active = computed(() => this.all().filter((s) => s.status === 'ACTIVE'));
  private readonly byId = computed(() => new Map(this.all().map((s) => [s.id, s])));

  constructor(private readonly api: SuppliersApi) {}

  async load(): Promise<void> {
    this.error.set(false);
    try {
      this.all.set(await loadAllPages((cursor) => this.api.list({ cursor, limit: 200 })));
      this.loaded.set(true);
    } catch {
      this.error.set(true);
    }
  }

  get(id: string | null | undefined): Supplier | undefined {
    return id ? this.byId().get(id) : undefined;
  }

  /** The supplier's name, or "" while unknown. */
  name(id: string | null | undefined): string {
    return this.get(id)?.name ?? '';
  }

  /**
   * Options of a supplier select: the active suppliers, plus `keep` (the one a document already has) when it is
   * inactive, so the select still shows it.
   */
  options(keep: string | null = null): Supplier[] {
    const active = this.active();
    const kept = this.get(keep);
    return kept && kept.status !== 'ACTIVE' ? [...active, kept] : active;
  }
}
