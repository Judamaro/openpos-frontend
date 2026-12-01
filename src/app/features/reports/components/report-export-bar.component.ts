// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { QueryValue } from '@core/api/api-client';
import { AuthStore } from '@core/auth/auth.store';
import { ExportJobPoller } from '@shared/exports/export-job-poller';
import { ExportStatusComponent } from '@shared/exports/export-status.component';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { saveResponse } from '@shared/util/download';
import { ExportChoice } from '../data/report-query';
import { CsvDelimiter, ExportFormat, PdfPageSize } from '../data/report-models';
import { ReportsApi } from '../data/reports.api';

/**
 * CSV / PDF export of the report that was last run (`filters` are the APPLIED query params, `null` = nothing to export).
 * 200 -> the file is saved; 202 -> the export job is followed with `ExportJobPoller` and downloaded when ready.
 * Hidden without `reports.export`.
 */
@Component({
  selector: 'app-report-export-bar',
  imports: [FormsModule, TranslocoPipe, ButtonModule, SelectModule, ExportStatusComponent],
  providers: [ExportJobPoller],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (allowed()) {
      <div class="export-bar" data-testid="export-bar">
        <p-select
          [options]="delimiters()"
          optionLabel="label"
          optionValue="value"
          [(ngModel)]="delimiter"
          [ariaLabel]="'reports.export.delimiter' | transloco"
          appendTo="body"
          data-testid="export-delimiter"
        />
        <p-button
          type="button"
          icon="pi pi-file"
          severity="secondary"
          [outlined]="true"
          [label]="'reports.export.csv' | transloco"
          [disabled]="!filters() || busy()"
          data-testid="export-csv"
          (onClick)="run('csv')"
        />
        <p-select
          [options]="pageSizes"
          optionLabel="label"
          optionValue="value"
          [(ngModel)]="pageSize"
          [ariaLabel]="'reports.export.pageSize' | transloco"
          appendTo="body"
          data-testid="export-page-size"
        />
        <p-button
          type="button"
          icon="pi pi-file-pdf"
          severity="secondary"
          [outlined]="true"
          [label]="'reports.export.pdf' | transloco"
          [disabled]="!filters() || busy()"
          data-testid="export-pdf"
          (onClick)="run('pdf')"
        />
      </div>
      <app-export-status
        [state]="poller.state()"
        (cancelExport)="poller.cancel()"
        (retryExport)="retry()"
      />
    }
  `,
  styles: `
    .export-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }
  `,
})
export class ReportExportBarComponent {
  private readonly auth = inject(AuthStore);
  private readonly api = inject(ReportsApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  protected readonly poller = inject(ExportJobPoller);

  /** `/reports/sales`, `/reports/payments`, `/reports/cash-differences`... */
  readonly path = input.required<string>();
  /** Applied filters as query params builder (adds `format`...); `null` while nothing was run. */
  readonly filters = input<((e: ExportChoice) => Record<string, QueryValue>) | null>(null);
  /** File name (without extension) used when the server sends none. */
  readonly stem = input('report');

  protected delimiter: CsvDelimiter = 'comma';
  protected pageSize: PdfPageSize = 'a4';
  private readonly requesting = signal(false);
  private last: ExportFormat = 'csv';

  protected readonly allowed = computed(() => this.auth.hasPermission('reports.export'));
  protected readonly busy = computed(
    () =>
      this.requesting() ||
      this.poller.state().phase === 'polling' ||
      this.poller.state().phase === 'downloading',
  );
  protected readonly delimiters = computed(() =>
    (['comma', 'semicolon', 'tab', 'pipe'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`reports.export.delimiters.${value}`),
    })),
  );
  protected readonly pageSizes = [
    { value: 'a4', label: 'A4' },
    { value: 'letter', label: 'Letter' },
  ];

  protected retry(): void {
    this.run(this.last);
  }

  protected run(format: ExportFormat): void {
    const build = this.filters();
    if (!build || this.busy()) return;
    this.last = format;
    this.poller.reset();
    this.requesting.set(true);
    const params = build({ format, delimiter: this.delimiter, pageSize: this.pageSize });
    this.api.export(this.path(), params).subscribe({
      next: (outcome) => {
        this.requesting.set(false);
        const name = `${this.stem()}.${format}`;
        if (outcome.kind === 'file') saveResponse(outcome.response, name);
        else this.poller.start(outcome.jobId, name);
      },
      error: (e: unknown) => {
        this.requesting.set(false);
        this.toast.add({
          severity: 'error',
          summary: this.i18n.translate('reports.export.error'),
          detail: apiErrorMessage(this.i18n, e),
          life: 6000,
        });
      },
    });
  }
}
