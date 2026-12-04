// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { PosVariant } from './models';
import { PosApi } from './pos.api';

const v = (id: string, name = id) => ({ id, sku: id, display_name: name }) as PosVariant;

describe('PosApi.catalog', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('follows the snapshot cursor to the end and keeps the latest copy of each variant', () => {
    let result: PosVariant[] = [];
    TestBed.inject(PosApi)
      .catalog()
      .subscribe((list) => (result = list));

    const first = http.expectOne((r) => r.url === '/pos/catalog-snapshot');
    expect(first.request.params.has('since')).toBe(false);
    expect(first.request.params.get('limit')).toBe('2000');
    first.flush({ changed: [v('a'), v('b')], deleted: [], next_cursor: 'c1', has_more: true });

    const second = http.expectOne((r) => r.url === '/pos/catalog-snapshot');
    expect(second.request.params.get('since')).toBe('c1');
    // `a` was edited while paging, so it comes back with its new name.
    second.flush({
      changed: [v('c'), v('a', 'a edited')],
      deleted: ['z'],
      next_cursor: 'c2',
      has_more: false,
    });

    expect(result.map((x) => x.display_name)).toEqual(['a edited', 'b', 'c']);
  });

  it('drops a variant collected earlier that a later page reports as deleted', () => {
    let result: PosVariant[] = [];
    TestBed.inject(PosApi)
      .catalog()
      .subscribe((list) => (result = list));

    http
      .expectOne((r) => r.url === '/pos/catalog-snapshot')
      .flush({ changed: [v('a'), v('b')], deleted: [], next_cursor: 'c1', has_more: true });
    http
      .expectOne((r) => r.url === '/pos/catalog-snapshot')
      .flush({ changed: [v('c')], deleted: ['a'], next_cursor: 'c2', has_more: false });

    expect(result.map((x) => x.id)).toEqual(['b', 'c']);
  });
});
