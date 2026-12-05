// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { of } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { SuppliersApi } from '../data/suppliers.api';
import { SuppliersListPage } from './suppliers-list.page';

const supplier = (id: string) => ({ id, name: `Proveedor ${id}`, status: 'ACTIVE' });

interface View {
  list: { items: () => { id: string }[]; hasMore: () => boolean; loadMore: () => void };
  onStatus: (s: string | null) => void;
}

describe('SuppliersListPage', () => {
  function setup(list: ReturnType<typeof vi.fn>) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        MessageService,
        { provide: SuppliersApi, useValue: { list } },
        { provide: AuthStore, useValue: { hasPermission: () => true } },
      ],
    });
    return TestBed.createComponent(SuppliersListPage).componentInstance as unknown as View;
  }

  it('lists active suppliers first and pages with the filter in force', () => {
    const list = vi
      .fn()
      .mockReturnValueOnce(of({ data: [supplier('1')], next_cursor: 'c1' }))
      .mockReturnValueOnce(of({ data: [supplier('2')], next_cursor: null }));
    const view = setup(list);
    expect(list).toHaveBeenCalledWith({ q: '', status: 'ACTIVE', cursor: null });
    view.list.loadMore();
    expect(list).toHaveBeenLastCalledWith({ q: '', status: 'ACTIVE', cursor: 'c1' });
    expect(view.list.items().map((s) => s.id)).toEqual(['1', '2']);
  });

  it('a status change reloads from the first page', () => {
    const list = vi
      .fn()
      .mockReturnValueOnce(of({ data: [supplier('1')], next_cursor: 'c1' }))
      .mockReturnValueOnce(of({ data: [supplier('9')], next_cursor: null }));
    const view = setup(list);
    view.onStatus(null);
    expect(list).toHaveBeenLastCalledWith({ q: '', status: null, cursor: null });
    expect(view.list.items().map((s) => s.id)).toEqual(['9']);
    expect(view.list.hasMore()).toBe(false);
  });
});
