// SPDX-License-Identifier: AGPL-3.0-or-later
import { buildSaleSearchParams } from './sales-search';

describe('buildSaleSearchParams', () => {
  it('maps every filter to the backend name; dates become business-tz instants and `to` is exclusive', () => {
    const p = buildSaleSearchParams(
      {
        ticketNumber: ' A-0001 ',
        fromDate: '2026-12-01',
        toDate: '2026-12-02',
        total: '10000.50',
        customerId: 'c-1',
        referenceLast4: '1234',
        status: 'VOIDED',
      },
      'America/Bogota',
      'cur',
      10,
    );
    expect(p).toEqual({
      ticket_number: 'A-0001',
      from: '2026-12-01T05:00:00.000Z',
      to: '2026-12-03T05:00:00.000Z',
      total: '10000.50',
      customer_id: 'c-1',
      reference_last4: '1234',
      status: 'VOIDED',
      limit: 10,
      cursor: 'cur',
    });
  });

  it('leaves empty filters out', () => {
    const p = buildSaleSearchParams({ ticketNumber: '  ', total: '' }, 'America/Bogota');
    expect(p['ticket_number']).toBeUndefined();
    expect(p['total']).toBeUndefined();
    expect(p['from']).toBeUndefined();
    expect(p['cursor']).toBeUndefined();
    expect(p['limit']).toBe(25);
  });
});
