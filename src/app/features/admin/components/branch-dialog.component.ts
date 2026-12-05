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
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors, applyCodeError } from '@shared/forms/form-error-mapper';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { timeZones } from '@shared/util/geo-options';
import {
  BRANCH_CODE,
  branchFormValue,
  toCreateBranch,
  toUpdateBranch,
  upperPattern,
} from '../data/branch-form';
import { BranchesApi } from '../data/branches.api';
import { Branch } from '../data/models';

/** CFG-04: create (`POST /branches`) or edit (`PATCH /branches/{id}`) a branch. The code is fixed once created. */
@Component({
  selector: 'app-branch-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="(branch() ? 'admin.branches.editBranch' : 'admin.branches.newBranch') | transloco"
      [style]="{ width: '34rem' }"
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
          data-testid="branch-dialog"
        >
          @if (error()) {
            <p-message severity="error" data-testid="branch-error">{{ error() }}</p-message>
          }
          <div class="form-grid">
            <div class="form-field">
              <label for="br-code">{{ 'admin.branches.code' | transloco }}</label>
              <input
                pInputText
                id="br-code"
                formControlName="code"
                maxlength="10"
                class="upper"
                data-testid="branch-code"
              />
              <small class="field-hint">{{ 'admin.branches.branchCodeHint' | transloco }}</small>
              <app-field-error [control]="form.controls.code" />
            </div>
            <div class="form-field">
              <label for="br-name">{{ 'admin.branches.name' | transloco }}</label>
              <input
                pInputText
                id="br-name"
                formControlName="name"
                maxlength="100"
                data-testid="branch-name"
              />
              <app-field-error [control]="form.controls.name" />
            </div>
          </div>
          <div class="form-field">
            <label for="br-address">{{ 'admin.branches.address' | transloco }}</label>
            <input pInputText id="br-address" formControlName="address" maxlength="200" />
            <app-field-error [control]="form.controls.address" />
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="br-phone">{{ 'admin.branches.phone' | transloco }}</label>
              <input pInputText id="br-phone" formControlName="phone" maxlength="30" />
              <app-field-error [control]="form.controls.phone" />
            </div>
            <div class="form-field">
              <label for="br-fiscal">{{ 'admin.branches.fiscalCode' | transloco }}</label>
              <input
                pInputText
                id="br-fiscal"
                formControlName="fiscal_establishment_code"
                maxlength="20"
              />
              <app-field-error [control]="form.controls.fiscal_establishment_code" />
            </div>
          </div>
          <div class="form-field">
            <label for="br-tz">{{ 'admin.branches.timezone' | transloco }}</label>
            <p-select
              inputId="br-tz"
              formControlName="timezone"
              [options]="zones"
              [filter]="true"
              [showClear]="true"
              [placeholder]="'admin.branches.timezoneInherit' | transloco"
              appendTo="body"
            />
            <app-field-error [control]="form.controls.timezone" />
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
              data-testid="branch-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .upper {
      text-transform: uppercase;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class BranchDialogComponent {
  private readonly api = inject(BranchesApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly branch = input<Branch | null>(null);
  readonly saved = output<Branch>();
  /** The branch changed on the server: the parent reloads. */
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly zones = timeZones();
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The record changed on the server: this opening cannot save; it has to be reopened on the reloaded record. */
  protected readonly staleRecord = signal(false);

  protected readonly form = new FormGroup({
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, upperPattern(BRANCH_CODE)],
    }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    address: new FormControl('', { nonNullable: true }),
    phone: new FormControl('', { nonNullable: true }),
    timezone: new FormControl<string | null>(null),
    fiscal_establishment_code: new FormControl('', { nonNullable: true }),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      untracked(() => {
        const b = this.branch();
        this.error.set(null);
        this.staleRecord.set(false);
        this.form.reset(branchFormValue(b));
        this.form.controls.code[b ? 'disable' : 'enable']();
      });
    });
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy() || this.staleRecord()) return;
    const v = this.form.getRawValue();
    const existing = this.branch();
    this.busy.set(true);
    this.error.set(null);
    try {
      let result: Branch;
      if (existing) {
        const body = toUpdateBranch(v, existing);
        if (!body) {
          this.visible.set(false);
          return;
        }
        result = await firstValueFrom(this.api.updateBranch(existing.id, body, existing.version));
      } else {
        result = await firstValueFrom(this.api.createBranch(toCreateBranch(v)));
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
        const pinned = applyCodeError(this.form, e, { BRANCH_CODE_TAKEN: 'code' });
        if (unmapped.length || (!pinned && !mapped.length))
          this.error.set(apiErrorMessage(this.i18n, e));
      } else this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }
}
