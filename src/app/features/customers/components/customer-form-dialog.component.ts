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
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { Customer, CustomerType, DOCUMENT_TYPES } from '@shared/customers/customer.models';
import { CustomersApi } from '@shared/customers/customers.api';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors, applyCodeError } from '@shared/forms/form-error-mapper';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { uuid7 } from '@shared/util/uuid7';
import {
  CustomerFormValue,
  consentValidator,
  documentPairValidator,
  formFromCustomer,
  toCreateRequest,
  toUpdateRequest,
} from '../data/customer-form';

/** CLI-01: create (no `customer`) or edit (PATCH + If-Match) a customer. A duplicate links to the existing one. */
@Component({
  selector: 'app-customer-form-dialog',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    CheckboxModule,
    DialogModule,
    FieldErrorComponent,
    InputTextModule,
    MessageModule,
    SelectModule,
    TextareaModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [closable]="!saving()"
      [header]="(customer() ? 'customers.form.editTitle' : 'customers.form.newTitle') | transloco"
      [style]="{ width: '40rem' }"
      [breakpoints]="breakpoints"
      data-testid="customer-form-dialog"
    >
      <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
        @if (error(); as e) {
          <p-message severity="error" data-testid="customer-form-error">{{ e }}</p-message>
        }
        @if (duplicateId(); as id) {
          <a
            [routerLink]="['/customers', id]"
            (click)="visible.set(false)"
            data-testid="customer-duplicate-link"
          >
            <p-button
              type="button"
              icon="pi pi-external-link"
              severity="warn"
              [label]="'customers.form.openExisting' | transloco"
            />
          </a>
        }
        <div class="form-grid">
          <div class="form-field wide">
            <label for="cf-name">{{ 'customers.form.fullName' | transloco }} *</label>
            <input
              pInputText
              id="cf-name"
              formControlName="full_name"
              maxlength="200"
              autocomplete="off"
              data-testid="customer-form-name"
            />
            <app-field-error [control]="form.controls.full_name" />
          </div>
          <div class="form-field">
            <label for="cf-type">{{ 'customers.form.type' | transloco }}</label>
            <p-select
              inputId="cf-type"
              formControlName="type"
              [options]="typeOptions"
              optionLabel="label"
              optionValue="value"
              appendTo="body"
              data-testid="customer-form-type"
            />
          </div>
          <div class="form-field">
            <label for="cf-dt">{{ 'customers.form.docType' | transloco }}</label>
            <p-select
              inputId="cf-dt"
              formControlName="document_type"
              [options]="docTypes"
              [showClear]="true"
              appendTo="body"
              data-testid="customer-form-doctype"
            />
          </div>
          <div class="form-field">
            <label for="cf-dn">{{ 'customers.form.docNumber' | transloco }}</label>
            <input
              pInputText
              id="cf-dn"
              formControlName="document_number"
              autocomplete="off"
              data-testid="customer-form-docnumber"
            />
            <app-field-error [control]="form.controls.document_number" />
            @if (form.errors?.['documentPair'] && form.controls.document_number.touched) {
              <small class="err" role="alert">{{ 'customers.form.docPair' | transloco }}</small>
            }
          </div>
          <div class="form-field">
            <label for="cf-ph">{{ 'customers.form.phone' | transloco }}</label>
            <input
              pInputText
              id="cf-ph"
              formControlName="phone"
              inputmode="tel"
              data-testid="customer-form-phone"
            />
            <app-field-error [control]="form.controls.phone" />
          </div>
          <div class="form-field">
            <label for="cf-em">{{ 'customers.form.email' | transloco }}</label>
            <input
              pInputText
              id="cf-em"
              type="email"
              formControlName="email"
              data-testid="customer-form-email"
            />
            <app-field-error [control]="form.controls.email" />
          </div>
          <div class="form-field">
            <label for="cf-ci">{{ 'customers.form.city' | transloco }}</label>
            <input pInputText id="cf-ci" formControlName="city" maxlength="100" />
            <app-field-error [control]="form.controls.city" />
          </div>
          <div class="form-field wide">
            <label for="cf-ad">{{ 'customers.form.address' | transloco }}</label>
            <input pInputText id="cf-ad" formControlName="address" maxlength="300" />
            <app-field-error [control]="form.controls.address" />
          </div>
          <div class="form-field">
            <label for="cf-tr">{{ 'customers.form.taxRegime' | transloco }}</label>
            <input pInputText id="cf-tr" formControlName="tax_regime" maxlength="60" />
          </div>
          <div class="form-field wide">
            <label for="cf-no">{{ 'customers.form.notes' | transloco }}</label>
            <textarea
              pTextarea
              id="cf-no"
              rows="2"
              maxlength="1000"
              formControlName="notes"
            ></textarea>
          </div>
          <div class="form-field wide consent">
            <div class="check">
              <p-checkbox
                formControlName="marketing_opt_in"
                [binary]="true"
                inputId="cf-opt"
                data-testid="customer-form-optin"
              />
              <label for="cf-opt">{{ 'customers.form.marketing' | transloco }}</label>
            </div>
            @if (form.controls.marketing_opt_in.value) {
              <label for="cf-pv">{{ 'customers.form.policyVersion' | transloco }} *</label>
              <input
                pInputText
                id="cf-pv"
                formControlName="privacy_policy_version"
                maxlength="40"
                data-testid="customer-form-policy"
              />
              <app-field-error [control]="form.controls.privacy_policy_version" />
              @if (
                form.errors?.['consentVersion'] && form.controls.privacy_policy_version.touched
              ) {
                <small class="err" role="alert">{{
                  'customers.form.policyRequired' | transloco
                }}</small>
              }
            }
          </div>
        </div>
        <div class="actions">
          <p-button
            type="button"
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            [disabled]="saving()"
            (onClick)="visible.set(false)"
          />
          <p-button
            type="submit"
            icon="pi pi-check"
            [label]="'common.save' | transloco"
            [loading]="saving()"
            data-testid="customer-form-save"
          />
        </div>
      </form>
    </p-dialog>
  `,
  styles: `
    .wide {
      @media (min-width: 768px) {
        grid-column: span 2;
      }
    }
    .check {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .consent {
      gap: 0.5rem;
    }
    .err {
      color: var(--app-danger-text);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class CustomerFormDialogComponent {
  private readonly api = inject(CustomersApi);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  /** The customer being edited, or null to create. */
  readonly customer = input<Customer | null>(null);
  /** Pre-fills the name when creating (e.g. the text typed in the search box). */
  readonly initialName = input('');
  readonly saved = output<Customer>();
  /** The record changed elsewhere (412): the parent reloads it. */
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly docTypes: string[] = [...DOCUMENT_TYPES];
  protected readonly typeOptions: { value: CustomerType; label: string }[] = [
    { value: 'PERSON', label: this.i18n.translate('customers.type.PERSON') },
    { value: 'COMPANY', label: this.i18n.translate('customers.type.COMPANY') },
  ];
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly duplicateId = signal<string | null>(null);

  protected readonly form = new FormGroup(
    {
      full_name: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(200)],
      }),
      type: new FormControl<CustomerType>('PERSON', { nonNullable: true }),
      document_type: new FormControl<string | null>(null),
      document_number: new FormControl('', { nonNullable: true }),
      phone: new FormControl('', { nonNullable: true }),
      email: new FormControl('', { nonNullable: true, validators: [Validators.email] }),
      address: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(300)] }),
      city: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(100)] }),
      tax_regime: new FormControl('', { nonNullable: true }),
      notes: new FormControl('', { nonNullable: true }),
      marketing_opt_in: new FormControl(false, { nonNullable: true }),
      privacy_policy_version: new FormControl('', { nonNullable: true }),
    },
    { validators: [documentPairValidator, consentValidator] },
  );

  /** One client id per open dialog (a retry after a network failure must not create two customers). */
  private newId = uuid7();

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      const c = this.customer();
      const name = this.initialName();
      untracked(() => {
        this.error.set(null);
        this.duplicateId.set(null);
        this.newId = uuid7();
        this.form.reset(
          c
            ? formFromCustomer(c)
            : {
                type: 'PERSON',
                full_name: name,
                document_type: null,
                document_number: '',
                phone: '',
                email: '',
                address: '',
                city: '',
                tax_regime: '',
                notes: '',
                marketing_opt_in: false,
                privacy_policy_version: '',
              },
        );
      });
    });
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;
    const v = this.form.getRawValue() as CustomerFormValue;
    const current = this.customer();
    this.saving.set(true);
    this.error.set(null);
    this.duplicateId.set(null);
    try {
      let saved: Customer;
      if (current) {
        const patch = toUpdateRequest(current, v);
        if (Object.keys(patch).length === 0) {
          this.visible.set(false);
          return;
        }
        saved = await firstValueFrom(this.api.update(current.id, current.version, patch));
      } else {
        saved = await firstValueFrom(this.api.create(toCreateRequest(this.newId, v)));
      }
      this.visible.set(false);
      this.saved.emit(saved);
    } catch (e) {
      this.handle(e);
    } finally {
      this.saving.set(false);
    }
  }

  private handle(e: unknown): void {
    if (!isApiError(e)) {
      this.error.set(apiErrorMessage(this.i18n, e));
      return;
    }
    if (e.code === 'CUSTOMER_DUPLICATE') {
      this.duplicateId.set(e.extra<string>('existing_id') ?? null);
      const field = e.extra<string>('field');
      this.error.set(
        field
          ? this.i18n.translate('customers.form.duplicateField', {
              field: this.i18n.translate(`customers.form.dupFields.${field}`),
            })
          : apiErrorMessage(this.i18n, e),
      );
      return;
    }
    if (isVersionConflict(e)) {
      this.error.set(apiErrorMessage(this.i18n, e));
      this.stale.emit();
      return;
    }
    if (applyCodeError(this.form, e, { INVALID_DOCUMENT: 'document_number' })) return;
    if (applyApiErrors(this.form, e).mapped.length === 0) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }
}
