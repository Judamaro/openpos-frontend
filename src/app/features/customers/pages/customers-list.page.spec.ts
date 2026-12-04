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
});
