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
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors, applyCodeError } from '@shared/forms/form-error-mapper';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { copyText } from '@shared/util/clipboard';
import { generatePassword } from '@shared/util/password';
import { isTrivialPin } from '@shared/util/pin';
import { Branch, AdminUser, Role, RoleAssignmentInput } from '../data/models';
import { UsersApi } from '../data/users.api';
import { RoleAssignmentsComponent } from './role-assignments.component';

/** Create-user dialog (CFG-02): credentials, optional PIN, roles with optional branch scope. */
@Component({
  selector: 'app-user-create-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    ToggleSwitchModule,
    FieldErrorComponent,
    RoleAssignmentsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="'admin.users.create' | transloco"
      [style]="{ width: '38rem' }"
      [breakpoints]="breakpoints"
      (onHide)="reset()"
    >
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="user-create-error">{{ error() }}</p-message>
          }
          <div class="form-field">
            <label for="cu-username">{{ 'admin.users.username' | transloco }}</label>
            <input
              pInputText
              id="cu-username"
              formControlName="username"
              maxlength="64"
              autocomplete="off"
              autocapitalize="none"
              spellcheck="false"
              data-testid="user-username"
              (input)="lower()"
            />
            <app-field-error [control]="form.controls.username" />
          </div>
          <div class="form-field">
            <label for="cu-fullname">{{ 'admin.users.fullName' | transloco }}</label>
            <input
              pInputText
              id="cu-fullname"
              formControlName="full_name"
              maxlength="200"
              data-testid="user-fullname"
            />
            <app-field-error [control]="form.controls.full_name" />
          </div>
          <div class="form-field">
            <label for="cu-email">{{ 'admin.users.email' | transloco }}</label>
            <input pInputText id="cu-email" type="email" formControlName="email" />
            <app-field-error [control]="form.controls.email" />
          </div>
          <div class="form-field">
            <label for="cu-password">{{ 'admin.users.password' | transloco }}</label>
            <div class="pwd">
              <input
                pInputText
                id="cu-password"
                [type]="showPassword() ? 'text' : 'password'"
                formControlName="password"
                autocomplete="new-password"
                data-testid="user-password"
              />
              <p-button
                type="button"
                icon="pi pi-eye"
                severity="secondary"
                [outlined]="true"
                [ariaLabel]="'admin.users.togglePassword' | transloco"
                (onClick)="showPassword.set(!showPassword())"
              />
              <p-button
                type="button"
                icon="pi pi-bolt"
                severity="secondary"
                [outlined]="true"
                [label]="'admin.users.generate' | transloco"
                (onClick)="generate()"
              />
              @if (form.controls.password.value) {
                <p-button
                  type="button"
                  icon="pi pi-copy"
                  severity="secondary"
                  [outlined]="true"
                  [ariaLabel]="'common.copy' | transloco"
                  (onClick)="copy()"
                />
              }
            </div>
            <small class="field-hint">{{ 'admin.users.passwordHint' | transloco }}</small>
            <app-field-error [control]="form.controls.password" />
          </div>
          <div class="form-field">
            <label for="cu-pin">{{ 'admin.users.pin' | transloco }}</label>
            <input
              pInputText
              id="cu-pin"
              formControlName="pin"
              inputmode="numeric"
              maxlength="6"
              autocomplete="off"
              data-testid="user-pin"
            />
            <small class="field-hint">{{ 'admin.users.pinHint' | transloco }}</small>
            @if (trivialPin()) {
              <p-message severity="warn" data-testid="pin-trivial">{{
                'admin.users.pinTrivial' | transloco
              }}</p-message>
            }
            <app-field-error [control]="form.controls.pin" />
          </div>
          <div class="switch-row">
            <p-toggleswitch inputId="cu-mustchange" formControlName="must_change_password" />
            <label for="cu-mustchange">{{ 'admin.users.mustChange' | transloco }}</label>
          </div>
          <div class="form-field">
            <span class="label">{{ 'admin.users.roles' | transloco }}</span>
            @if (!roles().length) {
              <small class="field-hint">{{ 'admin.users.rolesUnavailable' | transloco }}</small>
            }
            <app-role-assignments
              [(value)]="assignments"
              [roles]="roles()"
              [branches]="branches()"
            />
          </div>
          <div class="actions">
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              (onClick)="visible.set(false)"
            />
            <p-button
              type="submit"
              [label]="'common.create' | transloco"
              [loading]="busy()"
              data-testid="user-create-submit"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .pwd {
      display: flex;
      gap: 0.5rem;
    }
    .pwd input {
      flex: 1;
      min-width: 0;
    }
    .switch-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .label {
      font-weight: 500;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class UserCreateDialogComponent {
  private readonly api = inject(UsersApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly roles = input<Role[]>([]);
  readonly branches = input<Branch[]>([]);
  readonly created = output<AdminUser>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly showPassword = signal(false);
  protected readonly assignments = model<RoleAssignmentInput[]>([]);

  protected readonly form = new FormGroup({
    username: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(64)],
    }),
    full_name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    pin: new FormControl('', {
      nonNullable: true,
      validators: [Validators.pattern(/^(\d{4,6})?$/)],
    }),
    must_change_password: new FormControl(true, { nonNullable: true }),
  });

  private readonly pin = signal('');
  protected readonly trivialPin = computed(() => isTrivialPin(this.pin()));

  constructor() {
    this.form.controls.pin.valueChanges.subscribe((v) => this.pin.set(v));
    // Reset the form each time the dialog opens.
    effect(() => {
      if (this.visible()) this.reset();
    });
  }

  protected lower(): void {
    const c = this.form.controls.username;
    const v = c.value.toLowerCase().replace(/\s/g, '');
    if (v !== c.value) c.setValue(v);
  }

  protected generate(): void {
    this.form.controls.password.setValue(generatePassword());
    this.form.controls.password.markAsDirty();
    this.showPassword.set(true);
  }

  protected async copy(): Promise<void> {
    if (await copyText(this.form.controls.password.value))
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('common.copied'),
        life: 2000,
      });
  }

  protected reset(): void {
    this.form.reset({ must_change_password: true });
    this.assignments.set([]);
    this.error.set(null);
    this.showPassword.set(false);
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    const roles = this.assignments().filter((a) => a.role_id);
    this.busy.set(true);
    this.error.set(null);
    try {
      const user = await firstValueFrom(
        this.api.create({
          username: v.username.trim().toLowerCase(),
          full_name: v.full_name.trim(),
          email: v.email.trim() || null,
          password: v.password,
          pin: v.pin || null,
          must_change_password: v.must_change_password,
          roles,
        }),
      );
      this.toast.add({ severity: 'success', summary: this.i18n.translate('admin.users.created') });
      this.created.emit(user);
      this.visible.set(false);
    } catch (e) {
      if (isApiError(e)) {
        const { mapped, unmapped } = applyApiErrors(this.form, e);
        const pinned = applyCodeError(this.form, e, {
          USERNAME_TAKEN: 'username',
          PASSWORD_TOO_SHORT: 'password',
          PASSWORD_COMPROMISED: 'password',
          PASSWORD_CONTAINS_USERNAME: 'password',
        });
        if (unmapped.length || (!pinned && !mapped.length))
          this.error.set(apiErrorMessage(this.i18n, e));
      } else this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }
}
