// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { Subject, of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { CustomersApi } from '@shared/customers/customers.api';
import { CustomersListPage } from './customers-list.page';

const customer = (id: string) => ({
  id,
  full_name: `Cliente ${id}`,
  document_type: 'CC',
  document_number: id,
  phone_e164: null,
  email: null,
});

interface View {
  rows: () => { id: string }[];
  listSupported: () => boolean;
  list: { hasMore: () => boolean; loadMore: () => void };
  query: { set: (q: string) => void };
}

describe('CustomersListPage', () => {
  function setup(api: Partial<Record<'list' | 'search', ReturnType<typeof vi.fn>>>) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        MessageService,
        { provide: CustomersApi, useValue: api },
        { provide: AuthStore, useValue: { hasPermission: () => true } },
      ],
    });
    const fixture = TestBed.createComponent(CustomersListPage);
    return fixture.componentInstance as unknown as View;
  }

  it('lists customers without a search and loads the next page', () => {
    const list = vi
      .fn()
      .mockReturnValueOnce(of({ data: [customer('1'), customer('2')], next_cursor: 'c1' }))
      .mockReturnValueOnce(of({ data: [customer('3')], next_cursor: null }));
    const view = setup({ list, search: vi.fn() });

    expect(list).toHaveBeenCalledWith('', null);
    expect(view.rows().map((r) => r.id)).toEqual(['1', '2']);
    expect(view.list.hasMore()).toBe(true);

    view.list.loadMore();
    expect(list).toHaveBeenLastCalledWith('', 'c1');
    expect(view.rows().map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(view.list.hasMore()).toBe(false);
  });

  it('falls back to search when the backend has no list endpoint', async () => {
    vi.useFakeTimers();
    try {
      const list = vi.fn(() => throwError(() => new ApiError({ status: 405 })));
      const search = vi.fn(() => of([{ ...customer('9'), is_system: false }]));
      const view = setup({ list, search });
      expect(view.listSupported()).toBe(false);
      expect(view.rows()).toEqual([]);

      view.query.set('Cli');
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(300);
      expect(search).toHaveBeenCalledWith('Cli', 50);
      expect(view.rows().map((r) => r.id)).toEqual(['9']);
    } finally {
      vi.useRealTimers();
    }
  });

  describe('with fake timers', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const type = async (view: View, q: string) => {
      view.query.set(q);
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(300);
    };

    it('applies a filter typed before the first debounce ends', async () => {
      const list = vi.fn(() => of({ data: [], next_cursor: null }));
      const view = setup({ list, search: vi.fn() });
      await type(view, 'Ana');
      expect(list).toHaveBeenLastCalledWith('Ana', null);
    });

    it('keeps "load more" on the filter in force while a new one is pending', async () => {
      const list = vi.fn(() => of({ data: [customer('1')], next_cursor: 'c1' }));
      const view = setup({ list, search: vi.fn() });
      view.query.set('x'); // not debounced yet
      TestBed.tick();
      view.list.loadMore();
      expect(list).toHaveBeenLastCalledWith('', 'c1');
    });

    it('falls back on the 403 an OpenPOS backend without the list answers', async () => {
      const list = vi.fn(() =>
        throwError(
          () =>
            new ApiError({
              status: 403,
              code: 'FORBIDDEN',
              detail: 'endpoint without access policy',
            }),
        ),
      );
      const search = vi.fn(() => of([customer('7')]));
      const view = setup({ list, search });
      expect(view.listSupported()).toBe(false);
      await type(view, '1020');
      expect(search).toHaveBeenCalledWith('1020', 50);
      expect(view.rows().map((r) => r.id)).toEqual(['7']);
    });

    it('keeps the list on a real permission denial', () => {
      const list = vi.fn(() =>
        throwError(
          () => new ApiError({ status: 403, code: 'FORBIDDEN', detail: 'customers.read' }),
        ),
      );
      const view = setup({ list, search: vi.fn() });
      expect(view.listSupported()).toBe(true);
    });

    it('lets the newest fallback search win', async () => {
      const answers: Subject<ReturnType<typeof customer>[]>[] = [];
      const list = vi.fn(() => throwError(() => new ApiError({ status: 404 })));
      const search = vi.fn(() => {
        const s = new Subject<ReturnType<typeof customer>[]>();
        answers.push(s);
        return s;
      });
      const view = setup({ list, search });
      await type(view, 'Cli');
      await type(view, 'Clie');
      answers[1].next([customer('new')]);
      answers[0].next([customer('old')]);
      expect(view.rows().map((r) => r.id)).toEqual(['new']);
    });
  });
});
