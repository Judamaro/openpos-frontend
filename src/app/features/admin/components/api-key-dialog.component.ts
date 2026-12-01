// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { MultiSelectModule } from 'primeng/multiselect';
import { SelectModule } from 'primeng/select';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { zonedDayStartIso } from '@shared/util/zoned-time';
import { ApiKeysApi } from '../data/api-keys.api';
import { AdminUser, PermissionInfo } from '../data/models';
import { ApiKey, CreateApiKeyBody, CreatedApiKey, UpdateApiKeyBody } from '../data/platform.models';
import { UsersApi } from '../data/users.api';

/** Expiry day (business timezone) -> ISO instant at the END of that day; null when empty. */
export function expiryIso(day: string | null, timeZone: string): string | null {
  if (!day) return null;
  const next = zonedDayStartIso(day, timeZone, 1);
  return next ? new Date(new Date(next).getTime() - 1000).toISOString() : null;
}

/** API-01: create (owner service account, scopes, expiry) or edit (name, scopes, expiry) an API key. */
@Component({
  selector: 'app-api-key-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    MultiSelectModule,
    SelectModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [closable]="!busy()"
      [header]="(key() ? 'admin.apiKeys.edit' : 'admin.apiKeys.create') | transloco"
      [style]="{ width: '40rem' }"
      [breakpoints]="breakpoints"
      data-testid="api-key-dialog"
    >
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="api-key-error">{{ error() }}</p-message>
          }
          <div class="form-field">
            <label for="ak-name">{{ 'admin.apiKeys.name' | transloco }}</label>
            <input
              pInputText
              id="ak-name"
              formControlName="name"
              maxlength="100"
              data-testid="api-key-name"
            />
            <app-field-error [control]="form.controls.name" />
          </div>
          @if (!key()) {
            <div class="form-field">
              <label for="ak-owner">{{ 'admin.apiKeys.owner' | transloco }}</label>
              <p-select
                inputId="ak-owner"
                formControlName="user_id"
                [options]="serviceAccounts()"
                optionLabel="full_name"
                optionValue="id"
                [filter]="true"
                [placeholder]="'admin.apiKeys.ownerPlaceholder' | transloco"
                appendTo="body"
                data-testid="api-key-owner"
              />
              <small class="field-hint">{{ 'admin.apiKeys.ownerHint' | transloco }}</small>
              <app-field-error [control]="form.controls.user_id" />
              @if (canCreateAccount()) {
                <div class="inline-create">
                  <input
                    pInputText
                    class="inline-create__input"
                    [attr.aria-label]="'admin.apiKeys.newAccountName' | transloco"
                    [placeholder]="'admin.apiKeys.newAccountName' | transloco"
                    [value]="newAccount()"
                    (input)="newAccount.set($any($event.target).value)"
                    data-testid="api-key-new-account"
                  />
                  <p-button
                    type="button"
                    severity="secondary"
                    [outlined]="true"
                    icon="pi pi-user-plus"
                    [label]="'admin.apiKeys.createAccount' | transloco"
                    [disabled]="!newAccount().trim() || busy()"
                    (onClick)="createAccount()"
                  />
                </div>
              }
            </div>
          }
          <div class="form-field">
            <label for="ak-scopes">{{ 'admin.apiKeys.scopes' | transloco }}</label>
            <p-multiselect
              inputId="ak-scopes"
              formControlName="scopes"
              [options]="permissions()"
              optionLabel="code"
              optionValue="code"
              [group]="true"
              optionGroupLabel="label"
              optionGroupChildren="items"
              [filter]="true"
              display="comma"
              [maxSelectedLabels]="4"
              [placeholder]="'admin.apiKeys.scopesPlaceholder' | transloco"
              appendTo="body"
              data-testid="api-key-scopes"
            />
            <small class="field-hint">{{ 'admin.apiKeys.scopesHint' | transloco }}</small>
          </div>
          <div class="form-field">
            <label for="ak-expiry">{{ 'admin.apiKeys.expiry' | transloco }}</label>
            <input pInputText id="ak-expiry" type="date" formControlName="expires_day" />
            <small class="field-hint">{{ 'admin.apiKeys.expiryHint' | transloco }}</small>
            <app-field-error [control]="form.controls.expires_day" />
          </div>
          <div class="actions">
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              [disabled]="busy()"
              (onClick)="visible.set(false)"
            />
            <p-button
              type="submit"
              [label]="(key() ? 'common.save' : 'common.create') | transloco"
              [loading]="busy()"
              data-testid="api-key-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
    .inline-create {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 0.25rem;
    }
    .inline-create__input {
      flex: 1 1 10rem;
    }
  `,
})
export class ApiKeyDialogComponent {
  private readonly api = inject(ApiKeysApi);
  private readonly usersApi = inject(UsersApi);
  private readonly i18n = inject(TranslocoService);
  private readonly settings = inject(BusinessSettingsStore);

  readonly visible = model(false);
  /** The key being edited; null = create. */
  readonly key = input<ApiKey | null>(null);
  readonly users = input<AdminUser[]>([]);
  readonly permissionList = input<PermissionInfo[]>([]);
  readonly canCreateAccount = input(false);
  readonly created = output<CreatedApiKey>();
  readonly updated = output<ApiKey>();
  readonly accountCreated = output<AdminUser>();
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly newAccount = signal('');
  protected readonly serviceAccounts = computed(() =>
    this.users().filter((u) => u.is_service_account),
  );
  protected readonly permissions = computed(() => {
    const byModule = new Map<string, PermissionInfo[]>();
    for (const p of this.permissionList()) {
      byModule.set(p.module, [...(byModule.get(p.module) ?? []), p]);
    }
    return [...byModule.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, items]) => ({ label, items }));
  });

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    user_id: new FormControl<string | null>(null),
    scopes: new FormControl<string[]>([], { nonNullable: true }),
    expires_day: new FormControl<string | null>(null),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      const k = this.key();
      untracked(() => {
        this.error.set(null);
        this.newAccount.set('');
        this.form.reset({
          name: k?.name ?? '',
          user_id: null,
          scopes: k?.scopes ?? [],
          expires_day: k?.expires_at ? k.expires_at.slice(0, 10) : null,
        });
        this.form.controls.user_id.setValidators(k ? [] : [Validators.required]);
        this.form.controls.user_id.updateValueAndValidity();
      });
    });
  }

  protected async createAccount(): Promise<void> {
    const name = this.newAccount().trim();
    if (!name || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const username = `svc-${name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}`.slice(0, 50);
      const u = await firstValueFrom(
        this.usersApi.create({ username, full_name: name, is_service_account: true }),
      );
      this.accountCreated.emit(u);
      this.form.controls.user_id.setValue(u.id);
      this.newAccount.set('');
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    const tz = this.settings.timezone();
    const expiresAt = expiryIso(v.expires_day, tz);
    if (v.expires_day && (!expiresAt || new Date(expiresAt).getTime() <= Date.now())) {
      this.form.controls.expires_day.setErrors({
        server: this.i18n.translate('admin.apiKeys.expiryPast'),
      });
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const existing = this.key();
      if (existing) {
        const body: UpdateApiKeyBody = { name: v.name.trim(), scopes: v.scopes };
        if (expiresAt) body.expires_at = expiresAt;
        else if (existing.expires_at) body.clear_expiry = true;
        this.updated.emit(
          await firstValueFrom(this.api.update(existing.id, body, existing.version)),
        );
      } else {
        const body: CreateApiKeyBody = {
          name: v.name.trim(),
          user_id: v.user_id!,
          scopes: v.scopes,
          expires_at: expiresAt,
        };
        this.created.emit(await firstValueFrom(this.api.create(body)));
      }
      this.visible.set(false);
    } catch (e) {
      if (isVersionConflict(e)) {
        this.error.set(this.i18n.translate('admin.common.stale'));
        this.stale.emit();
      } else if (isApiError(e)) {
        const { unmapped } = applyApiErrors(this.form, e);
        if (unmapped.length || !e.fieldErrors.length) this.error.set(apiErrorMessage(this.i18n, e));
      } else this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }
}
