// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { provideTransloco } from '@jsverse/transloco';
import { Observable, Subject, of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { PosVariant } from '../data/models';
import { PosApi } from '../data/pos.api';
import { ProductSearchComponent, looksLikeCode } from './product-search.component';

const v = (id: string) => ({ id, sku: id, display_name: id, category_id: null }) as PosVariant;

interface View {
  visible: () => PosVariant[];
  busy: () => boolean;
  emptyKey: () => string;
  failed: () => string | false;
  query: { set: (v: string) => void };
  retry: () => void;
  onEnter: (e: Event) => void;
}

describe('looksLikeCode', () => {
  it('tells a barcode or SKU typed by hand from a name or a quantity', () => {
    expect(['7702001000015', 'SKU-001', 'A1.2'].every(looksLikeCode)).toBe(true);
    expect(['leche', '12', 'leche 1 L', ''].some(looksLikeCode)).toBe(false);
  });
});

describe('ProductSearchComponent catalog', () => {
  let loads: Subject<PosVariant[]>[];
  let search: ReturnType<typeof vi.fn<(term: string) => Observable<PosVariant[]>>>;

  function create() {
    loads = [];
    search = vi.fn(() => of([]));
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
            search,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(ProductSearchComponent);
    fixture.detectChanges();
    return {
      fixture,
      cmp: fixture.componentInstance,
      view: fixture.componentInstance as unknown as View,
    };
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

  it('drops the retained list when the catalog stops being available', () => {
    const { cmp, view } = create();
    loads[0].next([v('a')]);
    cmp.refresh();
    loads[1].error(new ApiError({ status: 403 }));
    expect(view.visible()).toEqual([]);
    expect(view.failed()).toBe(false);
    expect(view.emptyKey()).toBe('pos.search.hint');
  });

  it('tells a catalog that failed to load from an empty one, and loads it again on retry', () => {
    const { view } = create();
    loads[0].error(new ApiError({ status: 0 }));
    expect(view.failed()).toBe('pos.search.catalogFailed');
    view.retry();
    loads[1].next([v('a')]);
    expect(view.failed()).toBe(false);
    expect(view.visible().map((x) => x.id)).toEqual(['a']);
  });

  describe('search', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('never reports a failed search as no results, and repeats it on retry', () => {
      const { fixture, view } = create();
      search.mockReturnValueOnce(throwError(() => new ApiError({ status: 0 })));
      view.query.set('coca');
      fixture.detectChanges();
      vi.advanceTimersByTime(300);
      expect(view.failed()).toBe('pos.search.failed');

      search.mockReturnValueOnce(of([v('coca')]));
      view.retry();
      fixture.detectChanges();
      vi.advanceTimersByTime(300);
      expect(view.failed()).toBe(false);
      expect(view.visible().map((x) => x.id)).toEqual(['coca']);
    });

    describe('Enter', () => {
      /** Types `text`, presses Enter at once and lets the results arrive; returns what was added. */
      function enter(text: string, found: PosVariant[], times = 1): string[] {
        const { cmp, fixture, view } = create();
        const picked: string[] = [];
        cmp.pick.subscribe((x) => picked.push(x.id));
        search.mockReturnValue(of(found));
        view.query.set(text);
        fixture.detectChanges();
        for (let i = 0; i < times; i++) {
          view.onEnter(new Event('keydown'));
          vi.advanceTimersByTime(300);
          fixture.detectChanges();
        }
        return picked;
      }

      it('adds the only result, or the exact SKU among several, as soon as they arrive', () => {
        expect(enter('coca', [v('SKU-1')])).toEqual(['SKU-1']);
        TestBed.resetTestingModule();
        expect(enter('sku-1', [v('SKU-10'), v('SKU-1')])).toEqual(['SKU-1']);
      });

      it('adds nothing when there are several to choose from, or none', () => {
        expect(enter('coca', [v('a'), v('b')])).toEqual([]);
        TestBed.resetTestingModule();
        expect(enter('coca', [])).toEqual([]);
      });

      it('a second Enter does not add it again', () => {
        expect(enter('coca', [v('a')], 2)).toEqual(['a']);
      });
    });

    it('searches for a code asked for from outside, any number of times', () => {
      const { cmp, fixture } = create();
      cmp.searchFor('SKU-1');
      fixture.detectChanges();
      vi.advanceTimersByTime(300);
      expect(search).toHaveBeenCalledWith('SKU-1', null);
    });
  });
});
