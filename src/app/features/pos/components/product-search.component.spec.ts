// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { provideTransloco } from '@jsverse/transloco';
import { Subject, of } from 'rxjs';
import { PosVariant } from '../data/models';
import { PosApi } from '../data/pos.api';
import { ProductSearchComponent } from './product-search.component';

const v = (id: string) => ({ id, sku: id, display_name: id, category_id: null }) as PosVariant;

interface View {
  visible: () => PosVariant[];
  busy: () => boolean;
  emptyKey: () => string;
}

describe('ProductSearchComponent catalog', () => {
  let loads: Subject<PosVariant[]>[];

  function create() {
    loads = [];
    TestBed.configureTestingModule({
      providers: [
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        {
          provide: PosApi,
          useValue: {
            catalog: () => {
              const s = new Subject<PosVariant[]>();
              loads.push(s);
              return s;
            },
            categories: () => of([]),
            search: () => of([]),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(ProductSearchComponent);
    fixture.detectChanges();
    return { cmp: fixture.componentInstance, view: fixture.componentInstance as unknown as View };
  }

  it('lists the catalog when the search box is empty', () => {
    const { view } = create();
    expect(view.busy()).toBe(true);
    loads[0].next([v('b'), v('a')]);
    expect(view.visible().map((x) => x.id)).toEqual(['a', 'b']);
    expect(view.busy()).toBe(false);
  });

  it('only applies the latest load, even when an older one answers last', () => {
    const { cmp, view } = create();
    loads[0].next([v('a')]);
    cmp.refresh(); // e.g. initial reload
    cmp.refresh(); // after a sale
    loads[2].next([v('fresh')]);
    loads[1].next([v('stale')]);
    expect(view.visible().map((x) => x.id)).toEqual(['fresh']);
    expect(loads[1].observed).toBe(false);
  });

  it('drops the retained list when a reload fails', () => {
    const { cmp, view } = create();
    loads[0].next([v('a')]);
    cmp.refresh();
    loads[1].error(new Error('403'));
    expect(view.visible()).toEqual([]);
    expect(view.emptyKey()).toBe('pos.search.hint');
  });
});
