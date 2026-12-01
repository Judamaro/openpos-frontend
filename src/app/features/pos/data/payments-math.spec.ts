// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  MAX_PAYMENTS,
  PaymentDraft,
  summarizePayments,
  suggestedAmount,
  toPaymentRequests,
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
});
