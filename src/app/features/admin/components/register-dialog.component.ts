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
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors, applyCodeError } from '@shared/forms/form-error-mapper';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import {
  REGISTER_CODE,
  TICKET_PREFIX,
  registerFormValue,
  toCreateRegister,
  toUpdateRegister,
  upperPattern,
} from '../data/branch-form';
import { BranchesApi } from '../data/branches.api';
import { Branch, Register } from '../data/models';

/**
 * CFG-04: create (`POST /registers`) or edit (`PATCH /registers/{id}`) a register of a branch. The code is fixed once
 * created; the next ticket number can only go up (TICKET_NUMBER_DECREASE).
 */
@Component({
  selector: 'app-register-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="
        (register() ? 'admin.branches.editRegister' : 'admin.branches.newRegister')
          | transloco: { branch: branch()?.name ?? '' }
      "
      [style]="{ width: '32rem' }"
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
          data-testid="register-dialog"
        >
          @if (error()) {
            <p-message severity="error" data-testid="register-error">{{ error() }}</p-message>
          }
          <div class="form-grid">
            <div class="form-field">
              <label for="rg-code">{{ 'admin.branches.code' | transloco }}</label>
              <input
                pInputText
                id="rg-code"
                formControlName="code"
                maxlength="10"
                class="upper"
                data-testid="register-code"
              />
              <app-field-error [control]="form.controls.code" />
            </div>
            <div class="form-field">
              <label for="rg-name">{{ 'admin.branches.name' | transloco }}</label>
              <input
                pInputText
                id="rg-name"
                formControlName="name"
                maxlength="100"
                data-testid="register-name"
              />
              <app-field-error [control]="form.controls.name" />
            </div>
            <div class="form-field">
              <label for="rg-prefix">{{ 'admin.branches.ticketPrefix' | transloco }}</label>
              <input
                pInputText
                id="rg-prefix"
                formControlName="ticket_prefix"
                maxlength="10"
                class="upper"
                data-testid="register-prefix"
              />
              <app-field-error [control]="form.controls.ticket_prefix" />
            </div>
            <div class="form-field">
              <label for="rg-next">{{ 'admin.branches.nextTicket' | transloco }}</label>
              <p-inputnumber
                inputId="rg-next"
                formControlName="next_ticket_number"
                [min]="register()?.next_ticket_number ?? 1"
                [useGrouping]="false"
              />
              @if (register()) {
                <small class="field-hint">{{ 'admin.branches.nextTicketHint' | transloco }}</small>
              }
              <app-field-error [control]="form.controls.next_ticket_number" />
            </div>
          </div>
          <small class="field-hint">{{ 'admin.branches.registerCodeHint' | transloco }}</small>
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
              data-testid="register-save"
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
export class RegisterDialogComponent {
  private readonly api = inject(BranchesApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  /** The branch of a new register (and of the edited one, for the title). */
  readonly branch = input<Branch | null>(null);
  readonly register = input<Register | null>(null);
  readonly saved = output<Register>();
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The record changed on the server: this opening cannot save; it has to be reopened on the reloaded record. */
  protected readonly staleRecord = signal(false);

  protected readonly form = new FormGroup({
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, upperPattern(REGISTER_CODE)],
    }),
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    ticket_prefix: new FormControl('', {
      nonNullable: true,
      validators: [upperPattern(TICKET_PREFIX)],
    }),
    next_ticket_number: new FormControl<number | null>(null, [Validators.min(1)]),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      untracked(() => {
        const r = this.register();
        this.error.set(null);
        this.staleRecord.set(false);
        this.form.reset(registerFormValue(r));
        this.form.controls.code[r ? 'disable' : 'enable']();
      });
    });
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy() || this.staleRecord()) return;
    const v = this.form.getRawValue();
    const existing = this.register();
    const branch = this.branch();
    this.busy.set(true);
    this.error.set(null);
    try {
      let result: Register;
      if (existing) {
        const body = toUpdateRegister(v, existing);
        if (!body) {
          this.visible.set(false);
          return;
        }
        result = await firstValueFrom(this.api.updateRegister(existing.id, body, existing.version));
      } else {
        if (!branch) return;
        result = await firstValueFrom(this.api.createRegister(toCreateRegister(v, branch.id)));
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
        const pinned = applyCodeError(this.form, e, {
          REGISTER_CODE_TAKEN: 'code',
          TICKET_PREFIX_TAKEN: 'ticket_prefix',
          TICKET_NUMBER_DECREASE: 'next_ticket_number',
        });
        if (unmapped.length || (!pinned && !mapped.length))
          this.error.set(apiErrorMessage(this.i18n, e));
      } else this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }
}
