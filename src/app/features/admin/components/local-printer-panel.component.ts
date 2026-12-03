// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import {
  DirectConnection,
  DirectPrintError,
  DirectPrinter,
  SERIAL_BAUD_RATES,
  testPage,
} from '@shared/printing/direct-printer';
import { PrintTemplate, Printer } from '../data/platform.models';
import { PrintingApi } from '../data/printing.api';

function isDirect(c: string): c is DirectConnection {
  return c === 'USB' || c === 'SERIAL';
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * TIC-01: the thermal printer of THIS computer. The admin picks one of the USB / serial printers and links the
 * device once (the browser asks for permission); from then on the POS and reprints send ESC/POS straight to it.
 * Without a linked printer the tickets print through the browser dialog.
 */
@Component({
  selector: 'app-local-printer-panel',
  imports: [FormsModule, TranslocoPipe, ButtonModule, MessageModule, SelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="panel local" data-testid="local-printer">
      <p class="hint">{{ 'printing.direct.hint' | transloco }}</p>
      @if (!usbSupported() && !serialSupported()) {
        <p-message severity="warn" class="block" data-testid="local-printer-unsupported">{{
          'printing.direct.unsupported' | transloco
        }}</p-message>
      }

      @if (config(); as c) {
        <dl class="current" data-testid="local-printer-current">
          <dt>{{ 'printing.direct.printer' | transloco }}</dt>
          <dd>{{ c.printer_name }} ({{ c.paper_width }} mm)</dd>
          <dt>{{ 'printing.direct.device' | transloco }}</dt>
          <dd>
            {{ 'admin.printing.connections.' + c.connection | transloco }} · {{ c.device.label }}
            @if (c.connection === 'SERIAL') {
              · {{ c.baud_rate ?? 9600 }} baud
            }
          </dd>
        </dl>
        <div class="actions">
          <p-button
            type="button"
            icon="pi pi-print"
            [label]="'printing.direct.test' | transloco"
            [loading]="busy()"
            data-testid="local-printer-test"
            (onClick)="test()"
          />
          <p-button
            type="button"
            icon="pi pi-times"
            severity="secondary"
            [outlined]="true"
            [label]="'printing.direct.forget' | transloco"
            data-testid="local-printer-forget"
            (onClick)="forget()"
          />
        </div>
      } @else {
        <p class="none" data-testid="local-printer-none">
          {{ 'printing.direct.none' | transloco }}
        </p>
      }

      <div class="form">
        <div class="field">
          <label for="local-printer-select">{{ 'printing.direct.printer' | transloco }}</label>
          <p-select
            inputId="local-printer-select"
            [options]="candidates()"
            optionLabel="name"
            optionValue="id"
            [ngModel]="selectedId()"
            (ngModelChange)="selectedId.set($event)"
            [placeholder]="'printing.direct.pickPrinter' | transloco"
            [emptyMessage]="'printing.direct.noCandidates' | transloco"
            appendTo="body"
            data-testid="local-printer-select"
          />
        </div>
        @if (selected()?.connection_type === 'SERIAL') {
          <div class="field">
            <label for="local-printer-baud">{{ 'printing.direct.baudRate' | transloco }}</label>
            <p-select
              inputId="local-printer-baud"
              [options]="bauds"
              [ngModel]="baud()"
              (ngModelChange)="baud.set($event)"
              appendTo="body"
              data-testid="local-printer-baud"
            />
          </div>
        }
        <p-button
          type="button"
          icon="pi pi-link"
          [label]="'printing.direct.link' | transloco"
          [disabled]="!canLink()"
          [loading]="busy()"
          data-testid="local-printer-link"
          (onClick)="link()"
        />
      </div>
      <p class="note">{{ 'printing.direct.driverNote' | transloco }}</p>
    </div>
  `,
  styles: `
    .local {
      padding: 1rem;
    }
    .hint,
    .none,
    .note {
      margin: 0 0 0.75rem;
      color: var(--p-text-muted-color);
    }
    .note {
      margin: 0.75rem 0 0;
      font-size: 0.875rem;
    }
    .block {
      display: block;
      margin-bottom: 0.75rem;
    }
    .current {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 0.25rem 1rem;
      margin: 0 0 0.75rem;
    }
    .current dt {
      font-weight: 600;
    }
    .current dd {
      margin: 0;
    }
    .actions,
    .form {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: 0.75rem;
    }
    .actions {
      margin-bottom: 1rem;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      min-width: 14rem;
    }
  `,
})
export class LocalPrinterPanelComponent {
  private readonly direct = inject(DirectPrinter);
  private readonly api = inject(PrintingApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly printers = input<Printer[]>([]);
  readonly templates = input<PrintTemplate[]>([]);

  protected readonly bauds = [...SERIAL_BAUD_RATES];
  protected readonly config = this.direct.config;
  protected readonly busy = signal(false);
  protected readonly selectedId = signal<string | null>(this.direct.config()?.printer_id ?? null);
  protected readonly baud = signal<number>(this.direct.config()?.baud_rate ?? 9600);
  protected readonly usbSupported = signal(this.direct.supports('USB'));
  protected readonly serialSupported = signal(this.direct.supports('SERIAL'));

  /** Active printers this browser can drive. */
  protected readonly candidates = computed(() =>
    this.printers().filter(
      (p) =>
        p.status === 'ACTIVE' &&
        isDirect(p.connection_type) &&
        this.direct.supports(p.connection_type),
    ),
  );
  protected readonly selected = computed(
    () => this.candidates().find((p) => p.id === this.selectedId()) ?? null,
  );
  protected readonly canLink = computed(() => !!this.selected() && !this.busy());

  /** Asks for the device (the browser's chooser) and keeps the pair printer + device for this browser. */
  protected async link(): Promise<void> {
    const p = this.selected();
    if (!p || !isDirect(p.connection_type)) return;
    this.busy.set(true);
    try {
      const device = await this.direct.pick(p.connection_type);
      this.direct.save({
        printer_id: p.id,
        printer_name: p.name,
        connection: p.connection_type,
        paper_width: p.paper_width,
        device,
        ...(p.connection_type === 'SERIAL' ? { baud_rate: this.baud() } : {}),
      });
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('printing.direct.linked', { name: p.name }),
        life: 3000,
      });
    } catch (e) {
      if (!(e instanceof DirectPrintError && e.code === 'cancelled')) this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  /** Prints the default receipt template with a sample sale (server preview), or a plain test page. */
  protected async test(): Promise<void> {
    const c = this.config();
    if (!c) return;
    this.busy.set(true);
    try {
      const template = this.templates().find(
        (t) => t.type === 'RECEIPT' && t.is_default && t.paper_width === c.paper_width,
      );
      let bytes: Uint8Array;
      if (template) {
        const preview = await firstValueFrom(this.api.preview(template.id, c.printer_id));
        bytes = fromBase64(preview.escpos_base64);
      } else {
        bytes = testPage('OpenPOS', [c.printer_name, c.device.label]);
      }
      await this.direct.send(bytes);
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('printing.direct.testSent'),
        life: 3000,
      });
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  protected forget(): void {
    this.direct.forget();
  }

  private fail(e: unknown): void {
    const detail =
      e instanceof DirectPrintError
        ? this.i18n.translate(`printing.direct.errors.${e.code}`, { detail: e.message })
        : apiErrorMessage(this.i18n, e);
    this.toast.add({
      severity: 'error',
      summary: this.i18n.translate('printing.direct.failed'),
      detail,
      life: 6000,
    });
  }
}
