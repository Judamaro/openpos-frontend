// SPDX-License-Identifier: AGPL-3.0-or-later
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { BranchScope } from '@shared/state/branch-scope';
import { LineDraft } from '../data/purchase-lines';
import { PurchaseOrder } from '../data/models';
import { PurchaseOrdersApi } from '../data/purchase-orders.api';
import { SuppliersApi } from '../data/suppliers.api';
import { PurchaseOrderFormPage } from './purchase-order-form.page';

const order = (version: number, o: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: 'po1',
  number: 1,
  code: 'PO-000001',
  supplier_id: 's1',
  branch_id: 'b1',
  status: 'DRAFT',
  expected_at: null,
  note: null,
  currency: 'COP',
  subtotal: '2000.0000',
  approved_by: null,
  approved_at: null,
  closed_by: null,
  closed_at: null,
  cancelled_at: null,
  created_by: null,
  created_at: '2026-12-07T10:00:00Z',
  version,
  lines: [
    {
      id: 'l1',
      line_no: 1,
      variant_id: 'v1',
      sku: 'A',
      display_name: 'A',
      quantity_ordered: '2.000',
      unit_cost: '1000.0000',
      quantity_received: '0.000',
      quantity_pending: '2.000',
    },
  ],
  ...o,
});

interface View {
  header: ReturnType<typeof signal<{ note: string }>>;
  lines: ReturnType<typeof signal<LineDraft[]>>;
  patchHeader: (c: { note: string }) => void;
  save: () => Promise<void>;
}

function setup(api: Partial<PurchaseOrdersApi>) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
      MessageService,
      { provide: PurchaseOrdersApi, useValue: api },
      { provide: SuppliersApi, useValue: { list: () => of({ data: [], next_cursor: null }) } },
      {
        provide: BranchScope,
        useValue: {
          ensureLoaded: () => undefined,
          branches: signal([]),
          canChoose: () => false,
          branchId: () => 'b1',
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(PurchaseOrderFormPage);
  fixture.componentRef.setInput('id', 'po1');
  TestBed.tick();
  return fixture.componentInstance as unknown as View;
}

describe('PurchaseOrderFormPage', () => {
  it('saves the header and then the lines with the version the header returned', async () => {
    const update = vi.fn().mockReturnValue(of(order(2, { note: 'Rush' })));
    const replaceLines = vi.fn().mockReturnValue(of(order(3)));
    const page = setup({ get: () => of(order(1)), update, replaceLines });
    await Promise.resolve();
    page.patchHeader({ note: 'Rush' });
    page.lines.update((l) => l.map((x) => ({ ...x, quantity: '5' })));
    await page.save();
    expect(update).toHaveBeenCalledWith('po1', 1, { note: 'Rush' });
    expect(replaceLines).toHaveBeenCalledWith('po1', 2, [
      { variant_id: 'v1', quantity_ordered: '5.000', unit_cost: '1000.0000' },
    ]);
  });

  it('sends nothing for the lines when only the header changed', async () => {
    const update = vi.fn().mockReturnValue(of(order(2)));
    const replaceLines = vi.fn();
    const page = setup({ get: () => of(order(1)), update, replaceLines });
    await Promise.resolve();
    page.patchHeader({ note: 'Rush' });
    await page.save();
    expect(update).toHaveBeenCalled();
    expect(replaceLines).not.toHaveBeenCalled();
  });

  it('reads the draft again when the save conflicts, hiding the form meanwhile', async () => {
    const get = vi.fn().mockReturnValue(of(order(1)));
    const replaceLines = vi
      .fn()
      .mockReturnValue(throwError(() => new ApiError({ status: 409, code: 'PO_NOT_EDITABLE' })));
    const page = setup({ get, replaceLines });
    await Promise.resolve();
    page.lines.update((l) => l.map((x) => ({ ...x, quantity: '5' })));
    get.mockReturnValue(of(order(2, { status: 'APPROVED' })));
    await page.save();
    expect(get).toHaveBeenCalledTimes(2);
    // No longer a draft: the form stays unavailable.
    expect((page as unknown as { ready: () => boolean }).ready()).toBe(false);
  });

  it('shows the server lines after a conflict when only the header was edited', async () => {
    const get = vi.fn().mockReturnValue(of(order(1)));
    const update = vi.fn().mockReturnValue(throwError(() => new ApiError({ status: 412 })));
    const page = setup({ get, update });
    await Promise.resolve();
    page.patchHeader({ note: 'Rush' });
    const changed = order(2);
    changed.lines = [{ ...changed.lines[0], quantity_ordered: '9.000' }];
    get.mockReturnValue(of(changed));
    await page.save();
    expect(page.lines()[0].quantity).toBe('9');
  });

  it('keeps the header fields the user edited after a conflict', async () => {
    const get = vi.fn().mockReturnValue(of(order(1)));
    const update = vi.fn().mockReturnValue(throwError(() => new ApiError({ status: 412 })));
    const page = setup({ get, update });
    await Promise.resolve();
    page.patchHeader({ note: 'Rush' });
    get.mockReturnValue(of(order(2, { expected_at: '2026-12-24' })));
    await page.save();
    const h = page.header() as unknown as { note: string; expectedAt: string };
    expect(h.note).toBe('Rush');
    expect(h.expectedAt).toBe('2026-12-24');
  });
});
