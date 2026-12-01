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
import { MultiSelectModule } from 'primeng/multiselect';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors, applyCodeError } from '@shared/forms/form-error-mapper';
import { ConfirmService } from '@shared/ui/confirm.service';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { Branch, PAYMENT_KINDS, PaymentMethod, UpdatePaymentMethodRequest } from '../data/models';
import { PaymentMethodsApi } from '../data/payment-methods.api';

const sameIds = (a: string[] | null, b: string[] | null): boolean =>
  (a === null && b === null) ||
  (a !== null && b !== null && [...a].sort().join() === [...b].sort().join());

/** Create / edit a payment method (PAG-01). */
@Component({
  selector: 'app-payment-method-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    MultiSelectModule,
    SelectModule,
    ToggleSwitchModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="(method() ? 'admin.payments.edit' : 'admin.payments.create') | transloco"
      [style]="{ width: '36rem' }"
      [breakpoints]="breakpoints"
    >
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="payment-error">{{ error() }}</p-message>
          }
          <div class="form-field">
            <label for="pm-code">{{ 'admin.payments.code' | transloco }}</label>
            <input
              pInputText
              id="pm-code"
              formControlName="code"
              maxlength="32"
              data-testid="pm-code"
            />
            <app-field-error [control]="form.controls.code" />
          </div>
          <div class="form-field">
            <label for="pm-name">{{ 'admin.payments.name' | transloco }}</label>
            <input
              pInputText
              id="pm-name"
              formControlName="name"
              maxlength="100"
              data-testid="pm-name"
            />
            <app-field-error [control]="form.controls.name" />
          </div>
          <div class="form-field">
            <label for="pm-kind">{{ 'admin.payments.kind' | transloco }}</label>
            <p-select
              inputId="pm-kind"
              formControlName="kind"
              [options]="kindOptions()"
              optionLabel="label"
              optionValue="value"
              appendTo="body"
            />
          </div>
          <div class="form-field">
            <label for="pm-sort">{{ 'admin.payments.sortOrder' | transloco }}</label>
            <p-inputnumber
              inputId="pm-sort"
              formControlName="sort_order"
              [min]="0"
              [useGrouping]="false"
            />
          </div>
          <div class="switch-row">
            <p-toggleswitch inputId="pm-ref" formControlName="requires_reference" />
            <label for="pm-ref">{{ 'admin.payments.requiresReference' | transloco }}</label>
          </div>
          <div class="switch-row">
            <p-toggleswitch inputId="pm-drawer" formControlName="opens_drawer" />
            <label for="pm-drawer">{{ 'admin.payments.opensDrawer' | transloco }}</label>
          </div>
          @if (method()) {
            <div class="switch-row">
              <p-toggleswitch inputId="pm-active" formControlName="active" />
              <label for="pm-active">{{ 'admin.payments.active' | transloco }}</label>
            </div>
          }
          @if (branches().length) {
            <div class="switch-row">
              <p-toggleswitch inputId="pm-all" formControlName="all_branches" />
              <label for="pm-all">{{ 'admin.payments.allBranches' | transloco }}</label>
            </div>
            @if (!form.controls.all_branches.value) {
              <div class="form-field">
                <label for="pm-branches">{{ 'admin.payments.branches' | transloco }}</label>
                <p-multiselect
                  inputId="pm-branches"
                  formControlName="branch_ids"
                  [options]="branches()"
                  optionLabel="name"
                  optionValue="id"
                  appendTo="body"
                  display="comma"
                />
              </div>
            }
          }
          <div class="actions">
            @if (method()) {
              <p-button
                type="button"
                icon="pi pi-trash"
                severity="danger"
                [outlined]="true"
                [label]="'common.delete' | transloco"
                [loading]="busy() === 'delete'"
                (onClick)="remove()"
              />
            }
            <span class="spacer"></span>
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              (onClick)="visible.set(false)"
            />
            <p-button
              type="submit"
              [label]="'common.save' | transloco"
              [loading]="busy() === 'save'"
              data-testid="pm-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .switch-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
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
export class PaymentMethodDialogComponent {
  private readonly api = inject(PaymentMethodsApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);

  readonly visible = model(false);
  readonly method = input<PaymentMethod | null>(null);
  readonly branches = input<Branch[]>([]);
  readonly saved = output<PaymentMethod>();
  readonly deleted = output<string>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal<'save' | 'delete' | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly kindOptions = computed(() =>
    PAYMENT_KINDS.map((value) => ({
      value,
      label: this.i18n.translate(`admin.payments.kinds.${value}`),
    })),
  );

  protected readonly form = new FormGroup({
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(32)],
    }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    kind: new FormControl<(typeof PAYMENT_KINDS)[number]>('OTHER', { nonNullable: true }),
    sort_order: new FormControl(100, { nonNullable: true }),
    requires_reference: new FormControl(false, { nonNullable: true }),
    opens_drawer: new FormControl(false, { nonNullable: true }),
    active: new FormControl(true, { nonNullable: true }),
    all_branches: new FormControl(true, { nonNullable: true }),
    branch_ids: new FormControl<string[]>([], { nonNullable: true }),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      const m = this.method();
      this.error.set(null);
      this.form.reset({
        code: m?.code ?? '',
        name: m?.name ?? '',
        kind: m?.kind ?? 'OTHER',
        sort_order: m?.sort_order ?? 100,
        requires_reference: m?.requires_reference ?? false,
        opens_drawer: m?.opens_drawer ?? false,
        active: (m?.status ?? 'ACTIVE') === 'ACTIVE',
        all_branches: !m || m.branch_ids === null,
        branch_ids: m?.branch_ids ?? [],
      });
      this.form.controls.code[m ? 'disable' : 'enable']();
    });
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    const branchIds = this.branches().length ? (v.all_branches ? null : v.branch_ids) : undefined;
    const existing = this.method();
    this.busy.set('save');
    this.error.set(null);
    try {
      let result: PaymentMethod;
      if (existing) {
        const body: UpdatePaymentMethodRequest = {};
        if (v.name.trim() !== existing.name) body.name = v.name.trim();
        if (v.kind !== existing.kind) body.kind = v.kind;
        if (v.requires_reference !== existing.requires_reference)
          body.requires_reference = v.requires_reference;
        if (v.opens_drawer !== existing.opens_drawer) body.opens_drawer = v.opens_drawer;
        if (v.sort_order !== existing.sort_order) body.sort_order = v.sort_order;
        const status = v.active ? 'ACTIVE' : 'INACTIVE';
        if (status !== existing.status) body.status = status;
        if (branchIds !== undefined && !sameIds(branchIds, existing.branch_ids))
          body.branch_ids = branchIds;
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
            kind: v.kind,
            requires_reference: v.requires_reference,
            opens_drawer: v.opens_drawer,
            sort_order: v.sort_order,
            branch_ids: branchIds ?? null,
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
        this.deleted.emit(''); // parent reloads
      } else if (isApiError(e)) {
        const { mapped, unmapped } = applyApiErrors(this.form, e);
        const pinned = applyCodeError(this.form, e, { CODE_TAKEN: 'code' });
        if (unmapped.length || (!pinned && !mapped.length))
          this.error.set(apiErrorMessage(this.i18n, e));
      } else this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(null);
    }
  }

  protected async remove(): Promise<void> {
    const m = this.method();
    if (!m) return;
    const ok = await this.confirm.ask({
      message: this.i18n.translate('admin.payments.deleteConfirm', { name: m.name }),
      danger: true,
    });
    if (!ok) return;
    this.busy.set('delete');
    try {
      await firstValueFrom(this.api.delete(m.id));
      this.deleted.emit(m.id);
      this.visible.set(false);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(null);
    }
  }
}
