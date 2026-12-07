// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { of } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { ConfirmService } from '@shared/ui/confirm.service';
import { SupplierProduct } from '../data/models';
import { SuppliersApi } from '../data/suppliers.api';
import { SupplierDetailPage } from './supplier-detail.page';

const rel = (variant: string): SupplierProduct => ({
  id: `r-${variant}`,
  supplier_id: 's1',
  variant_id: variant,
  sku: variant.toUpperCase(),
  display_name: variant,
  supplier_sku: null,
  last_cost: null,
  last_cost_at: null,
  is_preferred: false,
  version: 1,
});

interface View {
  removeProduct: (p: SupplierProduct) => Promise<void>;
}

describe('SupplierDetailPage', () => {
  it('removes a product by replacing the list the server holds now', async () => {
    const products = vi
      .fn()
      // First load shows a and b; the re-read before removing also has c, added elsewhere meanwhile.
      .mockReturnValueOnce(of({ data: [rel('a'), rel('b')], next_cursor: null }))
      .mockReturnValueOnce(of({ data: [rel('a'), rel('b'), rel('c')], next_cursor: null }))
      .mockReturnValue(of({ data: [rel('b'), rel('c')], next_cursor: null }));
    const upsertProducts = vi.fn().mockReturnValue(of([rel('b'), rel('c')]));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        MessageService,
        {
          provide: SuppliersApi,
          useValue: {
            get: () => of({ id: 's1', name: 'S', status: 'ACTIVE' }),
            products,
            upsertProducts,
          },
        },
        { provide: AuthStore, useValue: { hasPermission: () => true } },
        { provide: ConfirmService, useValue: { ask: () => Promise.resolve(true) } },
      ],
    });
    const fixture = TestBed.createComponent(SupplierDetailPage);
    fixture.componentRef.setInput('id', 's1');
    TestBed.tick();
    await (fixture.componentInstance as unknown as View).removeProduct(rel('a'));
    expect(upsertProducts).toHaveBeenCalledWith(
      's1',
      [{ variant_id: 'b' }, { variant_id: 'c' }],
      true,
    );
  });
});
