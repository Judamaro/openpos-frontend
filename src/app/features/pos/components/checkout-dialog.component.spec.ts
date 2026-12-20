// SPDX-License-Identifier: AGPL-3.0-or-later
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoService, provideTransloco } from '@jsverse/transloco';
import { of } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { Sale } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { PosPaymentMethod } from '../data/models';
import { PosApi } from '../data/pos.api';
import { PaymentDraft } from '../data/payments-math';
import { LayawayService } from '../state/layaway.service';
import { PosStore } from '../state/pos.store';
import { CheckoutDialogComponent } from './checkout-dialog.component';

const method = (id: string, kind: string, ref = false) =>
  ({
    id,
    code: id,
    name: id,
    kind,
    requires_reference: ref,
    plugin_provider: null,
  }) as PosPaymentMethod;
const CASH = method('cash', 'CASH');
const CARD = method('card', 'CARD', true);
const TRANSFER = method('transfer', 'TRANSFER', true);
const SALE = {
  id: 's1',
  version: 1,
  status: 'DRAFT',
  currency: 'COP',
  total: '9800.0000',
  lines: [{ id: 'l1', variant_id: 'v1', sku: 'EGG', name: 'Huevos' }],
} as unknown as Sale;

interface View {
  drafts: () => PaymentDraft[];
  issueText: () => string | null;
  shortages: () => { name: string; lineId: string | null }[];
  serverMinimum: () => string | null;
  error: () => string | null;
  pickMethod: (m: PosPaymentMethod) => void;
  setAmount: (i: number, v: string | null) => void;
  exactFor: (i: number) => string;
  isExact: (i: number) => boolean;
  inUse: (m: PosPaymentMethod) => boolean;
  rounded: () => boolean;
  pending: () => boolean;
  setReference: (i: number, v: string) => void;
  setMode: (m: 'sale' | 'layaway') => void;
  confirm: () => Promise<void>;
}

describe('CheckoutDialogComponent', () => {
  /** The total of 9800 is rounded to 9850 when paid in cash. */
  const preview = { total: SALE.total, cash_rounding_adjustment: '50.0000' };
  let view: View;
  const complete = vi.fn();
  const startLayaway = vi.fn();

  beforeEach(async () => {
    complete.mockReset();
    startLayaway.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        {
          provide: PosApi,
          useValue: {
            paymentMethods: () => of([CASH, CARD, TRANSFER]),
            denominations: () => of([]),
          },
        },
        { provide: SalesApi, useValue: { previewPricing: () => of(preview) } },
        { provide: AuthStore, useValue: { hasPermission: () => false, branchId: () => 'b1' } },
        { provide: LayawayService, useValue: {} },
        {
          provide: PosStore,
          useValue: { sale: signal(SALE), hasCustomer: () => true, complete, startLayaway },
        },
      ],
    });
    vi.spyOn(TestBed.inject(TranslocoService), 'translate').mockImplementation(
      (k: unknown) => k as never,
    );
    const fixture = TestBed.createComponent(CheckoutDialogComponent);
    fixture.componentRef.setInput('visible', true);
    fixture.detectChanges();
    await fixture.whenStable();
    view = fixture.componentInstance as unknown as View;
  });

  const rows = () => view.drafts().map((d) => [d.methodId, d.amount && Number(d.amount)]);

  it('changing the method of a fully covered payment leaves one row, not a dead one', () => {
    expect(rows()).toEqual([['cash', 9850]]);
    view.pickMethod(CARD);
    view.pickMethod(TRANSFER);
    expect(rows()).toEqual([['transfer', 9800]]);
    view.setReference(0, '1234');
    expect(view.issueText()).toBeNull();
    view.pickMethod(CASH);
    expect(rows()).toEqual([['cash', 9850]]);
  });

  it('with something left to pay the method is one more payment, and only the last one changes', () => {
    view.setAmount(0, '5000');
    view.pickMethod(CARD);
    expect(rows()).toEqual([
      ['cash', 5000],
      ['card', 4800],
    ]);
    view.pickMethod(TRANSFER);
    expect(rows()).toEqual([
      ['cash', 5000],
      ['transfer', 4800],
    ]);
  });

  it('keeps what was typed when the method already chosen is picked again', () => {
    view.pickMethod(CARD);
    view.setReference(0, '4321');
    view.pickMethod(CARD);
    expect(view.drafts()).toHaveLength(1);
    expect(view.drafts()[0].reference).toBe('4321');
  });

  it('the exact cash is the rounded amount, the one shown as what to collect', () => {
    expect(view.rounded()).toBe(true);
    expect(Number(view.exactFor(0))).toBe(9850);
    expect(view.isExact(0)).toBe(true);
    view.setAmount(0, '5000');
    expect(view.isExact(0)).toBe(false);
    expect(view.pending()).toBe(true);

    view.pickMethod(CARD); // mixed: the rounding is the server's
    expect(view.rounded()).toBe(false);
    expect([CASH, CARD, TRANSFER].map((m) => view.inUse(m))).toEqual([true, true, false]);
  });

  it('sees the whole card number typed as a reference, not its first 12 digits', () => {
    view.pickMethod(CARD);
    view.setReference(0, '4111111111111111');
    expect(view.issueText()).toBe('pos.checkout.issue.pan');
  });

  it('without an answer it says that confirming again does not charge twice', async () => {
    complete.mockRejectedValueOnce(new ApiError({ status: 0 }));
    await view.confirm();
    expect(view.error()).toBe('pos.checkout.unresolved');
    complete.mockRejectedValueOnce(new ApiError({ status: 412, code: 'VERSION_MISMATCH' }));
    await view.confirm();
    expect(view.error()).toBe('pos.checkout.changed');
  });

  it('says why it cannot be confirmed', () => {
    view.pickMethod(CARD);
    expect(view.issueText()).toBe('pos.checkout.issue.reference');
    view.setAmount(0, null);
    expect(view.issueText()).toBe('pos.checkout.issue.amount');
  });

  it('names the product without stock and its line', async () => {
    complete.mockRejectedValue(
      new ApiError({
        status: 409,
        code: 'INSUFFICIENT_STOCK',
        variants: [{ sku: 'EGG', requested: '1.000', available: '0.000' }],
      }),
    );
    await view.confirm();
    expect(view.shortages()).toEqual([
      { name: 'Huevos', requested: '1.000', available: '0.000', lineId: 'l1' },
    ]);
  });

  it('a deposit below the minimum stays as typed, with the minimum on offer', async () => {
    startLayaway.mockRejectedValue(
      new ApiError({ status: 422, code: 'DEPOSIT_TOO_LOW', minimum: '1960.0000' }),
    );
    view.setMode('layaway');
    view.setAmount(0, '500');
    await view.confirm();
    expect(rows()).toEqual([['cash', 500]]);
    expect(view.serverMinimum()).toBe('1960.0000');
  });
});
