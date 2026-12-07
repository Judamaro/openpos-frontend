// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { BranchScope } from '@shared/state/branch-scope';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { PurchaseLinesEditorComponent } from '../components/purchase-lines-editor.component';
import { GoodsReceiptsApi } from '../data/goods-receipts.api';
import { CreateGoodsReceiptRequest } from '../data/models';
import {
  LineDraft,
  PURCHASE_LIMITS,
  lineIssues,
  toReceiptLines,
  tooManyLines,
} from '../data/purchase-lines';
import { SupplierLookup } from '../data/supplier-lookup';
import { SuppliersApi } from '../data/suppliers.api';

/**
 * COM-03: a direct receipt (goods that arrive without a purchase order; `purchasing.receipts.direct`). It is saved
 * as a DRAFT and posted from its page.
 */
@Component({
  selector: 'app-goods-receipt-form-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    TextareaModule,
    PageHeaderComponent,
    PurchaseLinesEditorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'purchasing.receipts.newDirect' | transloco"
      [subtitle]="'purchasing.receipts.newDirectSubtitle' | transloco"
    >
      <p-button
        icon="pi pi-arrow-left"
        severity="secondary"
        [text]="true"
        [label]="'purchasing.receipts.back' | transloco"
        routerLink="/purchasing/receipts"
      />
    </app-page-header>

    @if (suppliers.error()) {
      <p-message severity="error">{{ 'purchasing.orders.suppliersError' | transloco }}</p-message>
    }

    <form class="form-stack panel" (ngSubmit)="save()" novalidate>
      <div class="form-grid">
        <div class="form-field">
          <label for="gr-supplier">{{ 'purchasing.orders.supplier' | transloco }} *</label>
          <p-select
            inputId="gr-supplier"
            name="supplier"
            [options]="suppliers.active()"
            optionLabel="name"
            optionValue="id"
            [filter]="true"
            filterBy="name"
            [ngModel]="supplierId()"
            (ngModelChange)="supplierId.set($event)"
            [placeholder]="'purchasing.orders.supplierPlaceholder' | transloco"
            appendTo="body"
            [fluid]="true"
            [disabled]="busy()"
            data-testid="gr-supplier"
          />
          @if (submitted() && !supplierId()) {
            <small class="field-error" role="alert">{{
              'purchasing.orders.supplierRequired' | transloco
            }}</small>
          }
        </div>
        @if (scope.canChoose()) {
          <div class="form-field">
            <label for="gr-branch">{{ 'purchasing.orders.branch' | transloco }}</label>
            <p-select
              inputId="gr-branch"
              name="branch"
              [options]="scope.branches()"
              optionLabel="name"
              optionValue="id"
              [ngModel]="branchId()"
              [disabled]="busy()"
              (ngModelChange)="branchId.set($event)"
              appendTo="body"
              [fluid]="true"
            />
          </div>
        }
        <div class="form-field">
          <label for="gr-invoice">{{ 'purchasing.receipts.invoice' | transloco }}</label>
          <input
            pInputText
            id="gr-invoice"
            name="invoice"
            autocomplete="off"
            [maxlength]="limits.invoiceNumber"
            [ngModel]="invoice()"
            (ngModelChange)="invoice.set($event)"
            [disabled]="busy()"
            data-testid="gr-invoice"
          />
        </div>
        <div class="form-field wide">
          <label for="gr-note">{{ 'purchasing.receipts.note' | transloco }}</label>
          <textarea
            pTextarea
            id="gr-note"
            name="note"
            rows="2"
            [maxlength]="limits.note"
            [ngModel]="note()"
            [disabled]="busy()"
            (ngModelChange)="note.set($event)"
          ></textarea>
        </div>
      </div>

      <section>
        <h2>{{ 'purchasing.lines.title' | transloco }}</h2>
        <app-purchase-lines-editor
          [(lines)]="lines"
          [showErrors]="submitted()"
          [disabled]="busy()"
        />
      </section>

      @if (error(); as e) {
        <p-message severity="error" data-testid="gr-form-error">{{ e }}</p-message>
      }
      <div class="actions">
        <p-button
          type="submit"
          icon="pi pi-check"
          [label]="'purchasing.receipts.saveDraft' | transloco"
          [loading]="busy()"
          data-testid="gr-save"
        />
      </div>
    </form>
  `,
  styles: `
    .wide {
      grid-column: 1 / -1;
    }
    .field-error {
      color: var(--app-danger-text);
    }
    h2 {
      font-size: 1.05rem;
      margin: 0 0 0.5rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
    }
  `,
})
export class GoodsReceiptFormPage {
  private readonly api = inject(GoodsReceiptsApi);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  protected readonly scope = inject(BranchScope);

  protected readonly limits = PURCHASE_LIMITS;
  protected readonly suppliers = new SupplierLookup(inject(SuppliersApi));
  protected readonly supplierId = signal<string | null>(null);
  protected readonly branchId = signal<string | null>(this.scope.branchId());
  protected readonly invoice = signal('');
  protected readonly note = signal('');
  protected readonly lines = signal<LineDraft[]>([]);
  protected readonly submitted = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.scope.ensureLoaded();
    void this.suppliers.load();
  }

  protected async save(): Promise<void> {
    if (this.busy()) return;
    this.submitted.set(true);
    this.error.set(null);
    const supplier = this.supplierId();
    const lines = this.lines();
    if (!supplier || !lines.length || tooManyLines(lines) || Object.keys(lineIssues(lines)).length)
      return;
    const body: CreateGoodsReceiptRequest = { supplier_id: supplier, lines: toReceiptLines(lines) };
    const branch = this.branchId();
    if (branch) body.branch_id = branch;
    if (this.invoice().trim()) body.supplier_invoice_number = this.invoice().trim();
    if (this.note().trim()) body.note = this.note().trim();
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.api.create(body));
      await this.router.navigate(['/purchasing/receipts', r.id]);
    } catch (e) {
      const msg = apiErrorMessage(this.i18n, e);
      const f = isApiError(e) ? e.fieldErrors[0] : undefined;
      this.error.set(f ? `${msg} (${f.field}: ${f.message})` : msg);
    } finally {
      this.busy.set(false);
    }
  }
}
