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
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { Sale, VoidReason } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { SaleVoidService } from '../state/sale-void.service';

/** POS-06: void reason (catalog `GET /void-reasons`) + optional note. A supervisor override is requested when needed. */
@Component({
  selector: 'app-void-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FieldErrorComponent,
    MessageModule,
    MoneyPipe,
    SelectModule,
    TextareaModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [closable]="!saving()"
      [header]="'salesHistory.void.title' | transloco"
      [style]="{ width: '30rem' }"
      [breakpoints]="breakpoints"
      data-testid="void-dialog"
    >
      @if (sale(); as s) {
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          <p class="lead">
            {{ 'salesHistory.void.lead' | transloco: { ticket: s.ticket_number } }}
            <strong>{{ s.total | money }}</strong>
          </p>
          @if (error(); as e) {
            <p-message severity="error" data-testid="void-error">{{ e }}</p-message>
          }
          <div class="form-field">
            <label for="void-reason">{{ 'salesHistory.void.reason' | transloco }} *</label>
            <p-select
              inputId="void-reason"
              formControlName="reason_code"
              [options]="reasons()"
              optionLabel="name"
              optionValue="code"
              [placeholder]="'salesHistory.void.reasonPlaceholder' | transloco"
              appendTo="body"
              data-testid="void-reason"
            />
            <app-field-error [control]="form.controls.reason_code" />
          </div>
          <div class="form-field">
            <label for="void-note">{{ 'salesHistory.void.note' | transloco }}</label>
            <textarea
              pTextarea
              id="void-note"
              rows="3"
              maxlength="500"
              formControlName="note"
              data-testid="void-note"
            ></textarea>
            <app-field-error [control]="form.controls.note" />
          </div>
          <p class="field-hint">{{ 'salesHistory.void.effects' | transloco }}</p>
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
              severity="danger"
              icon="pi pi-ban"
              [label]="'salesHistory.void.confirm' | transloco"
              [loading]="saving()"
              data-testid="void-submit"
            />
          </div>
        </form>
      }
    </p-dialog>
  `,
  styles: `
    .lead {
      margin: 0;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class VoidDialogComponent {
  private readonly api = inject(SalesApi);
  private readonly voider = inject(SaleVoidService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly sale = input<Sale | null>(null);
  readonly voided = output<Sale>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly reasons = signal<VoidReason[]>([]);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = new FormGroup({
    reason_code: new FormControl<string | null>(null, [Validators.required]),
    note: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      untracked(() => {
        this.form.reset({ reason_code: null, note: '' });
        this.error.set(null);
        this.voider.attempt.reset();
        void this.loadReasons();
      });
    });
    // Changing what is sent makes it a different operation: renew the Idempotency-Key.
    this.form.valueChanges.subscribe(() => this.voider.attempt.reset());
  }

  private async loadReasons(): Promise<void> {
    try {
      this.reasons.set((await firstValueFrom(this.api.voidReasons())).filter((r) => r.is_active));
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    const s = this.sale();
    if (this.form.invalid || !s || this.saving()) return;
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    try {
      const done = await this.voider.void(s.id, {
        reason_code: v.reason_code as string,
        note: v.note.trim() || null,
      });
      this.visible.set(false);
      this.voided.emit(done);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.saving.set(false);
    }
  }
}
