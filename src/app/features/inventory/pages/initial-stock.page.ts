// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { BranchScope } from '@shared/state/branch-scope';
import { BranchSelectComponent } from '@shared/ui/branch-select/branch-select.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { downloadCsv } from '@shared/util/csv';
import { uuid7 } from '@shared/util/uuid7';
import {
  INITIAL_STOCK_MAX_BYTES,
  INITIAL_STOCK_MAX_ROWS,
  INITIAL_STOCK_TEMPLATE,
  RowError,
  toRowErrors,
  validateInitialStockFile,
} from '../data/initial-stock';
import { InventoryApi } from '../data/inventory.api';
import { InitialStockResult } from '../data/models';

/** INV-01: opening stock from a CSV (sku, quantity, unit_cost). All or nothing, synchronous. */
@Component({
  selector: 'app-initial-stock-page',
  imports: [
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    BranchSelectComponent,
    PageHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'inventory.initial.title' | transloco"
      [subtitle]="'inventory.initial.subtitle' | transloco"
    >
      <p-button
        icon="pi pi-file"
        severity="secondary"
        [outlined]="true"
        [label]="'inventory.initial.template' | transloco"
        data-testid="initial-template"
        (onClick)="downloadTemplate()"
      />
    </app-page-header>

    <div class="toolbar"><app-branch-select /></div>

    <section class="panel form-stack">
      <h2>{{ 'inventory.initial.columns' | transloco }}</h2>
      <ul class="cols">
        <li><code>sku</code> — {{ 'inventory.initial.colSku' | transloco }}</li>
        <li><code>quantity</code> — {{ 'inventory.initial.colQuantity' | transloco }}</li>
        <li><code>unit_cost</code> — {{ 'inventory.initial.colCost' | transloco }}</li>
      </ul>
      <small class="field-hint">{{
        'inventory.initial.rules' | transloco: { rows: maxRows, mb: maxMb }
      }}</small>

      <div class="form-field">
        <label for="init-file">{{ 'inventory.initial.file' | transloco }}</label>
        <input
          id="init-file"
          type="file"
          accept=".csv,text/csv"
          data-testid="initial-file"
          (change)="onFile($event)"
        />
      </div>
      <div>
        <p-button
          icon="pi pi-upload"
          [label]="'inventory.initial.upload' | transloco"
          [disabled]="!file()"
          [loading]="busy()"
          data-testid="initial-upload"
          (onClick)="upload()"
        />
      </div>
    </section>

    @if (error()) {
      <p-message severity="error" data-testid="initial-error">{{ error() }}</p-message>
    }
    @if (result(); as r) {
      <p-message severity="success" data-testid="initial-result">
        {{ 'inventory.initial.done' | transloco: { rows: r.rows, applied: r.applied } }}
        <a routerLink="/inventory/stock">{{ 'inventory.initial.viewStock' | transloco }}</a>
      </p-message>
    }
    @if (rowErrors().length) {
      <div class="panel">
        <p-table [value]="rowErrors()" styleClass="stack-table" data-testid="initial-errors">
          <ng-template #header>
            <tr>
              <th>{{ 'inventory.initial.row' | transloco }}</th>
              <th>{{ 'inventory.initial.column' | transloco }}</th>
              <th>{{ 'inventory.initial.problem' | transloco }}</th>
            </tr>
          </ng-template>
          <ng-template #body let-e>
            <tr>
              <td [attr.data-label]="'inventory.initial.row' | transloco">{{ e.row ?? '—' }}</td>
              <td [attr.data-label]="'inventory.initial.column' | transloco">
                <code>{{ e.column }}</code>
              </td>
              <td [attr.data-label]="'inventory.initial.problem' | transloco">
                {{ describe(e) }}
              </td>
            </tr>
          </ng-template>
        </p-table>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .cols {
      margin: 0;
      padding-left: 1.25rem;
    }
    h2 {
      font-size: 1.1rem;
      margin: 0;
    }
    p-message,
    .panel {
      display: block;
      margin-top: 1rem;
    }
  `,
})
export class InitialStockPage {
  private readonly api = inject(InventoryApi);
  private readonly i18n = inject(TranslocoService);
  private readonly scope = inject(BranchScope);

  protected readonly maxRows = INITIAL_STOCK_MAX_ROWS;
  protected readonly maxMb = INITIAL_STOCK_MAX_BYTES / (1024 * 1024);
  protected readonly file = signal<File | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<InitialStockResult | null>(null);
  protected readonly rowErrors = signal<RowError[]>([]);

  /** One Idempotency-Key per chosen file: a retry of the same upload is the same operation. */
  private key = uuid7();

  protected downloadTemplate(): void {
    downloadCsv('initial-stock-template.csv', INITIAL_STOCK_TEMPLATE);
  }

  protected onFile(e: Event): void {
    const f = (e.target as HTMLInputElement).files?.[0] ?? null;
    this.result.set(null);
    this.rowErrors.set([]);
    this.error.set(null);
    this.file.set(null);
    this.key = uuid7();
    if (!f) return;
    const issue = validateInitialStockFile(f);
    if (issue) {
      this.error.set(
        this.i18n.translate(`inventory.initial.fileIssue.${issue}`, { mb: this.maxMb }),
      );
      (e.target as HTMLInputElement).value = '';
      return;
    }
    this.file.set(f);
  }

  protected async upload(): Promise<void> {
    const f = this.file();
    if (!f || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    this.result.set(null);
    this.rowErrors.set([]);
    try {
      this.result.set(
        await firstValueFrom(this.api.importInitialStock(f, this.scope.branchId(), this.key)),
      );
      this.key = uuid7();
    } catch (e) {
      if (isApiError(e)) {
        this.rowErrors.set(toRowErrors(e.fieldErrors));
        // A definite answer: the next attempt (after fixing the file) is a new operation.
        if (e.status > 0 && e.status < 500) this.key = uuid7();
      }
      this.error.set(
        isApiError(e) && e.code === 'FILE_TOO_LARGE'
          ? this.i18n.translate('inventory.initial.fileIssue.FILE_TOO_LARGE', { mb: this.maxMb })
          : apiErrorMessage(this.i18n, e),
      );
    } finally {
      this.busy.set(false);
    }
  }

  protected describe(e: RowError): string {
    const key = `apiErrors.${e.code}`;
    const t = this.i18n.translate(key);
    return t !== key ? t : e.message;
  }
}
