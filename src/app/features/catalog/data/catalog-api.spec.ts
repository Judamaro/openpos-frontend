// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ifMatchInterceptor } from '@core/http/if-match.interceptor';
import { overrideInterceptor } from '@core/http/override.interceptor';
import { CategoriesApi } from './categories.api';
import { IMPORT_MAX_BYTES, ImportsApi, validateImportFile } from './imports.api';
import { ModifiersApi } from './modifiers.api';
import { ProductsApi } from './products.api';
import { TaxesApi } from './taxes.api';

describe('catalog api services', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([ifMatchInterceptor, overrideInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('products: list maps filters and cursor', () => {
    TestBed.inject(ProductsApi)
      .list({ q: ' cola ', status: 'archived', category: 'cat-1', cursor: 'c2' })
      .subscribe();
    const r = http.expectOne((x) => x.url === '/products');
    expect(r.request.method).toBe('GET');
    expect(r.request.params.get('q')).toBe('cola');
    expect(r.request.params.get('filter[status]')).toBe('archived');
    expect(r.request.params.get('filter[category]')).toBe('cat-1');
    expect(r.request.params.get('cursor')).toBe('c2');
    r.flush({ data: [], next_cursor: null });
  });

  it('imports: rows filter by status and omit the empty filter', () => {
    const api = TestBed.inject(ImportsApi);
    api.rows('j1', { status: 'ERROR', cursor: 'c1', limit: 50 }).subscribe();
    const r = http.expectOne((x) => x.url === '/imports/j1/rows');
    expect(r.request.params.get('status')).toBe('ERROR');
    expect(r.request.params.get('cursor')).toBe('c1');
    expect(r.request.params.get('limit')).toBe('50');
    r.flush({ data: [], next_cursor: null });

    api.rows('j1', { status: null }).subscribe();
    const all = http.expectOne((x) => x.url === '/imports/j1/rows');
    expect(all.request.params.has('status')).toBe(false);
    all.flush({ data: [], next_cursor: null });
  });

  it('modifier groups: list filters by status, PATCH sends If-Match, products take ordered ids', () => {
    const api = TestBed.inject(ModifiersApi);
    api.list('archived').subscribe();
    const l = http.expectOne((x) => x.url === '/modifier-groups');
    expect(l.request.params.get('filter[status]')).toBe('archived');
    l.flush({ data: [], next_cursor: null });

    api.update('g1', { max_select: 2 }, 5).subscribe();
    const u = http.expectOne('/modifier-groups/g1');
    expect(u.request.method).toBe('PATCH');
    expect(u.request.headers.get('If-Match')).toBe('"5"');
    u.flush({});

    api.setProductGroups('p1', ['g2', 'g1']).subscribe();
    const p = http.expectOne('/products/p1/modifier-groups');
    expect(p.request.method).toBe('PUT');
    expect(p.request.body).toEqual({ group_ids: ['g2', 'g1'] });
    p.flush({});
  });

  it('products: PATCH uses the product version in If-Match', () => {
    TestBed.inject(ProductsApi).update('p1', { name: 'X' }, 4).subscribe();
    const r = http.expectOne('/products/p1');
    expect(r.request.method).toBe('PATCH');
    expect(r.request.headers.get('If-Match')).toBe('"4"');
    expect(r.request.body).toEqual({ name: 'X' });
    r.flush({});
  });

  it('variants: price PUT uses the VARIANT version and the override token', () => {
    TestBed.inject(ProductsApi)
      .changePrice('v1', { price: '5000.0000', reason: 'ajuste' }, 9, 'tok-1')
      .subscribe();
    const r = http.expectOne('/variants/v1/price');
    expect(r.request.method).toBe('PUT');
    expect(r.request.headers.get('If-Match')).toBe('"9"');
    expect(r.request.headers.get('X-Override-Token')).toBe('tok-1');
    expect(r.request.body).toEqual({ price: '5000.0000', reason: 'ajuste' });
    r.flush({});
  });

  it('variants: price history is cursor paged', () => {
    TestBed.inject(ProductsApi).priceHistory('v1', 'cur').subscribe();
    const r = http.expectOne((x) => x.url === '/variants/v1/price-history');
    expect(r.request.params.get('cursor')).toBe('cur');
    r.flush({ data: [], next_cursor: null });
  });

  it('products: archive, restore, delete and export use the right verbs and filters', () => {
    const api = TestBed.inject(ProductsApi);
    api.archive('p1').subscribe();
    expect(http.expectOne('/products/p1/archive').request.method).toBe('POST');
    api.restore('p1').subscribe();
    expect(http.expectOne('/products/p1/restore').request.method).toBe('POST');
    api.delete('p1').subscribe();
    expect(http.expectOne('/products/p1').request.method).toBe('DELETE');
    api.exportCsv({ status: 'active', category: 'c1' }).subscribe();
    const r = http.expectOne((x) => x.url === '/exports/products.csv');
    expect(r.request.params.get('filter[status]')).toBe('active');
    expect(r.request.params.get('filter[category]')).toBe('c1');
    expect(r.request.responseType).toBe('blob');
  });

  it('categories: list unwraps data, PATCH carries If-Match', () => {
    const api = TestBed.inject(CategoriesApi);
    let got: unknown[] = [];
    api.list().subscribe((l) => (got = l));
    http.expectOne('/categories').flush({ data: [{ id: 'a' }], next_cursor: null });
    expect(got).toHaveLength(1);
    api.update('a', { parent_id: null }, 3).subscribe();
    const r = http.expectOne('/categories/a');
    expect(r.request.headers.get('If-Match')).toBe('"3"');
    expect(r.request.body).toEqual({ parent_id: null });
  });

  it('taxes: rates/profiles CRUD and the DIAN template import', () => {
    const api = TestBed.inject(TaxesApi);
    api.updateRate('r1', { status: 'INACTIVE' }, 2).subscribe();
    const upd = http.expectOne('/tax-rates/r1');
    expect(upd.request.method).toBe('PATCH');
    expect(upd.request.headers.get('If-Match')).toBe('"2"');
    api.deleteProfile('t1').subscribe();
    expect(http.expectOne('/tax-profiles/t1').request.method).toBe('DELETE');
    api.importTemplate().subscribe();
    const imp = http.expectOne((x) => x.url === '/tax-profiles/import-template');
    expect(imp.request.method).toBe('POST');
    expect(imp.request.params.get('template')).toBe('co-dian');
    api.effectiveTax('p9').subscribe();
    expect(http.expectOne('/products/p9/effective-tax').request.method).toBe('GET');
  });

  it('imports: multipart upload with all fields; apply and errors.csv', () => {
    const api = TestBed.inject(ImportsApi);
    const file = new File(['sku,name\n'], 'p.csv', { type: 'text/csv' });
    api
      .upload(file, {
        mode: 'UPSERT',
        delimiter: ';',
        skipInvalid: true,
        createMissingCategories: false,
      })
      .subscribe();
    const r = http.expectOne('/imports/products');
    const form = r.request.body as FormData;
    expect(r.request.method).toBe('POST');
    expect(form.get('file')).toBeInstanceOf(File);
    expect(form.get('mode')).toBe('UPSERT');
    expect(form.get('delimiter')).toBe(';');
    expect(form.get('skip_invalid')).toBe('true');
    expect(form.get('create_missing_categories')).toBe('false');
    api.apply('j1').subscribe();
    expect(http.expectOne('/imports/j1/apply').request.method).toBe('POST');
    api.errorsCsv('j1').subscribe();
    expect(http.expectOne('/imports/j1/errors.csv').request.responseType).toBe('blob');
    api.template().subscribe();
    http.expectOne('/imports/templates/products.csv');
  });

  it('import file check mirrors the 20 MB backend limit', () => {
    expect(validateImportFile({ size: IMPORT_MAX_BYTES })).toBeNull();
    expect(validateImportFile({ size: IMPORT_MAX_BYTES + 1 })).toBe('FILE_TOO_LARGE');
  });
});
