// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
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
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { FluidModule } from 'primeng/fluid';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { Supplier } from '../data/models';
import {
  SUPPLIER_LIMITS,
  supplierFormValue,
  toCreateSupplier,
  toUpdateSupplier,
} from '../data/supplier-form';
import { SuppliersApi } from '../data/suppliers.api';

/** COM-01: create (`POST /suppliers`) or edit (`PATCH /suppliers/{id}`) a supplier. */
@Component({
  selector: 'app-supplier-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    TextareaModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="(supplier() ? 'purchasing.suppliers.edit' : 'purchasing.suppliers.new') | transloco"
      [style]="{ width: '36rem' }"
      [breakpoints]="breakpoints"
      [closable]="!busy()"
      [closeOnEscape]="!busy()"
    >
      <p-fluid>
        <form
          [formGroup]="form"
          (ngSubmit)="submit()"
          class="form-stack"
          novalidate
          data-testid="supplier-dialog"
        >
          @if (error()) {
            <p-message severity="error" data-testid="supplier-error">{{ error() }}</p-message>
          }
          <div class="form-field">
            <label for="sup-name">{{ 'purchasing.suppliers.name' | transloco }}</label>
            <input
              pInputText
              id="sup-name"
              formControlName="name"
              [maxlength]="limits.name"
              data-testid="supplier-name"
            />
            <app-field-error [control]="form.controls.name" />
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="sup-tax">{{ 'purchasing.suppliers.taxId' | transloco }}</label>
              <input pInputText id="sup-tax" formControlName="tax_id" [maxlength]="limits.tax_id" />
              <app-field-error [control]="form.controls.tax_id" />
            </div>
            <div class="form-field">
              <label for="sup-code">{{ 'purchasing.suppliers.code' | transloco }}</label>
              <input pInputText id="sup-code" formControlName="code" [maxlength]="limits.code" />
              <app-field-error [control]="form.controls.code" />
            </div>
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="sup-email">{{ 'purchasing.suppliers.email' | transloco }}</label>
              <input pInputText id="sup-email" type="email" formControlName="email" />
              <app-field-error [control]="form.controls.email" />
            </div>
            <div class="form-field">
              <label for="sup-phone">{{ 'purchasing.suppliers.phone' | transloco }}</label>
              <input pInputText id="sup-phone" type="tel" formControlName="phone" maxlength="30" />
              <app-field-error [control]="form.controls.phone" />
            </div>
          </div>
          <div class="form-field">
            <label for="sup-terms">{{ 'purchasing.suppliers.paymentTerms' | transloco }}</label>
            <p-inputnumber
              inputId="sup-terms"
              formControlName="payment_terms_days"
              [min]="0"
              [max]="365"
              [useGrouping]="false"
              [suffix]="' ' + ('purchasing.suppliers.days' | transloco)"
            />
            <app-field-error [control]="form.controls.payment_terms_days" />
          </div>
          <div class="form-field">
            <label for="sup-notes">{{ 'purchasing.suppliers.notes' | transloco }}</label>
            <textarea
              pTextarea
              id="sup-notes"
              formControlName="notes"
              rows="3"
              [maxlength]="limits.notes"
            ></textarea>
            <app-field-error [control]="form.controls.notes" />
          </div>
          <div class="actions">
            <span class="spacer"></span>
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
              [label]="'common.save' | transloco"
              [loading]="busy()"
              [disabled]="staleRecord()"
              data-testid="supplier-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .actions {
      display: flex;
      gap: 0.5rem;
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class SupplierDialogComponent {
  private readonly api = inject(SuppliersApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly supplier = input<Supplier | null>(null);
  readonly saved = output<Supplier>();
  /** The supplier changed on the server: the parent reloads it. */
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly limits = SUPPLIER_LIMITS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The record changed on the server: this opening cannot save; it has to be reopened on the reloaded record. */
  protected readonly staleRecord = signal(false);
  /**
   * The record this opening's form was built from: it is the one saved (its version and its values as the PATCH
   * baseline), even if the parent reloads `supplier` meanwhile; a newer server version then answers with a conflict.
   */
  private opened: Supplier | null = null;

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(SUPPLIER_LIMITS.name)],
    }),
    tax_id: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(SUPPLIER_LIMITS.tax_id)],
    }),
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(SUPPLIER_LIMITS.code)],
    }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.email] }),
    phone: new FormControl('', { nonNullable: true }),
    payment_terms_days: new FormControl<number | null>(0, {
      validators: [Validators.min(0), Validators.max(365)],
    }),
    notes: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(SUPPLIER_LIMITS.notes)],
    }),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      untracked(() => {
        this.error.set(null);
        this.staleRecord.set(false);
        this.opened = this.supplier();
        this.form.reset(supplierFormValue(this.opened));
      });
    });
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy() || this.staleRecord()) return;
    const v = this.form.getRawValue();
    const existing = this.opened;
    this.busy.set(true);
    this.error.set(null);
    try {
      let result: Supplier;
      if (existing) {
        const body = toUpdateSupplier(v, existing);
        if (!body) {
          this.visible.set(false);
          return;
        }
        result = await firstValueFrom(this.api.update(existing.id, existing.version, body));
      } else {
        result = await firstValueFrom(this.api.create(toCreateSupplier(v)));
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
        this.error.set(this.i18n.translate('admin.common.staleReopen'));
        this.staleRecord.set(true);
        this.stale.emit();
      } else if (isApiError(e)) {
        const { mapped, unmapped } = applyApiErrors(this.form, e);
        if (unmapped.length || !mapped.length) this.error.set(apiErrorMessage(this.i18n, e));
      } else this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }
}
