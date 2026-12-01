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
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { DividerModule } from 'primeng/divider';
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { Observable, firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors, applyCodeError } from '@shared/forms/form-error-mapper';
import { ConfirmService } from '@shared/ui/confirm.service';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { copyText } from '@shared/util/clipboard';
import { isTrivialPin } from '@shared/util/pin';
import { AdminUser, Branch, Role, RoleAssignmentInput } from '../data/models';
import { UsersApi } from '../data/users.api';
import { RoleAssignmentsComponent } from './role-assignments.component';

/** User detail (CFG-02): profile, roles, disable/enable, reset password/PIN, unlock. */
@Component({
  selector: 'app-user-detail-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    DividerModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    DateTzPipe,
    FieldErrorComponent,
    RoleAssignmentsComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [visible]="!!user()"
      (visibleChange)="!$event && close()"
      [modal]="true"
      [header]="user()?.full_name ?? ''"
      [style]="{ width: '42rem' }"
      [breakpoints]="breakpoints"
    >
      @if (user(); as u) {
        <div class="head">
          <code>{{ u.username }}</code>
          <app-status-tag
            [status]="u.status"
            [label]="'admin.users.status.' + u.status | transloco"
          />
          @if (u.must_change_password) {
            <small class="field-hint">{{ 'admin.users.mustChangeBadge' | transloco }}</small>
          }
          @if (u.has_pin) {
            <small class="field-hint"><i class="pi pi-key"></i> PIN</small>
          }
        </div>
        @if (u.last_login_at) {
          <small class="field-hint"
            >{{ 'admin.users.lastLogin' | transloco }}: {{ u.last_login_at | dateTz }}</small
          >
        }
        @if (error()) {
          <p-message severity="error" styleClass="msg" data-testid="user-detail-error">{{
            error()
          }}</p-message>
        }

        <p-fluid>
          <form [formGroup]="profile" (ngSubmit)="saveProfile()" class="form-stack" novalidate>
            <h3>{{ 'admin.users.profile' | transloco }}</h3>
            <div class="form-field">
              <label for="ud-fullname">{{ 'admin.users.fullName' | transloco }}</label>
              <input pInputText id="ud-fullname" formControlName="full_name" maxlength="200" />
              <app-field-error [control]="profile.controls.full_name" />
            </div>
            <div class="form-field">
              <label for="ud-email">{{ 'admin.users.email' | transloco }}</label>
              <input pInputText id="ud-email" type="email" formControlName="email" />
              <app-field-error [control]="profile.controls.email" />
            </div>
            @if (canUpdate()) {
              <div class="actions">
                <p-button
                  type="submit"
                  [label]="'common.save' | transloco"
                  [disabled]="profile.pristine"
                  [loading]="busy() === 'profile'"
                />
              </div>
            }
          </form>
        </p-fluid>

        <p-divider />
        <h3>{{ 'admin.users.roles' | transloco }}</h3>
        <app-role-assignments
          [(value)]="assignments"
          [roles]="roles()"
          [branches]="branches()"
          [disabled]="!canUpdate()"
        />
        @if (canUpdate()) {
          <div class="actions">
            <p-button
              type="button"
              [label]="'admin.users.saveRoles' | transloco"
              [disabled]="!rolesDirty()"
              [loading]="busy() === 'roles'"
              data-testid="save-roles"
              (onClick)="saveRoles()"
            />
          </div>
        }

        @if (canUpdate()) {
          <p-divider />
          <h3>{{ 'admin.users.security' | transloco }}</h3>
          <div class="action-grid">
            @if (u.status === 'LOCKED' || isLocked(u)) {
              <p-button
                type="button"
                icon="pi pi-lock-open"
                severity="warn"
                [label]="'admin.users.unlock' | transloco"
                [loading]="busy() === 'unlock'"
                (onClick)="unlock()"
              />
            }
            <p-button
              type="button"
              icon="pi pi-refresh"
              severity="secondary"
              [outlined]="true"
              [label]="'admin.users.resetPassword' | transloco"
              [loading]="busy() === 'password'"
              (onClick)="resetPassword()"
            />
            @if (u.status === 'DISABLED') {
              <p-button
                type="button"
                icon="pi pi-check-circle"
                severity="success"
                [label]="'admin.users.enable' | transloco"
                [loading]="busy() === 'enable'"
                (onClick)="toggleEnabled(true)"
              />
            } @else {
              <p-button
                type="button"
                icon="pi pi-ban"
                severity="danger"
                [outlined]="true"
                [label]="'admin.users.disable' | transloco"
                [loading]="busy() === 'disable'"
                (onClick)="toggleEnabled(false)"
              />
            }
          </div>
          @if (!u.is_service_account) {
            <div class="pin-row">
              <label for="ud-pin">{{ 'admin.users.newPin' | transloco }}</label>
              <div class="pin-controls">
                <input
                  pInputText
                  id="ud-pin"
                  [formControl]="pin"
                  inputmode="numeric"
                  maxlength="6"
                  autocomplete="off"
                />
                <p-button
                  type="button"
                  [label]="'admin.users.setPin' | transloco"
                  [disabled]="pin.invalid || !pin.value"
                  [loading]="busy() === 'pin'"
                  (onClick)="setPin(pin.value)"
                />
                @if (u.has_pin) {
                  <p-button
                    type="button"
                    severity="secondary"
                    [outlined]="true"
                    [label]="'admin.users.clearPin' | transloco"
                    (onClick)="setPin(null)"
                  />
                }
              </div>
              @if (trivial()) {
                <small class="warn">{{ 'admin.users.pinTrivial' | transloco }}</small>
              }
              <app-field-error [control]="pin" />
            </div>
          }
        }
      }
    </p-dialog>

    <p-dialog
      [visible]="!!temporaryPassword()"
      (visibleChange)="!$event && temporaryPassword.set(null)"
      [modal]="true"
      [closable]="true"
      [header]="'admin.users.temporaryPassword' | transloco"
      [style]="{ width: '30rem' }"
      [breakpoints]="breakpoints"
    >
      <p>{{ 'admin.users.temporaryPasswordHint' | transloco }}</p>
      <div class="temp">
        <code data-testid="temporary-password">{{ temporaryPassword() }}</code>
        <p-button
          type="button"
          icon="pi pi-copy"
          [label]="'common.copy' | transloco"
          (onClick)="copyTemp()"
        />
      </div>
    </p-dialog>
  `,
  styles: `
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.75rem;
      margin-bottom: 0.5rem;
    }
    h3 {
      margin: 0.5rem 0;
      font-size: 1rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
      margin-top: 0.75rem;
    }
    .action-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .pin-row {
      margin-top: 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }
    .pin-controls {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .pin-controls input {
      width: 8rem;
    }
    .warn {
      color: var(--app-warn-text);
    }
    .temp {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .temp code {
      font-size: 1.25rem;
      letter-spacing: 0.05em;
      word-break: break-all;
    }
    :host ::ng-deep .msg {
      margin: 0.5rem 0;
    }
  `,
})
export class UserDetailDialogComponent {
  private readonly api = inject(UsersApi);
  private readonly auth = inject(AuthStore);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);

  /** The user being shown (null = closed). Replaced by the parent when `changed` fires. */
  readonly user = model<AdminUser | null>(null);
  readonly roles = input<Role[]>([]);
  readonly branches = input<Branch[]>([]);
  readonly changed = output<AdminUser>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly temporaryPassword = signal<string | null>(null);
  protected readonly assignments = model<RoleAssignmentInput[]>([]);
  protected readonly canUpdate = computed(() => this.auth.hasPermission('users.update'));

  protected readonly profile = new FormGroup({
    full_name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.email] }),
  });
  protected readonly pin = new FormControl('', {
    nonNullable: true,
    validators: [Validators.pattern(/^(\d{4,6})?$/)],
  });
  private readonly pinValue = signal('');
  protected readonly trivial = computed(() => isTrivialPin(this.pinValue()));

  protected readonly rolesDirty = computed(() => {
    const u = this.user();
    if (!u) return false;
    const key = (l: readonly RoleAssignmentInput[]) =>
      l
        .filter((a) => a.role_id)
        .map((a) => `${a.role_id}|${a.branch_id ?? ''}`)
        .sort()
        .join(',');
    return (
      key(this.assignments()) !==
      key(u.roles.map((r) => ({ role_id: r.role_id, branch_id: r.branch_id })))
    );
  });

  constructor() {
    this.pin.valueChanges.subscribe((v) => this.pinValue.set(v));
    effect(() => {
      const u = this.user();
      if (!u) return;
      this.profile.reset({ full_name: u.full_name, email: u.email ?? '' });
      this.assignments.set(u.roles.map((r) => ({ role_id: r.role_id, branch_id: r.branch_id })));
      this.pin.reset('');
      this.error.set(null);
    });
  }

  protected close(): void {
    this.user.set(null);
  }

  protected isLocked(u: AdminUser): boolean {
    return !!u.locked_until && Date.parse(u.locked_until) > Date.now();
  }

  private apply(u: AdminUser): void {
    this.user.set(u);
    this.changed.emit(u);
  }

  /** Runs a mutation with busy/error handling. Version conflicts reload the user. */
  private async run(
    key: string,
    call: () => Observable<AdminUser>,
    successKey: string,
    form?: FormGroup,
  ): Promise<void> {
    this.busy.set(key);
    this.error.set(null);
    try {
      this.apply(await firstValueFrom(call()));
      this.toast.add({ severity: 'success', summary: this.i18n.translate(successKey), life: 3000 });
    } catch (e) {
      const id = this.user()?.id;
      if (isVersionConflict(e) && id) {
        this.apply(await firstValueFrom(this.api.get(id)));
        this.error.set(this.i18n.translate('admin.common.stale'));
      } else if (isApiError(e) && form) {
        const { mapped, unmapped } = applyApiErrors(form, e);
        const pinned = applyCodeError(form, e, { EMAIL_TAKEN: 'email' });
        if (unmapped.length || (!pinned && !mapped.length))
          this.error.set(apiErrorMessage(this.i18n, e));
      } else this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(null);
    }
  }

  protected saveProfile(): Promise<void> {
    const u = this.user();
    this.profile.markAllAsTouched();
    if (!u || this.profile.invalid) return Promise.resolve();
    const v = this.profile.getRawValue();
    const patch: { full_name?: string; email?: string } = {};
    if (v.full_name.trim() !== u.full_name) patch.full_name = v.full_name.trim();
    if (v.email.trim() !== (u.email ?? '')) patch.email = v.email.trim();
    if (!Object.keys(patch).length) return Promise.resolve();
    return this.run(
      'profile',
      () => this.api.update(u.id, patch, u.version),
      'admin.common.saved',
      this.profile,
    );
  }

  protected saveRoles(): Promise<void> {
    const u = this.user();
    if (!u) return Promise.resolve();
    const roles = this.assignments().filter((a) => a.role_id);
    return this.run('roles', () => this.api.setRoles(u.id, roles, u.version), 'admin.common.saved');
  }

  protected async toggleEnabled(enable: boolean): Promise<void> {
    const u = this.user();
    if (!u) return;
    if (!enable) {
      const ok = await this.confirm.ask({
        message: this.i18n.translate('admin.users.disableConfirm', { name: u.full_name }),
        danger: true,
      });
      if (!ok) return;
    }
    await this.run(
      enable ? 'enable' : 'disable',
      () => (enable ? this.api.enable(u.id) : this.api.disable(u.id)),
      enable ? 'admin.users.enabled' : 'admin.users.disabled',
    );
  }

  protected unlock(): Promise<void> {
    const u = this.user();
    return u
      ? this.run('unlock', () => this.api.unlock(u.id), 'admin.users.unlocked')
      : Promise.resolve();
  }

  protected setPin(pin: string | null): Promise<void> {
    const u = this.user();
    if (!u) return Promise.resolve();
    return this.run(
      'pin',
      () => this.api.resetPin(u.id, pin),
      pin ? 'admin.users.pinSet' : 'admin.users.pinCleared',
      undefined,
    ).then(() => this.pin.reset(''));
  }

  protected async resetPassword(): Promise<void> {
    const u = this.user();
    if (!u) return;
    const ok = await this.confirm.ask({
      message: this.i18n.translate('admin.users.resetPasswordConfirm', { name: u.full_name }),
      danger: true,
    });
    if (!ok) return;
    this.busy.set('password');
    this.error.set(null);
    try {
      const r = await firstValueFrom(this.api.resetPassword(u.id));
      this.temporaryPassword.set(r.temporary_password);
      this.apply(await firstValueFrom(this.api.get(u.id)));
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(null);
    }
  }

  protected async copyTemp(): Promise<void> {
    const t = this.temporaryPassword();
    if (t && (await copyText(t)))
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('common.copied'),
        life: 2000,
      });
  }
}
