// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { catchError, debounceTime, distinctUntilChanged, firstValueFrom, of } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { UserCreateDialogComponent } from '../components/user-create-dialog.component';
import { UserDetailDialogComponent } from '../components/user-detail-dialog.component';
import { BranchesApi } from '../data/branches.api';
import { AdminUser, Branch, Role, UserStatus } from '../data/models';
import { RolesApi } from '../data/roles.api';
import { UsersStore } from '../state/users.store';

/** CFG-02: users list (cursor "load more"), search, status filter, create and detail dialogs. */
@Component({
  selector: 'app-users-page',
  imports: [
    FormsModule,
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    TableModule,
    DateTzPipe,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
    UserCreateDialogComponent,
    UserDetailDialogComponent,
  ],
  providers: [UsersStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.users.title' | transloco"
      [subtitle]="'admin.users.subtitle' | transloco"
    >
      @if (canCreate()) {
        <p-button
          icon="pi pi-user-plus"
          [label]="'admin.users.create' | transloco"
          data-testid="user-create"
          (onClick)="createOpen.set(true)"
        />
      }
    </app-page-header>

    <div class="toolbar">
      <span class="search">
        <i class="pi pi-search" aria-hidden="true"></i>
        <input
          pInputText
          type="search"
          [formControl]="search"
          [placeholder]="'admin.users.search' | transloco"
          [attr.aria-label]="'admin.users.search' | transloco"
          data-testid="user-search"
        />
      </span>
      <p-select
        [ngModel]="store.status()"
        (ngModelChange)="store.filterStatus($event)"
        [options]="statusOptions()"
        optionLabel="label"
        optionValue="value"
        [ariaLabel]="'admin.users.statusFilter' | transloco"
      />
    </div>

    @if (store.list.error()) {
      <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
    }

    <div class="panel">
      <p-table
        [value]="store.list.items()"
        [lazy]="true"
        [lazyLoadOnInit]="false"
        (onLazyLoad)="store.sort.apply($event)"
        dataKey="id"
        styleClass="stack-table"
        [loading]="store.list.loading() && !store.list.items().length"
      >
        <ng-template #header>
          <tr>
            <th pSortableColumn="username">
              {{ 'admin.users.username' | transloco }} <p-sort-icon field="username" />
            </th>
            <th pSortableColumn="full_name">
              {{ 'admin.users.fullName' | transloco }} <p-sort-icon field="full_name" />
            </th>
            <th>{{ 'admin.users.roles' | transloco }}</th>
            <th>{{ 'admin.users.statusLabel' | transloco }}</th>
            <th>{{ 'admin.users.lastLogin' | transloco }}</th>
            <th></th>
          </tr>
        </ng-template>
        <ng-template #body let-u>
          <tr [attr.data-testid]="'user-row-' + u.username">
            <td [attr.data-label]="'admin.users.username' | transloco">
              <code>{{ u.username }}</code>
            </td>
            <td [attr.data-label]="'admin.users.fullName' | transloco">{{ u.full_name }}</td>
            <td [attr.data-label]="'admin.users.roles' | transloco">{{ roleNames(u) }}</td>
            <td [attr.data-label]="'admin.users.statusLabel' | transloco">
              <app-status-tag
                [status]="u.status"
                [label]="'admin.users.status.' + u.status | transloco"
              />
            </td>
            <td [attr.data-label]="'admin.users.lastLogin' | transloco">
              {{ u.last_login_at ? (u.last_login_at | dateTz) : '—' }}
            </td>
            <td>
              <div class="row-actions">
                <p-button
                  icon="pi pi-pencil"
                  [text]="true"
                  severity="secondary"
                  [ariaLabel]="'common.edit' | transloco"
                  (onClick)="selected.set(u)"
                />
              </div>
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (store.list.empty()) {
                <app-empty-state icon="pi-users" [title]="'admin.users.empty' | transloco" />
              }
            </td></tr
        ></ng-template>
      </p-table>
      @if (store.list.hasMore()) {
        <div class="more">
          <p-button
            [label]="'common.loadMore' | transloco"
            severity="secondary"
            [outlined]="true"
            [loading]="store.list.loading()"
            (onClick)="store.list.loadMore()"
          />
        </div>
      }
    </div>

    <app-user-create-dialog
      [(visible)]="createOpen"
      [roles]="roles()"
      [branches]="branches()"
      (created)="store.upsert($event)"
    />
    <app-user-detail-dialog
      [(user)]="selected"
      [roles]="roles()"
      [branches]="branches()"
      (changed)="store.upsert($event)"
    />
  `,
  styles: `
    .search {
      position: relative;
      flex: 1;
      min-width: 12rem;
      max-width: 24rem;
    }
    .search i {
      position: absolute;
      left: 0.75rem;
      top: 50%;
      transform: translateY(-50%);
      color: var(--p-text-muted-color);
    }
    .search input {
      width: 100%;
      padding-left: 2.25rem;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 1rem;
    }
  `,
})
export class UsersPage implements OnInit {
  protected readonly store = inject(UsersStore);
  private readonly auth = inject(AuthStore);
  private readonly rolesApi = inject(RolesApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly i18n = inject(TranslocoService);
  private readonly lang = toSignal(this.i18n.langChanges$, {
    initialValue: this.i18n.getActiveLang(),
  });

  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly createOpen = signal(false);
  protected readonly selected = signal<AdminUser | null>(null);
  protected readonly roles = signal<Role[]>([]);
  protected readonly branches = signal<Branch[]>([]);
  protected readonly canCreate = computed(() => this.auth.hasPermission('users.create'));

  protected readonly statusOptions = computed(() => {
    this.lang();
    const values: (UserStatus | null)[] = [null, 'ACTIVE', 'LOCKED', 'DISABLED'];
    return values.map((value) => ({
      value,
      label: this.i18n.translate(`admin.users.status.${value ?? 'ALL'}`),
    }));
  });

  ngOnInit(): void {
    this.store.list.reset();
    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => this.store.search(q));
    // Roles/branches feed the role pickers; users without those permissions simply get empty pickers.
    if (this.auth.hasPermission('roles.read'))
      void firstValueFrom(this.rolesApi.list().pipe(catchError(() => of([] as Role[])))).then((r) =>
        this.roles.set(r),
      );
    if (this.auth.hasPermission('settings.branches.manage'))
      void firstValueFrom(
        this.branchesApi.branches().pipe(catchError(() => of([] as Branch[]))),
      ).then((b) => this.branches.set(b));
  }

  protected roleNames(u: AdminUser): string {
    return u.roles.map((r) => r.role_code).join(', ') || '—';
  }
}
