// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { isApiError, isTransientError } from '@core/api/problem';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { BranchScope } from '@shared/state/branch-scope';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { PurchaseLinesEditorComponent } from '../components/purchase-lines-editor.component';
import { PurchaseOrder } from '../data/models';
import {
  LineDraft,
  OrderHeaderValue,
  PURCHASE_LIMITS,
  expectedCleared,
  lineIssues,
  linesChanged,
  mergeLineEdits,
  conflictingLines,
  tooManyLines,
  orderHeaderValue,
  orderLineDrafts,
  toCreateOrder,
  toPurchaseLines,
  toUpdateOrder,
} from '../data/purchase-lines';
import { PurchaseOrdersApi } from '../data/purchase-orders.api';
import { SupplierLookup } from '../data/supplier-lookup';
import { SuppliersApi } from '../data/suppliers.api';

/**
 * COM-02: a new purchase order, or the header and lines of a DRAFT one (`:id`). Lines without a cost take the
 * supplier's last cost, else the catalog cost, when saved.
 */
@Component({
  selector: 'app-purchase-order-form-page',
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
      [title]="(order() ? 'purchasing.orders.editTitle' : 'purchasing.orders.new') | transloco"
      [subtitle]="order()?.code ?? ('purchasing.orders.newSubtitle' | transloco)"
    >
      <p-button
        icon="pi pi-arrow-left"
        severity="secondary"
        [text]="true"
        [label]="'purchasing.orders.back' | transloco"
        [routerLink]="id() ? ['/purchasing/orders', id()] : '/purchasing/orders'"
      />
    </app-page-header>

    @if (loadError(); as e) {
      <p-message severity="error" data-testid="po-form-load-error">{{ e }}</p-message>
    }
    @if (error(); as e) {
      <p-message severity="error" data-testid="po-form-error">{{ e }}</p-message>
    }
    @if (suppliers.error()) {
      <p-message severity="error">{{ 'purchasing.orders.suppliersError' | transloco }}</p-message>
    }

    @if (ready()) {
      <form class="form-stack panel" (ngSubmit)="save()" novalidate>
        <div class="form-grid">
          <div class="form-field">
            <label for="po-supplier">{{ 'purchasing.orders.supplier' | transloco }} *</label>
            <p-select
              inputId="po-supplier"
              name="supplier"
              [options]="supplierOptions()"
              optionLabel="name"
              optionValue="id"
              [filter]="true"
              filterBy="name"
              [ngModel]="header().supplierId"
              (ngModelChange)="patchHeader({ supplierId: $event })"
              [placeholder]="'purchasing.orders.supplierPlaceholder' | transloco"
              appendTo="body"
              [fluid]="true"
              [disabled]="busy()"
              data-testid="po-supplier"
            />
            @if (submitted() && !header().supplierId) {
              <small class="field-error" role="alert">{{
                'purchasing.orders.supplierRequired' | transloco
              }}</small>
            }
          </div>
          @if (scope.canChoose()) {
            <div class="form-field">
              <label for="po-branch">{{ 'purchasing.orders.branch' | transloco }}</label>
              <p-select
                inputId="po-branch"
                name="branch"
                [options]="scope.branches()"
                optionLabel="name"
                optionValue="id"
                [ngModel]="header().branchId"
                (ngModelChange)="patchHeader({ branchId: $event })"
                appendTo="body"
                [fluid]="true"
                [disabled]="busy()"
                data-testid="po-branch"
              />
            </div>
          }
          <div class="form-field">
            <label for="po-expected">{{ 'purchasing.orders.expectedAt' | transloco }}</label>
            <input
              pInputText
              id="po-expected"
              name="expected"
              type="date"
              [ngModel]="header().expectedAt"
              (ngModelChange)="patchHeader({ expectedAt: $event ?? '' })"
              [disabled]="busy()"
              data-testid="po-expected"
            />
            @if (order() && expectedKept()) {
              <small class="field-hint">{{ 'purchasing.orders.expectedKept' | transloco }}</small>
            }
          </div>
          <div class="form-field wide">
            <label for="po-note">{{ 'purchasing.orders.note' | transloco }}</label>
            <textarea
              pTextarea
              id="po-note"
              name="note"
              rows="2"
              [maxlength]="limits.note"
              [ngModel]="header().note"
              (ngModelChange)="patchHeader({ note: $event })"
              [disabled]="busy()"
              data-testid="po-note"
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

        <div class="actions">
          <p-button
            type="submit"
            icon="pi pi-check"
            [label]="'common.save' | transloco"
            [loading]="busy()"
            data-testid="po-save"
          />
        </div>
      </form>
    }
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
      gap: 0.5rem;
    }
  `,
})
export class PurchaseOrderFormPage {
  private readonly api = inject(PurchaseOrdersApi);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  protected readonly scope = inject(BranchScope);

  /** Route param `:id` of the draft to edit; absent for a new order. */
  readonly id = input<string>();

  protected readonly limits = PURCHASE_LIMITS;
  protected readonly suppliers = new SupplierLookup(inject(SuppliersApi));
  protected readonly order = signal<PurchaseOrder | null>(null);
  protected readonly header = signal<OrderHeaderValue>(orderHeaderValue(null));
  protected readonly lines = signal<LineDraft[]>([]);
  private readonly originalLines = signal<LineDraft[]>([]);
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly submitted = signal(false);

  /** A new order is ready at once; a draft once it has loaded. */
  protected readonly ready = computed(() => !this.id() || !!this.order());
  protected readonly supplierOptions = computed(() =>
    this.suppliers.options(this.order()?.supplier_id ?? null),
  );
  protected readonly expectedKept = computed(() => {
    const o = this.order();
    return !!o && expectedCleared(this.header(), o);
  });

  constructor() {
    this.scope.ensureLoaded();
    void this.suppliers.load();
    effect(() => {
      const id = this.id();
      untracked(() => {
        this.order.set(null);
        this.loadError.set(null);
        this.error.set(null);
        this.submitted.set(false);
        if (id) void this.load(id);
        else {
          this.header.set({ ...orderHeaderValue(null), branchId: this.scope.branchId() });
          this.lines.set([]);
          this.originalLines.set([]);
        }
      });
    });
  }

  private async load(id: string): Promise<void> {
    try {
      const o = await firstValueFrom(this.api.get(id));
      if (id !== this.id()) return;
      if (o.status !== 'DRAFT') {
        this.loadError.set(this.i18n.translate('purchasing.orders.notDraft'));
        return;
      }
      this.adopt(o);
    } catch (e) {
      if (id === this.id()) this.loadError.set(apiErrorMessage(this.i18n, e));
    }
  }

  /** Takes the server's order as the baseline of the form. */
  private adopt(o: PurchaseOrder): void {
    this.order.set(o);
    this.header.set(orderHeaderValue(o));
    const drafts = orderLineDrafts(o.lines);
    this.lines.set(drafts);
    this.originalLines.set(drafts);
  }

  protected patchHeader(change: Partial<OrderHeaderValue>): void {
    if (this.busy()) return;
    this.header.update((h) => ({ ...h, ...change }));
  }

  protected async save(): Promise<void> {
    if (this.busy()) return;
    this.submitted.set(true);
    this.error.set(null);
    const h = this.header();
    const lines = this.lines();
    if (
      !h.supplierId ||
      !lines.length ||
      tooManyLines(lines) ||
      Object.keys(lineIssues(lines)).length
    )
      return;
    const id = this.id();
    // The baseline the edits were made against, bound to this save (the page may load another order meanwhile).
    const baseline = this.originalLines();
    const startedFrom = this.order();
    this.busy.set(true);
    try {
      const o = this.order();
      const saved = o
        ? await this.update(o, h, lines, baseline)
        : await firstValueFrom(this.api.create(toCreateOrder(h, lines)));
      if (id !== this.id()) return;
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
      await this.router.navigate(['/purchasing/orders', saved.id]);
    } catch (e) {
      if (id !== this.id()) return;
      const stale = isVersionConflict(e);
      this.error.set(stale ? this.i18n.translate('purchasing.orders.staleForm') : this.describe(e));
      // A draft whose save conflicted (412, 409) or whose outcome is unknown is read again before another save: the
      // form stays hidden (and saving off) until the reload settles, and for good if it fails or is no longer a draft.
      // Lines the user edited are kept on top of the reloaded order, to be reviewed and saved again; untouched lines
      // show the server's, so a header-only retry never rewrites lines someone else changed.
      if (id && (stale || isTransientError(e) || (isApiError(e) && e.status === 409))) {
        this.order.set(null);
        await this.load(id);
        if (id === this.id() && this.order()) {
          if (linesChanged(lines, baseline)) {
            const server = this.lines();
            const both = conflictingLines(server, lines, baseline);
            this.lines.set(mergeLineEdits(server, lines, baseline));
            if (both.length)
              this.error.update((msg) =>
                `${msg ?? ''} ${this.i18n.translate('purchasing.orders.lineConflicts', { skus: both.join(', ') })}`.trim(),
              );
          }
          // Header fields the user changed are kept as well (the write may not have committed); the rest is the
          // server's.
          if (startedFrom)
            this.header.update((x) => keepEdits(x, h, orderHeaderValue(startedFrom)));
        }
      }
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * The header (`PATCH`) and then the lines (`PUT`), each only when it changed; the second uses the version the
   * first returned. When the lines fail after the header was saved, the saved order becomes the baseline (keeping
   * the lines typed), so a retry sends only the lines.
   */
  private async update(
    o: PurchaseOrder,
    h: OrderHeaderValue,
    lines: LineDraft[],
    baseline: LineDraft[],
  ): Promise<PurchaseOrder> {
    let current = o;
    const patch = toUpdateOrder(h, current);
    if (patch) current = await firstValueFrom(this.api.update(current.id, current.version, patch));
    if (linesChanged(lines, baseline)) {
      try {
        current = await firstValueFrom(
          this.api.replaceLines(current.id, current.version, toPurchaseLines(lines)),
        );
      } catch (e) {
        // Only while the page still shows this order: a late failure never retargets the form.
        if (current !== o && o.id === this.id()) {
          this.order.set(current);
          this.header.set({ ...orderHeaderValue(current), expectedAt: h.expectedAt });
        }
        throw e;
      }
    }
    return current;
  }

  /** The error, with the first field error's message when the server named one. */
  private describe(e: unknown): string {
    const msg = apiErrorMessage(this.i18n, e);
    if (isApiError(e) && e.fieldErrors.length) {
      const f = e.fieldErrors[0];
      return `${msg} (${f.field}: ${f.message})`;
    }
    return msg;
  }
}

/** `server` with the fields where `typed` differs from `before` (what the user edited) taken from `typed`. */
function keepEdits(
  server: OrderHeaderValue,
  typed: OrderHeaderValue,
  before: OrderHeaderValue,
): OrderHeaderValue {
  const out = { ...server };
  for (const k of Object.keys(typed) as (keyof OrderHeaderValue)[]) {
    if (typed[k] !== before[k]) (out as Record<string, unknown>)[k] = typed[k];
  }
  return out;
}
