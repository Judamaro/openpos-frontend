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
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { Branch } from '../data/models';
import {
  PAPER_WIDTHS,
  PRINTER_CODEPAGES,
  PRINTER_CONNECTIONS,
  PaperWidth,
  Printer,
  PrinterConnection,
  UpdatePrinterBody,
} from '../data/platform.models';
import { PrintingApi } from '../data/printing.api';

/** TIC-01: create / edit a printer. `paper_width` goes as a JSON number (58 | 80). */
@Component({
  selector: 'app-printer-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    ToggleSwitchModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [closable]="!busy()"
      [header]="
        (printer() ? 'admin.printing.printers.edit' : 'admin.printing.printers.create') | transloco
      "
      [style]="{ width: '36rem' }"
      [breakpoints]="breakpoints"
      data-testid="printer-dialog"
    >
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="printer-error">{{ error() }}</p-message>
          }
          <div class="form-field">
            <label for="pr-name">{{ 'admin.printing.printers.name' | transloco }}</label>
            <input
              pInputText
              id="pr-name"
              formControlName="name"
              maxlength="120"
              data-testid="printer-name"
            />
            <app-field-error [control]="form.controls.name" />
          </div>
          <div class="form-field">
            <label for="pr-conn">{{ 'admin.printing.printers.connection' | transloco }}</label>
            <p-select
              inputId="pr-conn"
              formControlName="connection_type"
              [options]="connections()"
              optionLabel="label"
              optionValue="value"
              appendTo="body"
            />
            <app-field-error [control]="form.controls.connection_type" />
          </div>
          <div class="form-field">
            <label for="pr-addr">{{ 'admin.printing.printers.address' | transloco }}</label>
            <input
              pInputText
              id="pr-addr"
              formControlName="address"
              maxlength="200"
              autocomplete="off"
              placeholder="192.168.1.50:9100"
            />
            <app-field-error [control]="form.controls.address" />
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="pr-paper">{{ 'admin.printing.paperWidth' | transloco }}</label>
              <p-select
                inputId="pr-paper"
                formControlName="paper_width"
                [options]="paperOptions"
                optionLabel="label"
                optionValue="value"
                appendTo="body"
              />
              <app-field-error [control]="form.controls.paper_width" />
            </div>
            <div class="form-field">
              <label for="pr-code">{{ 'admin.printing.printers.codepage' | transloco }}</label>
              <p-select
                inputId="pr-code"
                formControlName="codepage"
                [options]="codepages"
                appendTo="body"
              />
              <app-field-error [control]="form.controls.codepage" />
            </div>
          </div>
          @if (branches().length && !printer()) {
            <div class="form-field">
              <label for="pr-branch">{{ 'admin.printing.printers.branch' | transloco }}</label>
              <p-select
                inputId="pr-branch"
                formControlName="branch_id"
                [options]="branches()"
                optionLabel="name"
                optionValue="id"
                [showClear]="true"
                [placeholder]="'admin.printing.printers.anyBranch' | transloco"
                appendTo="body"
              />
            </div>
          }
          @if (printer()) {
            <div class="switch-row">
              <p-toggleswitch inputId="pr-active" formControlName="active" />
              <label for="pr-active">{{ 'admin.printing.printers.active' | transloco }}</label>
            </div>
          }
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
              [label]="'common.save' | transloco"
              [loading]="busy()"
              data-testid="printer-save"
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
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class PrinterDialogComponent {
  private readonly api = inject(PrintingApi);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly printer = input<Printer | null>(null);
  readonly branches = input<Branch[]>([]);
  readonly saved = output<Printer>();
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly codepages = [...PRINTER_CODEPAGES];
  protected readonly paperOptions = PAPER_WIDTHS.map((value) => ({ value, label: `${value} mm` }));
  protected readonly connections = computed(() =>
    PRINTER_CONNECTIONS.map((value) => ({
      value,
      label: this.i18n.translate(`admin.printing.connections.${value}`),
    })),
  );

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(120)],
    }),
    connection_type: new FormControl<PrinterConnection>('USB', { nonNullable: true }),
    address: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(200)] }),
    paper_width: new FormControl<PaperWidth>(80, { nonNullable: true }),
    codepage: new FormControl('CP437', { nonNullable: true }),
    branch_id: new FormControl<string | null>(null),
    active: new FormControl(true, { nonNullable: true }),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      const p = this.printer();
      untracked(() => {
        this.error.set(null);
        this.form.reset({
          name: p?.name ?? '',
          connection_type: p?.connection_type ?? 'USB',
          address: p?.address ?? '',
          paper_width: p?.paper_width ?? 80,
          codepage: p?.codepage ?? 'CP437',
          branch_id: p?.branch_id ?? null,
          active: (p?.status ?? 'ACTIVE') === 'ACTIVE',
        });
      });
    });
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    const address = v.address.trim() || null;
    const existing = this.printer();
    this.busy.set(true);
    this.error.set(null);
    try {
      let result: Printer;
      if (existing) {
        const body: UpdatePrinterBody = {};
        if (v.name.trim() !== existing.name) body.name = v.name.trim();
        if (v.connection_type !== existing.connection_type)
          body.connection_type = v.connection_type;
        if (address !== existing.address) body.address = address;
        if (v.paper_width !== existing.paper_width) body.paper_width = v.paper_width;
        if (v.codepage !== existing.codepage) body.codepage = v.codepage;
        const status = v.active ? 'ACTIVE' : 'DISABLED';
        if (status !== existing.status) body.status = status;
        if (!Object.keys(body).length) {
          this.visible.set(false);
          return;
        }
        result = await firstValueFrom(this.api.updatePrinter(existing.id, body, existing.version));
      } else {
        result = await firstValueFrom(
          this.api.createPrinter({
            branch_id: v.branch_id,
            name: v.name.trim(),
            connection_type: v.connection_type,
            address,
            paper_width: v.paper_width,
            codepage: v.codepage,
          }),
        );
      }
      this.saved.emit(result);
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
