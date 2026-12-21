// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '@core/api/api-client';

/** Fallback copy of backend `PermissionCodes.Sensitive` (used when `GET /permissions` is not readable: no `roles.read`). */
export const FALLBACK_SENSITIVE_PERMISSIONS: ReadonlySet<string> = new Set([
  'catalog.prices.update',
  'inventory.adjust',
  'inventory.adjust.approve',
  'inventory.count.approve',
  'sales.price.override',
  'sales.discount.apply_above_limit',
  'sales.line.remove_after_print',
  'sales.void',
  'sales.void.closed_session',
  'cash.session.release',
  'cash.movement.approve',
  'cash.difference.approve',
  'customers.delete',
  'customers.credit.manage',
  'purchasing.receipts.over_receive',
  'reports.margin.read',
  'reports.export',
  'integrations.api_keys.manage',
  'plugins.manage',
  'audit.export',
  'system.backups.manage',
  'system.keys.manage',
  'system.data.export_all',
]);

interface PermissionItem {
  code: string;
  is_sensitive: boolean;
}

/** Cached `GET /permissions` catalog; answers "is this permission sensitive (override-able)?". */
@Injectable({ providedIn: 'root' })
export class PermissionCatalog {
  private readonly api = inject(ApiClient);
  private sensitive: Promise<ReadonlySet<string>> | null = null;

  isSensitive(code: string): Promise<boolean> {
    this.sensitive ??= firstValueFrom(
      this.api.get<PermissionItem[] | { data: PermissionItem[] }>('/permissions', {
        skipErrorToast: true,
      }),
    )
      .then((r) => {
        const list = Array.isArray(r) ? r : r.data;
        return new Set(
          list.filter((p) => p.is_sensitive).map((p) => p.code),
        ) as ReadonlySet<string>;
      })
      .catch(() => FALLBACK_SENSITIVE_PERMISSIONS);
    return this.sensitive.then((s) => s.has(code));
  }
}
