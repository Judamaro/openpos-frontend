// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, computed, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { firstValueFrom } from 'rxjs';
import { isApiError, isTransientError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { OverrideService } from '@core/override/override.service';
import { BusinessSettingsLoader } from '@core/settings/business-settings.loader';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { formatMoney } from '@shared/pipes/money.pipe';
import { CurrentCashSessionStore } from '@shared/cash/current-cash-session.store';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import {
  CompleteSaleRequest,
  DiscountRequest,
  Sale,
  SaleLine,
  SplitSaleRequest,
  StartLayawayRequest,
  UpdateLineRequest,
} from '@shared/sales/sale.models';
import { grossTotal } from '@shared/sales/sale-totals';
import { SalesApi } from '@shared/sales/sales.api';
import { SubmitAttempt, isOutcomeUnknown } from '@shared/util/submit-attempt';
import { fromBig, toBig, toFixedDecimal } from '@shared/util/decimal';
import { CustomerSearchResult } from '@shared/customers/customer.models';
import { hasModifiers } from '@shared/catalog/modifiers';
import { combinedDiscount } from '../data/discount-math';
import { PosVariant } from '../data/models';
import { PosApi } from '../data/pos.api';

const SALE_KEY = 'openpos.pos.sale';
/** The children of the bill being split (POS-05), charged one after the other. */
const SPLIT_KEY = 'openpos.pos.split';

/** The system customer "Consumidor final" (backend `CustomerIds.ConsumidorFinal`): a sale always has a customer. */
export const FINAL_CUSTOMER_ID = '01930000-0000-7000-8000-00000000c001';

/** Errors that change the screen (see `notify`): they always have their own toast. */
const SCREEN_CODES = ['NO_OPEN_CASH_SESSION', 'CASH_SESSION_CLOSED', 'SALE_NOT_EDITABLE'];

/** What `addCode` found. */
export type ScanResult =
  | { kind: 'added'; sale: Sale }
  | { kind: 'prompt'; variant: PosVariant }
  /** The product has modifier groups (CAT-05): add it again by `code` with the options the cashier picks. */
  | { kind: 'modifiers'; variant: PosVariant; code: string; embedded: boolean }
  | { kind: 'notFound'; code: string }
  | { kind: 'ambiguous'; code: string }
  /** Nothing was added. `code` comes when the cashier has not been told yet: the page shows it with a way to retry. */
  | { kind: 'failed'; code?: string; reason?: string };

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

/** A removed line that can be added back exactly as it was without asking a supervisor. */
export const canRestoreLine = (l: SaleLine): boolean => !l.unit_price_overridden && !l.discount;

/** The sale is known not to exist (404); any other failure says nothing about it. */
const isGone = (e: unknown): boolean => isApiError(e) && e.status === 404;

function readStoredSaleId(): string | null {
  try {
    return sessionStorage.getItem(SALE_KEY);
  } catch {
    return null;
  }
}
function readStoredSplit(): string[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(SPLIT_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function writeStoredSplit(ids: string[]): void {
  try {
    if (ids.length) sessionStorage.setItem(SPLIT_KEY, JSON.stringify(ids));
    else sessionStorage.removeItem(SPLIT_KEY);
  } catch {
    /* storage unavailable: the parts stay as drafts of the register */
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
 * (totals and taxes are never computed on the client). Mutations are serialized so rapid scans never race on the version,
 * and each applies to the sale that was on screen when the cashier acted: if a restore, resume, split or next bill put
 * another one there meanwhile, the queued input is dropped with a warning. Provided per POS route (not root).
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
  private readonly business = inject(BusinessSettingsStore);
  private readonly auth = inject(AuthStore);

  /** The DRAFT in progress (null until the first line is added). */
  readonly sale = signal<Sale | null>(null);
  /** Customer chosen before the draft exists (sent in `POST /sales`). */
  readonly pendingCustomer = signal<PendingCustomer | null>(null);
  /** Sale just completed (or a layaway just started): the page shows its receipt until "Nueva venta". */
  readonly completed = signal<Sale | null>(null);
  readonly selectedLineId = signal<string | null>(null);
  /** The line last added to or stepped, also when only its quantity changed (a new object each time). */
  readonly lastAdded = signal<{ lineId: string } | null>(null);
  /**
   * Products of this sale whose stock is checked when charging, as they were when added (by variant): the cart warns
   * about the ones that will not go through.
   */
  readonly checkedStock = signal<Record<string, PosVariant>>({});
  readonly pending = signal(0);
  /** Last error of a mutation (dialogs that show errors inline read it). */
  readonly lastError = signal<unknown>(null);
  /** The parts of a split bill (POS-05), in order; empty when no split is in progress. */
  readonly splitParts = signal<string[]>(readStoredSplit());
  /** Which part of the split is on screen, or was just charged (1-based), and how many there are; or null. */
  readonly splitInfo = computed(() => {
    const ids = this.splitParts();
    const i = ids.indexOf((this.sale() ?? this.completed())?.id ?? '');
    return i < 0 ? null : { part: i + 1, total: ids.length };
  });
  /** A split has bills still to charge (on screen or not): no other split starts until it ends. */
  readonly splitPending = computed(() => this.splitParts().length > 0);
  /** The next bill of the split could not be read (offline, server error): the POS offers to retry. */
  readonly splitStalled = signal(false);

  readonly busy = computed(() => this.pending() > 0);
  readonly lines = computed(() => this.sale()?.lines ?? []);
  /** Modifier sub-lines (CAT-05) are not items: they follow their parent line. */
  readonly itemCount = computed(() =>
    this.lines()
      .filter((l) => !l.is_modifier)
      .reduce((n, l) => n + (l.sell_by === 'UNIT' ? Number(l.quantity) : 1), 0),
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

  /** Grows when this till parks or resumes a sale: the count of parked ones changed. */
  readonly parkedChanges = signal(0);

  private tail: Promise<unknown> = Promise.resolve();
  private readonly createAttempt = new SubmitAttempt();
  private readonly completeAttempt = new SubmitAttempt();
  private completeFingerprint = '';
  private readonly layawayAttempt = new SubmitAttempt();
  private layawayFingerprint = '';
  private readonly splitAttempt = new SubmitAttempt();
  private splitFingerprint = '';
  /** Bumped each time `showSale` replaces what is on screen or `dropSale` clears it (not when a draft is created or edited). */
  private screen = 0;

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
      const wasOnScreen = this.sale()?.id === s.id || readStoredSaleId() === s.id;
      this.dropSale();
      // The charge or the deposit went through but its answer was lost (or the page reloaded): the sale already holds
      // the customer's money and the stock, so its receipt is shown as if the answer had arrived.
      if ((s.status === 'COMPLETED' || s.status === 'PARTIALLY_PAID') && wasOnScreen) {
        this.pendingCustomer.set(null);
        this.completed.set(s);
      }
      // The split went through but its answer was lost (or the page reloaded): its bills are taken up from the parent.
      if (s.status === 'SPLIT' && s.split_into?.length) this.adoptSplit(s.split_into);
      return;
    }
    this.sale.set(s);
    writeStoredSaleId(s.id);
    void this.settings.applyCurrency(s.currency);
  }

  /**
   * Puts on screen a sale that did not come from the cashier's own input (restore, resume, split, next bill): input
   * queued before it showed up is not applied to it (see `mutate`).
   */
  private showSale(s: Sale): void {
    this.screen++;
    this.setSale(s);
    if (!this.selectedLine()) this.selectLast();
  }

  /** Selects the last line, the one + and - act on. */
  selectLast(): void {
    this.selectedLineId.set(
      this.lines()
        .filter((l) => !l.is_modifier)
        .at(-1)?.id ?? null,
    );
  }

  /** Moves the selection one line up or down, stopping at the ends; with none selected, it starts at the last one. */
  moveSelection(dir: 1 | -1): void {
    const lines = this.lines().filter((l) => !l.is_modifier);
    const at = lines.findIndex((l) => l.id === this.selectedLineId());
    if (at < 0) return this.selectLast();
    this.selectedLineId.set(lines[Math.min(lines.length - 1, Math.max(0, at + dir))].id);
  }

  /**
   * Captures the sale on screen when the cashier acts; the returned check fails (with a notice) if another one took its
   * place. A step that asks something first (the modifier picker) captures it when it opens and hands it to the add.
   */
  onScreen(): () => boolean {
    const screen = this.screen;
    return () => {
      if (screen === this.screen) return true;
      this.toast.add({
        severity: 'warn',
        summary: this.i18n.translate('pos.screenChanged'),
        life: 6000,
      });
      return false;
    };
  }

  /** Clears the screen; input queued while the cleared sale was shown is not applied to whatever comes next. */
  private dropSale(): void {
    if (this.sale()) this.screen++;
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

  /** Shows an error as a toast (unless `quiet`) and handles the codes that change the state of the screen. */
  notify(e: unknown, quiet = false): void {
    this.lastError.set(e);
    if (isApiError(e)) {
      if (e.code === 'NO_OPEN_CASH_SESSION' || e.code === 'CASH_SESSION_CLOSED') {
        void this.cash.refresh();
      }
      if (e.code === 'SALE_NOT_EDITABLE') {
        this.dropSale();
      }
    }
    if (quiet) return;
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
    opts: { create?: boolean; inline?: boolean; same?: () => boolean } = {},
  ): Promise<Sale | null> {
    this.lastError.set(null);
    const same = opts.same ?? this.onScreen();
    return this.enqueue(async () => {
      if (!same()) return null;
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

  /**
   * Re-reads the draft (after a 412, or a charge or deposit whose outcome is unknown). Only a sale known to be gone (404)
   * leaves the screen: one unreadable for now stays, with its stored id and the pending attempt's key, until a later read
   * or retry settles it.
   */
  async reload(): Promise<void> {
    const id = this.sale()?.id;
    if (!id) return;
    try {
      this.setSale(await firstValueFrom(this.sales.get(id)));
    } catch (e) {
      if (isGone(e)) this.dropSale();
    }
  }

  /**
   * Recovers an in-progress DRAFT after a page reload. When that leaves no draft on screen (none stored, no longer a
   * draft, or unreadable), the next bill of a split still in progress comes up. Queued like a mutation, so a sale
   * started meanwhile is never displaced. A stored id that cannot be read for now is kept for the next restore (it may
   * be the only pointer to a split parent); one that no longer exists is forgotten.
   */
  restore(): Promise<void> {
    return this.enqueue(async () => {
      if (this.sale()) return;
      const id = readStoredSaleId();
      if (id) {
        try {
          this.showSale(await firstValueFrom(this.sales.get(id))); // not a draft: dropped (a SPLIT parent hands over)
          if (this.sale()) return;
        } catch (e) {
          if (isGone(e)) writeStoredSaleId(null);
        }
      }
      await this.nextSplitPart();
    });
  }

  // ---- cart operations ----------------------------------------------------------------------------------------------

  private rememberStock(v: PosVariant): void {
    if (!v.track_stock || v.allow_negative_stock) return;
    this.checkedStock.update((m) => ({ ...m, [v.id]: v }));
  }

  private selectAdded(sale: Sale | null, variantId: string): void {
    if (!sale) return;
    const line = [...sale.lines]
      .reverse()
      .find((l) => !l.is_modifier && l.variant_id === variantId);
    if (!line) return;
    this.selectedLineId.set(line.id);
    this.lastAdded.set({ lineId: line.id });
  }

  /**
   * Adds a variant picked from the grid (quantity for WEIGHT products comes from the prompt, modifiers from the
   * modifier picker). `same` is the screen captured when the cashier picked it, if earlier than this call.
   */
  async addVariant(
    variant: PosVariant,
    quantity?: string,
    modifiers?: string[],
    same?: () => boolean,
  ): Promise<boolean> {
    const sale = await this.mutate(
      (s) =>
        firstValueFrom(
          this.sales.addLine(s.id, s.version, {
            variant_id: variant.id,
            ...(quantity ? { quantity: toFixedDecimal(quantity, 3) ?? quantity } : {}),
            ...(modifiers?.length ? { modifiers } : {}),
          }),
        ),
      { create: true, same },
    );
    if (sale) this.rememberStock(variant);
    this.selectAdded(sale, variant.id);
    return !!sale;
  }

  /**
   * Scanned code: `GET /pos/lookup` first (a draft is not created for an unknown code), then the line is added by
   * `code`, so the backend resolves the variant and applies an embedded weight/price. Scanning the same product again
   * adds to the existing line (the backend merges lines with the same variant and price). A product with modifier
   * groups asks for them first (`modifiers`), unless they come with the call. `expected` is the variant the cashier
   * picked the modifiers for: if the code now resolves to another one, nothing is added.
   */
  async addCode(
    code: string,
    modifiers?: string[],
    screen?: () => boolean,
    expected?: string,
  ): Promise<ScanResult> {
    const same = screen ?? this.onScreen();
    return this.enqueue<ScanResult>(async () => {
      if (!same()) return { kind: 'failed' };
      let sent: { sale: Sale; variant: PosVariant } | null = null;
      try {
        const found = await firstValueFrom(this.pos.lookup(code));
        // Checked first: a code reassigned while the picker was open never leads to another prompt or add.
        if (expected && found.variant.id !== expected) {
          this.toast.add({
            severity: 'warn',
            summary: this.i18n.translate('pos.modifiers.productChanged', { code }),
            life: 6000,
          });
          return { kind: 'failed' };
        }
        const embedded = !!(found.embedded_quantity || found.embedded_price);
        if (found.variant.sell_by === 'WEIGHT' && !embedded) {
          // Confirming modifiers: the product now asks for a weight it did not before. Another prompt would lose the
          // sale this add is bound to, so the cashier scans it again.
          if (expected) {
            this.toast.add({
              severity: 'warn',
              summary: this.i18n.translate('pos.modifiers.productChanged', { code }),
              life: 6000,
            });
            return { kind: 'failed' };
          }
          return { kind: 'prompt', variant: found.variant };
        }
        if (!modifiers && hasModifiers(found.variant.modifier_groups)) {
          return { kind: 'modifiers', variant: found.variant, code, embedded };
        }
        const base = await this.ensureSale();
        sent = { sale: base, variant: found.variant };
        const next = await firstValueFrom(
          this.sales.addLine(base.id, base.version, {
            code,
            ...(modifiers?.length ? { modifiers } : {}),
          }),
        );
        this.setSale(next);
        this.rememberStock(found.variant);
        this.selectAdded(next, found.variant.id);
        return { kind: 'added', sale: next };
      } catch (e) {
        if (isApiError(e) && e.code === 'CODE_NOT_FOUND') return { kind: 'notFound', code };
        if (isApiError(e) && e.code === 'CODE_AMBIGUOUS') return { kind: 'ambiguous', code };
        const conflict = isVersionConflict(e);
        if (conflict || (sent && isOutcomeUnknown(e))) await this.reload();
        // The answer was lost but the line went in: this cashier's sale is exactly one change ahead. Offering to retry
        // would charge the product twice.
        const now = this.sale();
        if (
          !conflict &&
          sent &&
          now?.id === sent.sale.id &&
          now.version === sent.sale.version + 1
        ) {
          this.rememberStock(sent.variant);
          this.selectAdded(now, sent.variant.id);
          return { kind: 'added', sale: now };
        }
        const ownToast = conflict || (isApiError(e) && SCREEN_CODES.includes(e.code ?? ''));
        this.notify(e, !ownToast);
        return {
          kind: 'failed',
          code,
          reason: conflict
            ? this.i18n.translate('pos.versionConflict')
            : apiErrorMessage(this.i18n, e),
        };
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
                  detail: this.i18n.translate('override.detail.price', {
                    name: line.name,
                    from: this.money(line.unit_price, s),
                    to: this.money(patch.unit_price, s),
                  }),
                },
              )
            : this.sales.updateLine(s.id, line.id, s.version, patch),
        ),
      opts,
    );
  }

  private money(value: string, sale: Sale): string {
    return formatMoney(value, sale.currency, this.business.minorUnits(), this.business.locale());
  }

  /** For the supervisor; with another discount already there, also what they add up to, which is what needs them. */
  private discountText(d: DiscountRequest, sale: Sale, line: SaleLine | null): string {
    const text = d.type === 'PERCENT' ? `${Number(d.value)} %` : this.money(d.value, sale);
    const both = combinedDiscount(
      sale,
      line,
      d.type,
      toBig(d.value),
      this.business.minorUnits(),
      null,
    );
    if (!both) return text;
    const percent = new Intl.NumberFormat(this.business.locale(), {
      maximumFractionDigits: 2,
    }).format(both.percent);
    return this.i18n.translate('override.detail.combined', { discount: text, percent });
  }

  /** Sets the quantity (decimal string, 3 places on the wire); a quantity of 0 or less removes the line. */
  async setQuantity(line: SaleLine, quantity: string): Promise<boolean> {
    const q = toFixedDecimal(quantity, 3);
    if (!q) return false;
    if (Number(q) <= 0) return this.removeLine(line);
    return !!(await this.patchLine(line, { quantity: q }));
  }

  /**
   * One unit more or less of a UNIT line, from the quantity it has when its turn comes: quick presses add up. It never
   * goes below one; removing the line is a decision of its own.
   */
  async stepLine(line: SaleLine, dir: 1 | -1): Promise<boolean> {
    const sale = await this.mutate(async (s) => {
      const current = s.lines.find((l) => l.id === line.id);
      if (!current) return s;
      const quantity = fromBig(toBig(current.quantity).plus(dir), 3);
      if (Number(quantity) <= 0) return s;
      return firstValueFrom(this.sales.updateLine(s.id, line.id, s.version, { quantity }));
    });
    if (sale?.lines.some((l) => l.id === line.id)) this.lastAdded.set({ lineId: line.id });
    return !!sale;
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
          {
            permission: 'sales.line.remove_after_print',
            context: { sale_id: s.id },
            detail: `${line.name} · ${this.money(line.total, s)}`,
          },
        ),
      ),
    );
    if (sale && this.selectedLineId() === line.id) this.selectedLineId.set(null);
    return !!sale;
  }

  /**
   * Adds back a line just removed, with its quantity, modifiers and note, to the sale it was removed from (`same`). Only
   * for lines `canRestoreLine` accepts: a manual price or a discount may need a supervisor again.
   */
  async restoreLine(
    line: SaleLine,
    modifiers: readonly SaleLine[],
    same: () => boolean,
  ): Promise<boolean> {
    const options = modifiers.map((m) => m.modifier_option_id).filter((id) => !!id) as string[];
    const before = new Set(this.lines().map((l) => l.id));
    const sale = await this.mutate(
      (s) =>
        firstValueFrom(
          this.sales.addLine(s.id, s.version, {
            variant_id: line.variant_id,
            quantity: line.quantity,
            ...(options.length ? { modifiers: options } : {}),
          }),
        ),
      { same },
    );
    this.selectAdded(sale, line.variant_id);
    const added = sale?.lines.find((l) => !l.is_modifier && !before.has(l.id));
    if (line.note && added) return !!(await this.patchLine(added, { note: line.note }));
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
              detail: this.i18n.translate('override.detail.lineDiscount', {
                name: line.name,
                gross: this.money(line.gross_amount, s),
                discount: this.discountText(body, s, line),
              }),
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
            {
              permission: 'sales.discount.apply_above_limit',
              context: { sale_id: s.id },
              detail: this.i18n.translate('override.detail.saleDiscount', {
                subtotal: this.money(grossTotal(s, s.prices_include_tax), s),
                discount: this.discountText(body, s, null),
              }),
            },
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

  /**
   * Attaches the customer, or goes back to "Consumidor final" with null; before the first line it is remembered and sent
   * with `POST /sales`.
   */
  async setCustomer(c: PendingCustomer | null): Promise<boolean> {
    if (!this.sale()) {
      this.pendingCustomer.set(c);
      return true;
    }
    return !!(await this.mutate((s) =>
      firstValueFrom(this.sales.setCustomer(s.id, s.version, c?.id ?? FINAL_CUSTOMER_ID)),
    ));
  }

  /** `POST /sales/{id}/discard`; the caller confirms first. */
  async discard(): Promise<boolean> {
    const current = this.sale();
    if (!current) {
      this.reset();
      return true;
    }
    const same = this.onScreen();
    return this.enqueue(async () => {
      if (!same()) return false;
      try {
        const s = this.sale();
        if (s) await firstValueFrom(this.sales.discard(s.id, s.version));
        this.reset();
        await this.nextSplitPart();
        return true;
      } catch (e) {
        if (isVersionConflict(e)) await this.reload();
        this.notify(e);
        return false;
      }
    });
  }

  // ---- park, resume, split (POS-02/05) ------------------------------------------------------------------------------

  /**
   * `POST /sales/{id}/park` with an optional label: the sale leaves the screen and waits in the register's parked list.
   * The caller checks there are lines (EMPTY_SALE otherwise). A part of a split hands over to the next part.
   */
  async park(label: string | null): Promise<boolean> {
    const same = this.onScreen();
    const parked = await this.enqueue(async () => {
      if (!same()) return false;
      const s = this.sale();
      if (!s) return false;
      try {
        await firstValueFrom(this.sales.park(s.id, s.version, label?.trim() || null));
        this.parkedChanges.update((n) => n + 1);
        this.dropSale();
        this.pendingCustomer.set(null);
        this.toast.add({
          severity: 'success',
          summary: this.i18n.translate('pos.park.done'),
          life: 3000,
        });
        return true;
      } catch (e) {
        if (isVersionConflict(e)) await this.reload();
        this.notify(e);
        return false;
      }
    });
    if (parked) await this.enqueue(() => this.nextSplitPart());
    return parked;
  }

  /**
   * Brings a parked sale back as the draft on screen (`POST /sales/{id}/resume`, with the version read just before).
   * Only with no sale in progress: the current one is parked or discarded first.
   */
  async resume(id: string): Promise<boolean> {
    return this.enqueue(async () => {
      if (this.sale()) return false;
      let parked: Sale | null = null;
      try {
        parked = await firstValueFrom(this.sales.get(id));
        const resumed = await firstValueFrom(this.sales.resume(id, parked.version));
        this.parkedChanges.update((n) => n + 1);
        this.pendingCustomer.set(null);
        this.showSale(resumed);
        return true;
      } catch (e) {
        if (parked && isTransientError(e) && (await this.adoptResumed(parked))) return true;
        this.notify(e);
        return false;
      }
    });
  }

  /** Resumes a parked sale in the place of the one on screen, which is parked; one without products is discarded. */
  async swap(id: string): Promise<boolean> {
    if (this.sale()) {
      const away = this.lines().length ? await this.park(null) : await this.discard();
      if (!away) return false;
    }
    return this.resume(id);
  }

  /**
   * The answer to a resume was lost: the sale is re-read and taken only if this attempt resumed it, that is, it is a
   * DRAFT of this cashier exactly one change after the version that was sent (any other resume or edit would show).
   */
  private async adoptResumed(parked: Sale): Promise<boolean> {
    try {
      const s = await firstValueFrom(this.sales.get(parked.id));
      const mine =
        s.status === 'DRAFT' &&
        s.cashier_id === this.auth.user()?.id &&
        s.version === parked.version + 1;
      if (!mine) return false;
      this.parkedChanges.update((n) => n + 1);
      this.pendingCustomer.set(null);
      this.showSale(s);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * `POST /sales/{id}/split` (If-Match + Idempotency-Key, kept while the outcome is unknown and renewed when the sale
   * or the parts change). The first part goes on screen; the others follow as each is charged, parked or discarded.
   * Errors propagate to the split dialog, which shows them inline.
   */
  split(request: SplitSaleRequest): Promise<Sale[]> {
    return this.enqueue(async () => {
      const sale = this.sale();
      if (!sale) throw new Error('No sale in progress');
      if (this.splitPending()) throw new Error('A split is already in progress');
      const fingerprint = `${sale.id}:${sale.version}:${JSON.stringify(request)}`;
      if (fingerprint !== this.splitFingerprint) {
        this.splitAttempt.reset();
        this.splitFingerprint = fingerprint;
      }
      const { key } = this.splitAttempt.get();
      try {
        const parts = await firstValueFrom(this.sales.split(sale.id, sale.version, request, key));
        this.splitAttempt.reset();
        this.splitFingerprint = '';
        this.setSplitParts(parts.map((p) => p.id));
        this.selectedLineId.set(null);
        this.showSale(parts[0]);
        return parts;
      } catch (e) {
        this.splitAttempt.failed(e);
        if (isVersionConflict(e)) await this.reload();
        throw e;
      }
    });
  }

  /**
   * After a part of a split was charged, parked or discarded: the next part that is still a draft goes on screen.
   * A part is done only when it is read as no longer a draft or is confirmed missing (404). Any other failure (offline,
   * server error, 401, 403) is skipped but not given up: if no draft was found the split is kept, stalled, until
   * `retrySplit`. The split ends only when every part is known to be done.
   */
  private async nextSplitPart(): Promise<void> {
    const ids = this.splitParts();
    if (!ids.length || this.sale()) return;
    let unknown = false;
    for (const id of ids) {
      try {
        const s = await firstValueFrom(this.sales.get(id));
        if (s.status === 'DRAFT') {
          this.splitStalled.set(false);
          this.showSale(s);
          return;
        }
      } catch (e) {
        if (!isGone(e)) unknown = true;
      }
    }
    if (unknown) {
      this.splitStalled.set(true);
      this.toast.add({
        severity: 'warn',
        summary: this.i18n.translate('pos.split.stalled'),
        life: 6000,
      });
      return;
    }
    this.endSplit();
  }

  /** Tries again to bring up the next bill of a stalled split. */
  retrySplit(): Promise<void> {
    return this.enqueue(() => this.nextSplitPart());
  }

  private setSplitParts(ids: string[]): void {
    this.splitParts.set(ids);
    this.splitStalled.set(false);
    writeStoredSplit(ids);
  }

  /** Takes up the bills of a SPLIT parent, unless they are already the split in progress. */
  private adoptSplit(ids: string[]): void {
    const current = this.splitParts();
    const same = current.length === ids.length && current.every((id, i) => id === ids[i]);
    if (!same && current.length) return; // another split is still pending: it is not replaced
    if (!same) this.setSplitParts(ids);
    void this.enqueue(() => this.nextSplitPart());
  }

  private endSplit(): void {
    this.setSplitParts([]);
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
        // Unknown outcome: the sale is read back at once. If the charge went through it is completed now, and
        // `setSale` hands its ticket over (the checkout closes) before the cashier can edit or charge it again.
        if (isVersionConflict(e) || isOutcomeUnknown(e)) await this.reload();
        throw e;
      }
    });
  }

  /**
   * PAG-03 `POST /sales/{id}/layaway` (If-Match + Idempotency-Key, kept like `complete`'s): the sale becomes a layaway
   * with the deposit and leaves the screen; the page shows the deposit receipt (it has no ticket number yet). Errors
   * propagate to the checkout dialog, which shows them inline.
   */
  startLayaway(request: StartLayawayRequest): Promise<Sale> {
    return this.enqueue(async () => {
      const sale = this.sale();
      if (!sale) throw new Error('No sale in progress');
      const fingerprint = `${sale.id}:${sale.version}:${JSON.stringify(request)}`;
      if (fingerprint !== this.layawayFingerprint) {
        this.layawayAttempt.reset();
        this.layawayFingerprint = fingerprint;
      }
      const { key } = this.layawayAttempt.get();
      try {
        const started = await firstValueFrom(
          this.sales.startLayaway(sale.id, sale.version, request, key),
        );
        this.layawayAttempt.reset();
        this.layawayFingerprint = '';
        this.dropSale();
        this.pendingCustomer.set(null);
        this.completed.set(started);
        return started;
      } catch (e) {
        this.layawayAttempt.failed(e);
        // Unknown outcome: the sale is read back at once. If the deposit went through it is a layaway now, and
        // `setSale` hands its receipt over (the checkout closes) before the cashier can edit or charge it again.
        if (isVersionConflict(e) || isOutcomeUnknown(e)) await this.reload();
        throw e;
      }
    });
  }

  /** Clears everything for the next customer and refreshes the cash session. */
  async newSale(): Promise<void> {
    this.reset();
    await this.cash.refresh();
    await this.enqueue(() => this.nextSplitPart());
  }

  reset(): void {
    this.dropSale();
    this.pendingCustomer.set(null);
    this.completed.set(null);
    this.checkedStock.set({});
    this.createAttempt.reset();
    this.completeAttempt.reset();
    this.completeFingerprint = '';
    this.layawayAttempt.reset();
    this.layawayFingerprint = '';
    this.splitAttempt.reset();
    this.splitFingerprint = '';
  }
}
