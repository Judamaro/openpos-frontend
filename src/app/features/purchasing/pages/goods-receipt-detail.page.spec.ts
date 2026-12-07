// SPDX-License-Identifier: AGPL-3.0-or-later
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { Observable, of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { OverrideService } from '@core/override/override.service';
import { BranchScope } from '@shared/state/branch-scope';
import { ConfirmService } from '@shared/ui/confirm.service';
import { GoodsReceiptsApi } from '../data/goods-receipts.api';
import { GoodsReceipt } from '../data/models';
import { PurchaseOrdersApi } from '../data/purchase-orders.api';
import { SuppliersApi } from '../data/suppliers.api';
import { GoodsReceiptDetailPage } from './goods-receipt-detail.page';

const receipt = (o: Partial<GoodsReceipt> = {}): GoodsReceipt => ({
  id: 'gr1',
  number: 1,
  code: 'GR-000001',
  supplier_id: 's1',
  branch_id: 'b1',
  purchase_order_id: 'po1',
  status: 'DRAFT',
  supplier_invoice_number: null,
  received_at: '2026-12-07T10:00:00Z',
  note: null,
  total: '3000.0000',
  posted_by: null,
  posted_at: null,
  authorized_by: null,
  cancelled_at: null,
  created_by: null,
  created_at: '2026-12-07T10:00:00Z',
  version: 4,
  lines: [
    {
      id: 'rl1',
      line_no: 1,
      po_line_id: 'l1',
      variant_id: 'v1',
      sku: 'A',
      display_name: 'A',
      quantity: '3.000',
      unit_cost: '1000.0000',
    },
  ],
  ...o,
});

interface View {
  post: (r: GoodsReceipt) => Promise<void>;
  receipt: () => GoodsReceipt | null;
  error: () => string | null;
  overLines: () => { sku: string; received: string; pending: string }[];
}

function setup(post: (...a: unknown[]) => Observable<GoodsReceipt>) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
      MessageService,
      { provide: GoodsReceiptsApi, useValue: { get: () => of(receipt()), post } },
      { provide: PurchaseOrdersApi, useValue: { get: () => throwError(() => new Error('x')) } },
      { provide: SuppliersApi, useValue: { get: () => of({ id: 's1', name: 'S' }) } },
      { provide: AuthStore, useValue: { hasPermission: () => true } },
      { provide: ConfirmService, useValue: { ask: () => Promise.resolve(true) } },
      // No supervisor authorizes: the call runs once and its error propagates.
      { provide: OverrideService, useValue: { run: (fn: () => Observable<unknown>) => fn() } },
      {
        provide: BranchScope,
        useValue: { ensureLoaded: () => undefined, branches: signal([]) },
      },
    ],
  });
  const fixture = TestBed.createComponent(GoodsReceiptDetailPage);
  fixture.componentRef.setInput('id', 'gr1');
  TestBed.tick();
  return fixture.componentInstance as unknown as View;
}

describe('GoodsReceiptDetailPage', () => {
  it('posts with the receipt version and keeps the key while the outcome is unknown', async () => {
    const post = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new ApiError({ status: 0 })))
      .mockReturnValueOnce(of(receipt({ status: 'POSTED', version: 5 })));
    const page = setup(post);
    await Promise.resolve();
    await page.post(receipt());
    await page.post(receipt());
    expect(post).toHaveBeenCalledTimes(2);
    const [first, second] = post.mock.calls;
    expect(first.slice(0, 2)).toEqual(['gr1', 4]);
    expect(second[2]).toBe(first[2]);
    expect(page.receipt()?.status).toBe('POSTED');
  });

  it('lists the lines received above what was pending', async () => {
    const over = new ApiError({
      status: 403,
      code: 'OVER_RECEIPT_NOT_ALLOWED',
      lines: [{ po_line_id: 'l1', variant_id: 'v1', pending: '2.000', received: '3.000' }],
    });
    const page = setup(() => throwError(() => over));
    await Promise.resolve();
    await page.post(receipt());
    expect(page.error()).toBeTruthy();
    expect(page.overLines()).toEqual([{ sku: 'A', received: '3.000', pending: '2.000' }]);
  });
});
