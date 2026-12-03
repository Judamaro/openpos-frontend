// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject, signal } from '@angular/core';
import { CursorList } from '@shared/state/cursor-list';
import { ListSort } from '@shared/state/list-sort';
import { UsersApi } from '../data/users.api';
import { AdminUser, UserStatus } from '../data/models';

/** List state of the users page: search + status filter over a cursor list. Provide at component level. */
@Injectable()
export class UsersStore {
  private readonly api = inject(UsersApi);

  readonly q = signal('');
  readonly status = signal<UserStatus | null>(null);
  readonly list = new CursorList<AdminUser>((cursor) =>
    this.api.list({
      q: this.q().trim() || undefined,
      status: this.status(),
      cursor,
      sort: this.sort.param(),
    }),
  );
  readonly sort = new ListSort(['username', 'full_name', 'created_at'], () => this.list.reset());

  search(q: string): void {
    this.q.set(q);
    this.list.reset();
  }

  filterStatus(status: UserStatus | null): void {
    this.status.set(status);
    this.list.reset();
  }

  /**
   * Inserts a freshly created user at the top, or refreshes the row after an edit. With a column sort chosen the
   * server decides where it goes, so the list is reloaded.
   */
  upsert(user: AdminUser): void {
    if (this.sort.param()) {
      this.list.reset();
      return;
    }
    const exists = this.list.items().some((u) => u.id === user.id);
    if (exists) this.list.replace((u) => u.id === user.id, user);
    else this.list.items.update((l) => [user, ...l]);
  }
}
