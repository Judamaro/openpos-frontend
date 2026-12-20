// SPDX-License-Identifier: AGPL-3.0-or-later
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco } from '@jsverse/transloco';
import { SaleLine } from '@shared/sales/sale.models';
import { PosStore } from '../state/pos.store';
import { CartComponent } from './cart.component';

const line = (id: string) =>
  ({
    id,
    sku: id,
    name: `Producto ${id}`,
    quantity: '2.000',
    unit_price: '3800.0000',
    gross_amount: '7600.0000',
    total: '7600.0000',
    sell_by: 'UNIT',
    uom: 'unit',
    discount: null,
    is_modifier: false,
  }) as unknown as SaleLine;

describe('CartComponent', () => {
  it('shows every quantity once, and the controls only on the selected line', async () => {
    const selectedLineId = signal<string | null>('a');
    TestBed.configureTestingModule({
      providers: [
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es' } }),
        {
          provide: PosStore,
          useValue: {
            lines: signal([line('a'), line('b')]),
            selectedLineId,
            sale: signal(null),
            customerName: signal(null),
            busy: signal(false),
            lastAdded: signal(null),
            checkedStock: signal({}),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(CartComponent);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const row = (id: string) => el.querySelector<HTMLElement>(`[data-testid="cart-line-${id}"]`)!;
    const has = (id: string, hook: string) =>
      row(id).querySelectorAll(`[data-testid="${hook}"]`).length;

    expect([has('a', 'line-qty'), has('b', 'line-qty')]).toEqual([1, 1]);
    expect([has('a', 'line-remove'), has('b', 'line-remove')]).toEqual([1, 0]);

    row('b').querySelector<HTMLButtonElement>('.line__name')!.click();
    await fixture.whenStable();
    expect(selectedLineId()).toBe('b');
    expect([has('a', 'line-remove'), has('b', 'line-remove')]).toEqual([0, 1]);
    expect([has('a', 'line-qty'), has('b', 'line-qty')]).toEqual([1, 1]);
  });
});
