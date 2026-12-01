// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, computed, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { OverrideService } from '@core/override/override.service';
import { BusinessSettingsLoader } from '@core/settings/business-settings.loader';
import { CurrentCashSessionStore } from '@shared/cash/current-cash-session.store';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import {
  CompleteSaleRequest,
  DiscountRequest,
  Sale,
  SaleLine,
  UpdateLineRequest,
} from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { SubmitAttempt } from '@shared/util/submit-attempt';
import { toFixedDecimal } from '@shared/util/decimal';
import { CustomerSearchResult } from '@shared/customers/customer.models';
import { PosVariant } from '../data/models';
import { PosApi } from '../data/pos.api';

const SALE_KEY = 'openpos.pos.sale';

/** What `addCode` found. */
export type ScanResult =
  | { kind: 'added'; sale: Sale }
  | { kind: 'prompt'; variant: PosVariant }
  | { kind: 'notFound'; code: string }
  | { kind: 'ambiguous'; code: string }
  | { kind: 'failed' };

export interface PendingCustomer {
  id: string;
  name: string;
  isSystem: boolean;
}

export const asCustomer = (c: CustomerSearchResult): PendingCustomer => ({
  id: c.id,
  name: c.full_name,
  isSystem: c.is_system,
});

function readStoredSaleId(): string | null {
  try {
    return sessionStorage.getItem(SALE_KEY);
  } catch {
    return null;
  }
}
function writeStoredSaleId(id: string | null): void {
  try {
    if (id) sessionStorage.setItem(SALE_KEY, id);
    else sessionStorage.removeItem(SALE_KEY);
  } catch {
    /* storage unavailable: no recovery after a reload */
  }
}

/**
 * State of the sale being rung up. The DRAFT is created lazily with the first line (`POST /sales`, Idempotency-Key,
 * client UUID v7); every mutation sends `If-Match: <sale.version>` and replaces `sale` with the recalculated server DTO
 * (totals and taxes are never computed on the client). Mutations are serialized so rapid scans never race on the version.
 * Provided per POS route (not root).
 */
@Injectable()
export class PosStore {
  private readonly sales = inject(SalesApi);
  private readonly pos = inject(PosApi);
  private readonly overrides = inject(OverrideService);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly cash = inject(CurrentCashSessionStore);
  private readonly settings = inject(BusinessSettingsLoader);

  /** The DRAFT in progress (null until the first line is added). */
  readonly sale = signal<Sale | null>(null);
  /** Customer chosen before the draft exists (sent in `POST /sales`). */
  readonly pendingCustomer = signal<PendingCustomer | null>(null);
  /** Sale just completed: the page shows its receipt until "Nueva venta". */
  readonly completed = signal<Sale | null>(null);
  readonly selectedLineId = signal<string | null>(null);
  readonly pending = signal(0);
  /** Last error of a mutation (dialogs that show errors inline read it). */
  readonly lastError = signal<unknown>(null);

  readonly busy = computed(() => this.pending() > 0);
  readonly lines = computed(() => this.sale()?.lines ?? []);
  readonly itemCount = computed(() =>
    this.lines().reduce((n, l) => n + (l.sell_by === 'UNIT' ? Number(l.quantity) : 1), 0),
  );
  readonly selectedLine = computed<SaleLine | null>(
    () => this.lines().find((l) => l.id === this.selectedLineId()) ?? null,
  );
  readonly customerName = computed(
    () => this.sale()?.customer?.display_name ?? this.pendingCustomer()?.name ?? null,
  );
  readonly hasCustomer = computed(() => {
    const c = this.sale()?.customer;
    return c ? !c.is_system : !!this.pendingCustomer() && !this.pendingCustomer()?.isSystem;
  });

  private tail: Promise<unknown> = Promise.resolve();
  private readonly createAttempt = new SubmitAttempt();
  private readonly completeAttempt = new SubmitAttempt();
  private completeFingerprint = '';

  // ---- plumbing ---------------------------------------------------------------------------------------------------

  /** Runs `fn` after every earlier mutation finished. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    this.pending.update((n) => n + 1);
    const result = this.tail.then(fn);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result.finally(() => this.pending.update((n) => n - 1));
  }

  private setSale(s: Sale): void {
    if (s.status !== 'DRAFT') {
      this.dropSale();
      return;
    }
    this.sale.set(s);
    writeStoredSaleId(s.id);
    void this.settings.applyCurrency(s.currency);
  }

  private dropSale(): void {
    this.sale.set(null);
    this.selectedLineId.set(null);
    writeStoredSaleId(null);
  }

  private async ensureSale(): Promise<Sale> {
    const current = this.sale();
    if (current) return current;
    const attempt = this.createAttempt.get();
    try {
      const created = await firstValueFrom(
        this.sales.create(
          { id: attempt.id, customer_id: this.pendingCustomer()?.id ?? null },
          attempt.key,
        ),
      );
      this.createAttempt.reset();
      this.setSale(created);
      return created;
    } catch (e) {
      this.createAttempt.failed(e);
      throw e;
    }
  }

  /** Shows an error as a toast and handles the codes that change the state of the screen. */
  notify(e: unknown): void {
    this.lastError.set(e);
    if (isApiError(e)) {
      if (e.code === 'NO_OPEN_CASH_SESSION' || e.code === 'CASH_SESSION_CLOSED') {
        void this.cash.refresh();
      }
      if (e.code === 'SALE_NOT_EDITABLE') {
        this.dropSale();
      }
    }
    this.toast.add({
      severity: isVersionConflict(e) ? 'warn' : 'error',
      summary: this.i18n.translate(isVersionConflict(e) ? 'pos.versionConflict' : 'pos.error'),
      detail: apiErrorMessage(this.i18n, e),
      life: 6000,
    });
  }

  /** Runs one cart mutation: creates the draft when needed, applies the returned sale, reports errors. */
  private async mutate(
    op: (sale: Sale) => Promise<Sale>,
    opts: { create?: boolean; inline?: boolean } = {},
  ): Promise<Sale | null> {
    this.lastError.set(null);
    return this.enqueue(async () => {
      try {
        const base = opts.create ? await this.ensureSale() : this.sale();
        if (!base) return null;
        const next = await op(base);
        this.setSale(next);
        return next;
      } catch (e) {
        if (isVersionConflict(e)) await this.reload();
        if (opts.inline && !isVersionConflict(e)) this.lastError.set(e);
        else this.notify(e);
        return null;
      }
    });
  }

  /** Re-reads the draft (after a 412 or a reload). */
  async reload(): Promise<void> {
    const id = this.sale()?.id;
    if (!id) return;
    try {
      this.setSale(await firstValueFrom(this.sales.get(id)));
    } catch {
      this.dropSale();
    }
  }

  /** Recovers an in-progress DRAFT after a page reload. */
  async restore(): Promise<void> {
    const id = readStoredSaleId();
    if (!id || this.sale()) return;
    try {
      const s = await firstValueFrom(this.sales.get(id));
      if (s.status === 'DRAFT') this.setSale(s);
      else writeStoredSaleId(null);
    } catch {
      writeStoredSaleId(null);
    }
  }

  // ---- cart operations ----------------------------------------------------------------------------------------------

  private selectAdded(sale: Sale | null, variantId: string): void {
    if (!sale) return;
    const line = [...sale.lines].reverse().find((l) => l.variant_id === variantId);
    if (line) this.selectedLineId.set(line.id);
  }

  /** Adds a variant picked from the grid (quantity for WEIGHT products comes from the prompt). */
  async addVariant(variant: PosVariant, quantity?: string): Promise<boolean> {
    const sale = await this.mutate(
      (s) =>
        firstValueFrom(
          this.sales.addLine(s.id, s.version, {
            variant_id: variant.id,
            ...(quantity ? { quantity: toFixedDecimal(quantity, 3) ?? quantity } : {}),
          }),
        ),
      { create: true },
    );
    this.selectAdded(sale, variant.id);
    return !!sale;
  }

  /**
   * Scanned code: `GET /pos/lookup` first (a draft is not created for an unknown code), then the line is added by
   * variant id, or by `code` when the barcode embeds a weight/price so the backend applies it. Scanning the same product again adds to the existing line (the
   * backend merges lines with the same variant and price).
   */
  async addCode(code: string): Promise<ScanResult> {
    return this.enqueue<ScanResult>(async () => {
      try {
        const found = await firstValueFrom(this.pos.lookup(code));
        const embedded = found.embedded_quantity || found.embedded_price;
        if (found.variant.sell_by === 'WEIGHT' && !embedded) {
          return { kind: 'prompt', variant: found.variant };
        }
        const base = await this.ensureSale();
        // Without an embedded weight/price the line is added by variant id: the backend's card-number filter
        // rejects any 13–19 digit `code` that passes Luhn, which includes ~1 in 10 valid EAN-13 barcodes.
        const body = embedded ? { code } : { variant_id: found.variant.id };
        const next = await firstValueFrom(this.sales.addLine(base.id, base.version, body));
        this.setSale(next);
        this.selectAdded(next, found.variant.id);
        return { kind: 'added', sale: next };
      } catch (e) {
        if (isApiError(e) && e.code === 'CODE_NOT_FOUND') return { kind: 'notFound', code };
        if (isApiError(e) && e.code === 'CODE_AMBIGUOUS') return { kind: 'ambiguous', code };
        if (isVersionConflict(e)) await this.reload();
        this.notify(e);
        return { kind: 'failed' };
      }
    });
  }

  patchLine(line: SaleLine, patch: UpdateLineRequest, opts: { inline?: boolean } = {}) {
    return this.mutate(
      (s) =>
        firstValueFrom(
          patch.unit_price !== undefined
            ? this.overrides.run(
                (overrideToken) =>
                  this.sales.updateLine(s.id, line.id, s.version, patch, { overrideToken }),
                {
                  permission: 'sales.price.override',
                  context: { sale_id: s.id, line_id: line.id },
                },
              )
            : this.sales.updateLine(s.id, line.id, s.version, patch),
        ),
      opts,
    );
  }

  /** Sets the quantity (decimal string, 3 places on the wire); a quantity of 0 or less removes the line. */
  async setQuantity(line: SaleLine, quantity: string): Promise<boolean> {
    const q = toFixedDecimal(quantity, 3);
    if (!q) return false;
    if (Number(q) <= 0) return this.removeLine(line);
    return !!(await this.patchLine(line, { quantity: q }));
  }

  async setPrice(line: SaleLine, unitPrice: string, opts: { inline?: boolean } = {}) {
    const p = toFixedDecimal(unitPrice);
    return p ? !!(await this.patchLine(line, { unit_price: p }, opts)) : false;
  }

  async removeLine(line: SaleLine): Promise<boolean> {
    const sale = await this.mutate((s) =>
      firstValueFrom(
        this.overrides.run(
          (overrideToken) => this.sales.removeLine(s.id, line.id, s.version, { overrideToken }),
          { permission: 'sales.line.remove_after_print', context: { sale_id: s.id } },
        ),
      ),
    );
    if (sale && this.selectedLineId() === line.id) this.selectedLineId.set(null);
    return !!sale;
  }

  async setLineDiscount(line: SaleLine, body: DiscountRequest): Promise<boolean> {
    return !!(await this.mutate(
      (s) =>
        firstValueFrom(
          this.overrides.run(
            (overrideToken) =>
              this.sales.setLineDiscount(s.id, line.id, s.version, body, { overrideToken }),
            {
              permission: 'sales.discount.apply_above_limit',
              context: { sale_id: s.id, line_id: line.id },
            },
          ),
        ),
      { inline: true },
    ));
  }

  async clearLineDiscount(line: SaleLine): Promise<boolean> {
    return !!(await this.mutate((s) =>
      firstValueFrom(this.sales.clearLineDiscount(s.id, line.id, s.version)),
    ));
  }

  async setDocumentDiscount(body: DiscountRequest): Promise<boolean> {
    return !!(await this.mutate(
      (s) =>
        firstValueFrom(
          this.overrides.run(
            (overrideToken) =>
              this.sales.setDocumentDiscount(s.id, s.version, body, { overrideToken }),
            { permission: 'sales.discount.apply_above_limit', context: { sale_id: s.id } },
          ),
        ),
      { inline: true },
    ));
  }

  async clearDocumentDiscount(): Promise<boolean> {
    return !!(await this.mutate((s) =>
      firstValueFrom(this.sales.clearDocumentDiscount(s.id, s.version)),
    ));
  }

  /** Attaches the customer; before the first line it is remembered and sent with `POST /sales`. */
  async setCustomer(c: PendingCustomer | null): Promise<boolean> {
    if (!this.sale()) {
      this.pendingCustomer.set(c);
      return true;
    }
    if (!c) return true;
    return !!(await this.mutate((s) =>
      firstValueFrom(this.sales.setCustomer(s.id, s.version, c.id)),
    ));
  }

  /** `POST /sales/{id}/discard`; the caller confirms first. */
  async discard(): Promise<boolean> {
    const current = this.sale();
    if (!current) {
      this.reset();
      return true;
    }
    return this.enqueue(async () => {
      try {
        const s = this.sale();
        if (s) await firstValueFrom(this.sales.discard(s.id, s.version));
        this.reset();
        return true;
      } catch (e) {
        if (isVersionConflict(e)) await this.reload();
        this.notify(e);
        return false;
      }
    });
  }

  // ---- checkout -----------------------------------------------------------------------------------------------------

  /**
   * `POST /sales/{id}/complete` (If-Match + Idempotency-Key). The key is kept while the outcome is unknown (network
   * failure, 5xx) and when a supervisor override retries; it is renewed after a definite answer or when the payload changes.
   * Errors propagate to the checkout dialog, which shows them inline.
   */
  complete(request: CompleteSaleRequest): Promise<Sale> {
    return this.enqueue(async () => {
      const sale = this.sale();
      if (!sale) throw new Error('No sale in progress');
      const fingerprint = `${sale.id}:${sale.version}:${JSON.stringify(request)}`;
      if (fingerprint !== this.completeFingerprint) {
        this.completeAttempt.reset();
        this.completeFingerprint = fingerprint;
      }
      const { key } = this.completeAttempt.get();
      try {
        const done = await firstValueFrom(
          this.overrides.run(
            (overrideToken) =>
              this.sales.complete(sale.id, sale.version, request, key, { overrideToken }),
            { context: { sale_id: sale.id } },
          ),
        );
        this.completeAttempt.reset();
        this.completeFingerprint = '';
        this.dropSale();
        this.pendingCustomer.set(null);
        this.completed.set(done);
        return done;
      } catch (e) {
        this.completeAttempt.failed(e);
        if (isVersionConflict(e)) await this.reload();
        throw e;
      }
    });
  }

  /** Clears everything for the next customer and refreshes the cash session. */
  async newSale(): Promise<void> {
    this.reset();
    await this.cash.refresh();
  }

  reset(): void {
    this.dropSale();
    this.pendingCustomer.set(null);
    this.completed.set(null);
    this.createAttempt.reset();
    this.completeAttempt.reset();
    this.completeFingerprint = '';
  }
}
