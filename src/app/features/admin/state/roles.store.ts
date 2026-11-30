// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PermissionInfo, Role } from '../data/models';
import { RolesApi } from '../data/roles.api';

/** Roles + permission catalog of the roles page. Provide at component level. */
@Injectable()
export class RolesStore {
  private readonly api = inject(RolesApi);
  readonly roles = signal<Role[]>([]);
  readonly catalog = signal<PermissionInfo[]>([]);
  readonly loading = signal(false);
  readonly failed = signal(false);

  async load(): Promise<void> {
    this.loading.set(true);
    this.failed.set(false);
    try {
      const [roles, catalog] = await Promise.all([
        firstValueFrom(this.api.list()),
        this.catalog().length
          ? Promise.resolve(this.catalog())
          : firstValueFrom(this.api.permissions()),
      ]);
      this.roles.set(roles);
      this.catalog.set(catalog);
    } catch {
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
