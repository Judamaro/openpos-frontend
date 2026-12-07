// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { VariantSearch } from './variant-search';

describe('VariantSearch', () => {
  let http: HttpTestingController;
  let search: VariantSearch;
  const permissions = new Set<string>();

  beforeEach(() => {
    permissions.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthStore, useValue: { hasPermission: (p: string) => permissions.has(p) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    search = TestBed.inject(VariantSearch);
  });
  afterEach(() => http.verify());

  it('does not call the API for terms shorter than 2 characters', async () => {
    expect(await firstValueFrom(search.search(' a '))).toEqual([]);
    http.expectNone(() => true);
  });

  it('uses /pos/search with pos.catalog.read', async () => {
    permissions.add('pos.catalog.read');
    const res = firstValueFrom(search.search('cola'));
    const r = http.expectOne((x) => x.url === '/pos/search');
    expect(r.request.params.get('q')).toBe('cola');
    r.flush({
      data: [{ id: 'v1', sku: 'C1', display_name: 'Cola', track_stock: false, price: '1' }],
    });
    expect(await res).toEqual([{ id: 'v1', sku: 'C1', display_name: 'Cola', track_stock: false }]);
  });

  it('falls back to /stock?q= (variant_id mapped) without pos.catalog.read', async () => {
    const res = firstValueFrom(search.search('cola', 'b1'));
    const r = http.expectOne((x) => x.url === '/stock');
    expect(r.request.params.get('q')).toBe('cola');
    expect(r.request.params.get('branch_id')).toBe('b1');
    r.flush({ data: [{ variant_id: 'v9', sku: 'C9', display_name: 'Cola 9' }] });
    expect(await res).toEqual([{ id: 'v9', sku: 'C9', display_name: 'Cola 9', track_stock: null }]);
  });

  it('uses /products?q= with catalog.read, listing active variants also without stock', async () => {
    permissions.add('catalog.read');
    const res = firstValueFrom(search.search('cola', null, 15, true));
    const r = http.expectOne((x) => x.url === '/products');
    expect(r.request.params.get('filter[status]')).toBe('active');
    r.flush({
      data: [
        {
          name: 'Cola',
          track_stock: true,
          variants: [
            { id: 'v1', sku: 'C1', name_suffix: '350 ml', status: 'ACTIVE' },
            { id: 'v2', sku: 'C2', name_suffix: null, status: 'ARCHIVED' },
          ],
        },
      ],
    });
    expect(await res).toEqual([
      { id: 'v1', sku: 'C1', display_name: 'Cola 350 ml', track_stock: true },
    ]);
  });

  it('offers the default variant of a catalog row that carries no variant list', async () => {
    permissions.add('catalog.read');
    const res = firstValueFrom(search.search('cola', null, 15, true));
    http
      .expectOne((x) => x.url === '/products')
      .flush({
        data: [
          {
            name: 'Cola',
            track_stock: true,
            variant: { id: 'v1', sku: 'C1', name_suffix: null, status: 'ACTIVE' },
          },
        ],
      });
    expect(await res).toEqual([{ id: 'v1', sku: 'C1', display_name: 'Cola', track_stock: true }]);
  });

  it('keeps the branch stock search with catalog.read unless the caller opts into the catalog', async () => {
    permissions.add('catalog.read');
    const res = firstValueFrom(search.search('cola', 'b1'));
    http.expectOne((x) => x.url === '/stock').flush({ data: [] });
    expect(await res).toEqual([]);
  });
});
