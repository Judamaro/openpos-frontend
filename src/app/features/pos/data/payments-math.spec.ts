// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  isUnlikelyChange,
  MAX_PAYMENTS,
  PaymentDraft,
  summarizePayments,
  suggestedAmount,
  toPaymentRequests,
  validateInstallment,
  validatePayments,
} from './payments-math';

let n = 0;
const draft = (over: Partial<PaymentDraft>): PaymentDraft => ({
  id: `id-${++n}`,
  methodId: 'm',
  kind: 'CASH',
  requiresReference: false,
  amount: null,
  reference: '',
  ...over,
});

describe('payments math', () => {
  it('cash handed over above the total yields change', () => {
    const d = [draft({ kind: 'CASH', amount: '20000' })];
    const s = summarizePayments('11900.0000', '0.0000', d);
    expect(s.cashDue).toBe('11900.0000');
    expect(s.change).toBe('8100.0000');
    expect(s.remaining).toBe('0.0000');
    expect(validatePayments(d, s)).toBeNull();
  });

  it('cash rounding adjusts the payable of an all-cash sale only', () => {
    const cash = [draft({ amount: '12000' })];
    const s = summarizePayments('11900.0000', '100.0000', cash);
    expect(s.payable).toBe('12000.0000');
    expect(s.change).toBe('0.0000');

    const mixed = [draft({ amount: '1000' }), draft({ kind: 'CARD', amount: '5000' })];
    expect(summarizePayments('11900.0000', '100.0000', mixed).payable).toBe('11900.0000');
  });

  it('mixed payment: remaining, due in cash and change', () => {
    const d = [
      draft({ kind: 'CARD', amount: '5000', reference: 'AB1234' }),
      draft({ kind: 'CASH', amount: '10000' }),
    ];
    const s = summarizePayments('11900.0000', '0.0000', d);
    expect(s.nonCash).toBe('5000.0000');
    expect(s.cashDue).toBe('6900.0000');
    expect(s.change).toBe('3100.0000');
    expect(s.remaining).toBe('0.0000');
  });

  it('remaining while the payments do not cover; insufficient blocks', () => {
    const d = [draft({ kind: 'CASH', amount: '5000' })];
    const s = summarizePayments('11900.0000', '0.0000', d);
    expect(s.remaining).toBe('6900.0000');
    expect(validatePayments(d, s)).toBe('insufficient');
    expect(suggestedAmount(s)).toBe('6900.0000');
  });

  it('non-cash above the total is an overpayment; cash on top of full non-cash is not needed', () => {
    const over = [draft({ kind: 'CARD', amount: '12000', reference: 'AB1234' })];
    expect(validatePayments(over, summarizePayments('11900.0000', '0', over))).toBe('overpaid');
    const extra = [
      draft({ kind: 'CARD', amount: '11900', reference: 'AB1234' }),
      draft({ kind: 'CASH', amount: '1000' }),
    ];
    expect(validatePayments(extra, summarizePayments('11900.0000', '0', extra))).toBe(
      'cashNotNeeded',
    );
  });

  it('at most 5 payments', () => {
    const six = Array.from({ length: MAX_PAYMENTS + 1 }, () =>
      draft({ kind: 'OTHER', amount: '1000' }),
    );
    expect(validatePayments(six, summarizePayments('6000.0000', '0', six))).toBe('tooMany');
    const five = six.slice(0, MAX_PAYMENTS);
    expect(validatePayments(five, summarizePayments('5000.0000', '0', five))).toBeNull();
  });

  it('empty, zero amount and missing/short reference are rejected', () => {
    expect(validatePayments([], summarizePayments('100', '0', []))).toBe('empty');
    const zero = [draft({ amount: '0' })];
    expect(validatePayments(zero, summarizePayments('100', '0', zero))).toBe('amount');
    const card = [draft({ kind: 'CARD', requiresReference: true, amount: '100', reference: 'ab' })];
    expect(validatePayments(card, summarizePayments('100', '0', card))).toBe('reference');
    const tr = [draft({ kind: 'TRANSFER', amount: '100', reference: '' })];
    expect(validatePayments(tr, summarizePayments('100', '0', tr))).toBe('reference');
    const ok = [draft({ kind: 'TRANSFER', amount: '100', reference: 'REF001' })];
    expect(validatePayments(ok, summarizePayments('100', '0', ok))).toBeNull();
  });

  it('wire payments: decimals are strings; cash amount is capped to what is due and tendered carries the rest', () => {
    const d = [
      draft({ id: 'a', methodId: 'card', kind: 'CARD', amount: '5000', reference: ' AB1234 ' }),
      draft({ id: 'b', methodId: 'cash', kind: 'CASH', amount: '10000' }),
    ];
    const reqs = toPaymentRequests(d, summarizePayments('11900.0000', '0.0000', d));
    expect(reqs).toEqual([
      { id: 'a', method_id: 'card', amount: '5000.0000', reference: 'AB1234' },
      { id: 'b', method_id: 'cash', amount: '6900.0000', tendered_amount: '10000.0000' },
    ]);
    for (const r of reqs) {
      expect(typeof r.amount).toBe('string');
      expect(typeof (r.tendered_amount ?? '')).toBe('string');
    }
  });

  it('two cash rows split the due amount in order', () => {
    const d = [draft({ id: 'a', amount: '5000' }), draft({ id: 'b', amount: '10000' })];
    const reqs = toPaymentRequests(d, summarizePayments('11900.0000', '0.0000', d));
    expect(reqs.map((r) => r.amount)).toEqual(['5000.0000', '6900.0000']);
    expect(reqs.map((r) => r.tendered_amount)).toEqual(['5000.0000', '10000.0000']);
  });

  it('card brand and last4 travel only on card rows and only when captured', () => {
    const d = [
      draft({ kind: 'CARD', amount: '5000', cardBrand: 'VISA', last4: ' 4242 ' }),
      draft({ kind: 'CARD', amount: '3000', cardBrand: null, last4: '' }),
      draft({
        kind: 'TRANSFER',
        amount: '3900',
        reference: 'ABCD',
        cardBrand: 'AMEX',
        last4: '1234',
      }),
    ];
    const s = summarizePayments('11900.0000', '0.0000', d);
    const [card, bare, transfer] = toPaymentRequests(d, s);
    expect(card.card_brand).toBe('VISA');
    expect(card.last4).toBe('4242');
    expect('card_brand' in bare || 'last4' in bare).toBe(false);
    expect('card_brand' in transfer || 'last4' in transfer).toBe(false);
  });

  it('last4 must be exactly four digits when given', () => {
    const ok = (last4: string) => {
      const d = [draft({ kind: 'CARD', amount: '100', last4 })];
      return validatePayments(d, summarizePayments('100', '0', d));
    };
    expect(ok('')).toBeNull();
    expect(ok('0042')).toBeNull();
    expect(ok('42')).toBe('last4');
    expect(ok('12a4')).toBe('last4');
    expect(ok('12345')).toBe('last4');
  });

  describe('layaway installments (PAG-03)', () => {
    it('a deposit below the total leaves a balance and sends the cash as handed over', () => {
      const d = [draft({ amount: '30000' })];
      const s = summarizePayments('100000.0000', '0.0000', d);
      expect(s.remaining).toBe('70000.0000');
      expect(validateInstallment(d, s, 'deposit')).toBeNull();
      expect(validatePayments(d, s)).toBe('insufficient');
      expect(toPaymentRequests(d, s)[0]).toEqual(
        expect.objectContaining({ amount: '30000.0000', tendered_amount: '30000.0000' }),
      );
    });

    it('a deposit that covers the whole sale is a normal checkout', () => {
      const d = [draft({ amount: '100000' })];
      const s = summarizePayments('100000.0000', '0.0000', d);
      expect(validateInstallment(d, s, 'deposit')).toBe('fullyPaid');
    });

    it('a payment that reaches the balance completes, with change for the extra cash', () => {
      const d = [draft({ amount: '50000' })];
      const s = summarizePayments('40000.0000', '0.0000', d);
      expect(s.change).toBe('10000.0000');
      expect(validateInstallment(d, s, 'payment')).toBeNull();
      expect(toPaymentRequests(d, s)[0]).toEqual(
        expect.objectContaining({ amount: '40000.0000', tendered_amount: '50000.0000' }),
      );
    });

    it('a partial payment is valid; a non-cash payment above the balance is not', () => {
      const partial = [draft({ kind: 'CARD', amount: '1000' })];
      expect(
        validateInstallment(partial, summarizePayments('40000', '0', partial), 'payment'),
      ).toBeNull();
      const over = [draft({ kind: 'CARD', amount: '41000' })];
      expect(validateInstallment(over, summarizePayments('40000', '0', over), 'payment')).toBe(
        'overpaid',
      );
      expect(validateInstallment([], summarizePayments('40000', '0', []), 'payment')).toBe('empty');
    });
  });
});

describe('isUnlikelyChange', () => {
  const bills = ['2000.0000', '50000.0000', '100000.0000'];
  const paying = (total: string, amount: string) =>
    summarizePayments(total, '0', [
      { id: 'a', methodId: 'm', kind: 'CASH', requiresReference: false, amount, reference: '' },
    ]);

  it('accepts the change of the largest bill, even for a tiny sale', () => {
    expect(isUnlikelyChange(paying('100.0000', '100000.0000'), bills)).toBe(false);
    expect(isUnlikelyChange(paying('13500.0000', '13500.0000'), bills)).toBe(false);
  });

  it('flags a change above any bill: a digit too many or a scanned code', () => {
    expect(isUnlikelyChange(paying('13500.0000', '200000.0000'), bills)).toBe(true);
    expect(isUnlikelyChange(paying('2200.0000', '7702004003508.0000'), bills)).toBe(true);
  });

  it('without the bills of the currency, compares with what is due', () => {
    expect(isUnlikelyChange(paying('10.0000', '100.0000'), [])).toBe(false);
    expect(isUnlikelyChange(paying('10.0000', '1000.0000'), [])).toBe(true);
  });
});
