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
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors, applyCodeError } from '@shared/forms/form-error-mapper';
import { ConfirmService } from '@shared/ui/confirm.service';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { PermissionInfo, Role, RoleLimits, UpdateRoleRequest } from '../data/models';
import { selectedCodes } from '../data/permission-matrix';
import { RolesApi } from '../data/roles.api';
import { PermissionMatrixComponent } from './permission-matrix.component';

const sameLimits = (a: RoleLimits, b: RoleLimits): boolean =>
  (a.max_discount_percent === null ? null : Number(a.max_discount_percent)) ===
    (b.max_discount_percent === null ? null : Number(b.max_discount_percent)) &&
  (a.max_void_amount === null ? null : Number(a.max_void_amount)) ===
    (b.max_void_amount === null ? null : Number(b.max_void_amount));

/** Role editor (CFG-02): name, limits, permission matrix; create (optionally cloning) / edit / delete. */
@Component({
  selector: 'app-role-editor-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    FieldErrorComponent,
    MoneyInputComponent,
    PermissionMatrixComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="(role() ? 'admin.roles.edit' : 'admin.roles.create') | transloco"
      [style]="{ width: '60rem' }"
      [breakpoints]="breakpoints"
      [maximizable]="true"
    >
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="role-error">{{ error() }}</p-message>
          }
          @if (isAdmin()) {
            <p-message severity="info" data-testid="role-admin-note">{{
              'admin.roles.adminImmutable' | transloco
            }}</p-message>
          }
          <div class="form-grid">
            @if (!role()) {
              <div class="form-field">
                <label for="r-code">{{ 'admin.roles.code' | transloco }}</label>
                <input
                  pInputText
                  id="r-code"
                  formControlName="code"
                  maxlength="64"
                  autocomplete="off"
                  data-testid="role-code"
                  (input)="lowerCode()"
                />
                <app-field-error [control]="form.controls.code" />
              </div>
            }
            <div class="form-field">
              <label for="r-name">{{ 'admin.roles.name' | transloco }}</label>
              <input
                pInputText
                id="r-name"
                formControlName="name"
                maxlength="100"
                data-testid="role-name"
              />
              <app-field-error [control]="form.controls.name" />
            </div>
            @if (!role()) {
              <div class="form-field">
                <label for="r-clone">{{ 'admin.roles.cloneFrom' | transloco }}</label>
                <p-select
                  inputId="r-clone"
                  formControlName="clone_from"
                  [options]="roles()"
                  optionLabel="name"
                  optionValue="id"
                  [showClear]="true"
                  [placeholder]="'admin.roles.cloneNone' | transloco"
                  appendTo="body"
                />
              </div>
            }
            <div class="form-field">
              <label for="r-discount">{{ 'admin.roles.maxDiscount' | transloco }}</label>
              <p-inputnumber
                inputId="r-discount"
                formControlName="max_discount_percent"
                [min]="0"
                [max]="100"
                [maxFractionDigits]="2"
                suffix=" %"
                [placeholder]="'admin.roles.unlimited' | transloco"
              />
              <small class="field-hint">{{ 'admin.roles.unlimitedHint' | transloco }}</small>
            </div>
            <div class="form-field">
              <label for="r-void">{{ 'admin.roles.maxVoid' | transloco }}</label>
              <app-money-input
                inputId="r-void"
                formControlName="max_void_amount"
                [placeholder]="'admin.roles.unlimited' | transloco"
              />
              <small class="field-hint">{{ 'admin.roles.unlimitedHint' | transloco }}</small>
            </div>
          </div>

          @if (cloning()) {
            <p-message severity="info">{{ 'admin.roles.cloneNote' | transloco }}</p-message>
          } @else {
            <h3>{{ 'admin.roles.permissions' | transloco }}</h3>
            <app-permission-matrix
              [catalog]="catalog()"
              [(selected)]="selected"
              [readonly]="readonly()"
            />
          }

          <div class="actions">
            @if (role() && canDelete()) {
              <p-button
                type="button"
                icon="pi pi-trash"
                severity="danger"
                [outlined]="true"
                [label]="'common.delete' | transloco"
                [loading]="busy() === 'delete'"
                data-testid="role-delete"
                (onClick)="remove()"
              />
            }
            <span class="spacer"></span>
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.close' | transloco"
              (onClick)="visible.set(false)"
            />
            @if (!readonly()) {
              <p-button
                type="submit"
                [label]="'common.save' | transloco"
                [loading]="busy() === 'save'"
                data-testid="role-save"
              />
            }
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    h3 {
      margin: 0.5rem 0 0;
      font-size: 1rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class RoleEditorDialogComponent {
  private readonly api = inject(RolesApi);
  private readonly auth = inject(AuthStore);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);

  readonly visible = model(false);
  /** Role being edited; null = create. */
  readonly role = input<Role | null>(null);
  readonly roles = input<Role[]>([]);
  readonly catalog = input<PermissionInfo[]>([]);
  readonly saved = output<Role>();
  readonly deleted = output<string>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal<'save' | 'delete' | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly selected = signal<ReadonlySet<string>>(new Set());

  protected readonly isAdmin = computed(() => this.role()?.code === 'admin');
  protected readonly readonly = computed(
    () => this.isAdmin() || !this.auth.hasPermission('roles.manage'),
  );
  protected readonly canDelete = computed(
    () => !!this.role() && !this.role()!.is_system && this.auth.hasPermission('roles.manage'),
  );

  protected readonly form = new FormGroup({
    code: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    clone_from: new FormControl<string | null>(null),
    max_discount_percent: new FormControl<number | null>(null),
    max_void_amount: new FormControl<string | null>(null),
  });
  private readonly cloneId = signal<string | null>(null);
  protected readonly cloning = computed(() => !this.role() && !!this.cloneId());

  constructor() {
    this.form.controls.clone_from.valueChanges.subscribe((id) => {
      this.cloneId.set(id);
      const src = this.roles().find((r) => r.id === id);
      if (src) {
        this.form.patchValue({
          max_discount_percent:
            src.limits.max_discount_percent === null
              ? null
              : Number(src.limits.max_discount_percent),
          max_void_amount: src.limits.max_void_amount,
        });
        this.selected.set(new Set(src.permissions));
      }
    });
    effect(() => {
      if (!this.visible()) return;
      const r = this.role();
      this.error.set(null);
      this.cloneId.set(null);
      this.form.reset({
        code: r?.code ?? '',
        name: r?.name ?? '',
        clone_from: null,
        max_discount_percent:
          r?.limits.max_discount_percent == null ? null : Number(r.limits.max_discount_percent),
        max_void_amount: r?.limits.max_void_amount ?? null,
      });
      this.form.controls.code.setValidators(
        r ? [] : [Validators.required, Validators.pattern(/^[a-z0-9_.-]+$/)],
      );
      this.form.controls.code.updateValueAndValidity();
      this.selected.set(new Set(r?.permissions ?? []));
      if (this.readonly()) this.form.disable();
      else this.form.enable();
    });
  }

  protected lowerCode(): void {
    const c = this.form.controls.code;
    const v = c.value.toLowerCase().replace(/\s+/g, '_');
    if (v !== c.value) c.setValue(v);
  }

  protected async submit(): Promise<void> {
    if (this.readonly() || this.busy()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const limits: RoleLimits = {
      max_discount_percent: v.max_discount_percent,
      max_void_amount: v.max_void_amount,
    };
    this.busy.set('save');
    this.error.set(null);
    try {
      const existing = this.role();
      let result: Role;
      if (existing) {
        const body: UpdateRoleRequest = {};
        if (v.name.trim() !== existing.name) body.name = v.name.trim();
        if (!sameLimits(limits, existing.limits)) body.limits = limits;
        const codes = selectedCodes(this.selected(), this.catalog());
        const before = [...existing.permissions].sort().join(',');
        if (codes.slice().sort().join(',') !== before) body.permissions = codes;
        if (!Object.keys(body).length) {
          this.visible.set(false);
          return;
        }
        result = await firstValueFrom(this.api.update(existing.id, body, existing.version));
      } else {
        result = await firstValueFrom(
          this.api.create({
            code: v.code.trim(),
            name: v.name.trim(),
            limits,
            ...(v.clone_from
              ? { clone_from: v.clone_from }
              : { permissions: selectedCodes(this.selected(), this.catalog()) }),
          }),
        );
      }
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
      this.saved.emit(result);
      this.visible.set(false);
    } catch (e) {
      if (isVersionConflict(e)) {
        this.error.set(this.i18n.translate('admin.common.stale'));
        this.saved.emit(this.role()!); // parent reloads the list
      } else if (isApiError(e)) {
        const { mapped, unmapped } = applyApiErrors(this.form, e, { permissions: 'name' });
        const pinned = applyCodeError(this.form, e, { CODE_TAKEN: 'code' });
        if (unmapped.length || (!pinned && !mapped.length))
          this.error.set(apiErrorMessage(this.i18n, e));
      } else this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(null);
    }
  }

  protected async remove(): Promise<void> {
    const r = this.role();
    if (!r) return;
    const ok = await this.confirm.ask({
      message: this.i18n.translate('admin.roles.deleteConfirm', { name: r.name }),
      danger: true,
    });
    if (!ok) return;
    this.busy.set('delete');
    try {
      await firstValueFrom(this.api.delete(r.id));
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.roles.deleted'),
        life: 3000,
      });
      this.deleted.emit(r.id);
      this.visible.set(false);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(null);
    }
  }
}
