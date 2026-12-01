// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { catchError, firstValueFrom, of } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { ConfirmService } from '@shared/ui/confirm.service';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { ApiKeyDialogComponent } from '../components/api-key-dialog.component';
import { ApiKeySecretDialogComponent } from '../components/api-key-secret-dialog.component';
import { ApiKeysApi } from '../data/api-keys.api';
import { AdminUser, PermissionInfo } from '../data/models';
import { ApiKey, CreatedApiKey } from '../data/platform.models';
import { RolesApi } from '../data/roles.api';
import { SecretOnce } from '../data/secret-once';
import { UsersApi } from '../data/users.api';

/** API-01: API keys. The full key is shown once after creation and never again. */
@Component({
  selector: 'app-api-keys-page',
  imports: [
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    DateTzPipe,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
    ApiKeyDialogComponent,
    ApiKeySecretDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.apiKeys.title' | transloco"
      [subtitle]="'admin.apiKeys.subtitle' | transloco"
    >
      <a
        pButton
        href="/api/v1/openapi.json"
        target="_blank"
        rel="noopener"
        severity="secondary"
        [outlined]="true"
        data-testid="api-docs-link"
      >
        <i class="pi pi-book" aria-hidden="true"></i>
        {{ 'admin.apiKeys.docs' | transloco }}
      </a>
      <p-button
        type="button"
        icon="pi pi-plus"
        [label]="'admin.apiKeys.create' | transloco"
        data-testid="api-key-create"
        (onClick)="open(null)"
      />
    </app-page-header>
    @if (error()) {
      <p-message severity="error" class="block" data-testid="api-keys-error">{{
        error()
      }}</p-message>
    }
    <div class="panel">
      <p-table
        [value]="items()"
        dataKey="id"
        styleClass="stack-table"
        [loading]="loading()"
        data-testid="api-keys-table"
      >
        <ng-template #header>
          <tr>
            <th scope="col">{{ 'admin.apiKeys.name' | transloco }}</th>
            <th scope="col">{{ 'admin.apiKeys.prefix' | transloco }}</th>
            <th scope="col">{{ 'admin.apiKeys.owner' | transloco }}</th>
            <th scope="col">{{ 'admin.apiKeys.scopes' | transloco }}</th>
            <th scope="col">{{ 'admin.apiKeys.lastUsed' | transloco }}</th>
            <th scope="col">{{ 'admin.apiKeys.expiry' | transloco }}</th>
            <th scope="col">{{ 'admin.common.statusLabel' | transloco }}</th>
            <th scope="col">
              <span class="sr-only">{{ 'common.actions' | transloco }}</span>
            </th>
          </tr>
        </ng-template>
        <ng-template #body let-k>
          <tr data-testid="api-key-row">
            <td [attr.data-label]="'admin.apiKeys.name' | transloco">{{ k.name }}</td>
            <td [attr.data-label]="'admin.apiKeys.prefix' | transloco">
              <code>{{ k.key_prefix }}…</code>
            </td>
            <td [attr.data-label]="'admin.apiKeys.owner' | transloco">
              {{ ownerName(k.user_id) }}
            </td>
            <td [attr.data-label]="'admin.apiKeys.scopes' | transloco">
              {{ k.scopes.length ? k.scopes.length : ('admin.apiKeys.allScopes' | transloco) }}
            </td>
            <td [attr.data-label]="'admin.apiKeys.lastUsed' | transloco">
              {{ k.last_used_at ? (k.last_used_at | dateTz) : '—' }}
            </td>
            <td [attr.data-label]="'admin.apiKeys.expiry' | transloco">
              {{ k.expires_at ? (k.expires_at | dateTz: 'date') : '—' }}
            </td>
            <td [attr.data-label]="'admin.common.statusLabel' | transloco">
              <app-status-tag
                [status]="k.revoked_at ? 'DISABLED' : 'ACTIVE'"
                [label]="
                  (k.revoked_at ? 'admin.apiKeys.revoked' : 'admin.apiKeys.active') | transloco
                "
              />
            </td>
            <td>
              <div class="row-actions">
                @if (!k.revoked_at) {
                  <p-button
                    icon="pi pi-pencil"
                    [text]="true"
                    severity="secondary"
                    [ariaLabel]="'common.edit' | transloco"
                    (onClick)="open(k)"
                  />
                  <p-button
                    icon="pi pi-ban"
                    [text]="true"
                    severity="danger"
                    [ariaLabel]="'admin.apiKeys.revoke' | transloco"
                    data-testid="api-key-revoke"
                    (onClick)="revoke(k)"
                  />
                }
              </div>
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (!loading()) {
                <app-empty-state icon="pi-key" [title]="'admin.apiKeys.empty' | transloco" />
              }
            </td></tr
        ></ng-template>
      </p-table>
    </div>
    <app-api-key-dialog
      [(visible)]="dialogOpen"
      [key]="editing()"
      [users]="users()"
      [permissionList]="permissions()"
      [canCreateAccount]="canCreateAccount()"
      (created)="onCreated($event)"
      (updated)="onUpdated($event)"
      (accountCreated)="onAccountCreated($event)"
      (stale)="reload()"
    />
    <app-api-key-secret-dialog [secret]="secretOnce.value()" (dismissed)="secretOnce.dismiss()" />
  `,
  styles: `
    .block {
      display: block;
      margin-bottom: 1rem;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class ApiKeysPage implements OnInit {
  private readonly api = inject(ApiKeysApi);
  private readonly usersApi = inject(UsersApi);
  private readonly rolesApi = inject(RolesApi);
  private readonly auth = inject(AuthStore);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  /** The one-time secret lives here only until the user dismisses the dialog. */
  protected readonly secretOnce = new SecretOnce();

  protected readonly items = signal<ApiKey[]>([]);
  protected readonly users = signal<AdminUser[]>([]);
  protected readonly permissions = signal<PermissionInfo[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<ApiKey | null>(null);
  protected readonly canCreateAccount = computed(() => this.auth.hasPermission('users.create'));

  ngOnInit(): void {
    void this.reload();
    void firstValueFrom(
      this.usersApi.list({ limit: 200 }).pipe(catchError(() => of({ data: [] as AdminUser[] }))),
    ).then((p) => this.users.set(p.data));
    void firstValueFrom(
      this.rolesApi.permissions().pipe(catchError(() => of([] as PermissionInfo[]))),
    ).then((p) => this.permissions.set(p));
  }

  protected ownerName(id: string): string {
    return this.users().find((u) => u.id === id)?.full_name ?? id.slice(0, 8);
  }

  protected open(k: ApiKey | null): void {
    this.editing.set(k);
    this.dialogOpen.set(true);
  }

  protected async reload(): Promise<void> {
    this.loading.set(true);
    try {
      this.items.set(await firstValueFrom(this.api.list()));
      this.error.set(null);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.loading.set(false);
    }
  }

  protected onCreated(c: CreatedApiKey): void {
    this.secretOnce.show(c.secret);
    this.items.update((cur) => [c.key, ...cur]);
  }

  protected onUpdated(k: ApiKey): void {
    this.items.update((cur) => cur.map((x) => (x.id === k.id ? k : x)));
    this.toast.add({
      severity: 'success',
      summary: this.i18n.translate('admin.common.saved'),
      life: 3000,
    });
  }

  protected onAccountCreated(u: AdminUser): void {
    this.users.update((cur) => [...cur, u]);
  }

  protected async revoke(k: ApiKey): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('admin.apiKeys.revokeConfirm', { name: k.name }),
      danger: true,
      acceptLabel: this.i18n.translate('admin.apiKeys.revoke'),
    });
    if (!ok) return;
    try {
      const r = await firstValueFrom(this.api.revoke(k.id));
      this.items.update((cur) => cur.map((x) => (x.id === r.id ? r : x)));
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }
}
