// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { of, throwError } from 'rxjs';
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
  list: {
    items: () => { id: string }[];
    error: () => boolean;
    hasMore: () => boolean;
    loadMore: () => void;
  };
  query: { set: (q: string) => void };
}

describe('CustomersListPage', () => {
  function setup(list: ReturnType<typeof vi.fn>) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        MessageService,
        { provide: CustomersApi, useValue: { list } },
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
    const view = setup(list);

    expect(list).toHaveBeenCalledWith('', null);
    expect(view.list.items().map((r) => r.id)).toEqual(['1', '2']);
    expect(view.list.hasMore()).toBe(true);

    view.list.loadMore();
    expect(list).toHaveBeenLastCalledWith('', 'c1');
    expect(view.list.items().map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(view.list.hasMore()).toBe(false);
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
      const view = setup(list);
      await type(view, 'Ana');
      expect(list).toHaveBeenLastCalledWith('Ana', null);
    });

    it('keeps "load more" on the filter in force while a new one is pending', async () => {
      const list = vi.fn(() => of({ data: [customer('1')], next_cursor: 'c1' }));
      const view = setup(list);
      view.query.set('x'); // not debounced yet
      TestBed.tick();
      view.list.loadMore();
      expect(list).toHaveBeenLastCalledWith('', 'c1');
    });

    it('shows the error when the list fails', () => {
      const list = vi.fn(() =>
        throwError(
          () => new ApiError({ status: 403, code: 'FORBIDDEN', detail: 'customers.read' }),
        ),
      );
      const view = setup(list);
      expect(view.list.error()).toBeTruthy();
      expect(view.list.items()).toEqual([]);
    });
  });
});
