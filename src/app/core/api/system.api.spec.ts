// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SKIP_AUTH } from './api-context';
import { SystemApi, SystemVersion, shortCommit } from './system.api';

describe('SystemApi', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('reads the server version with a short commit', () => {
    let got: SystemVersion | null = null;
    TestBed.inject(SystemApi)
      .version()
      .subscribe((v) => (got = v));
    const req = http.expectOne('/system/version');
    expect(req.request.context.get(SKIP_AUTH)).toBe(true);
    req.flush({ version: '0.1.0', commit: '23474c0abcdef', api_version: 'v1' });
    expect(got).toEqual({ version: '0.1.0', commit: '23474c0', api_version: 'v1' });
  });

  it('is null when the server cannot answer', () => {
    let got: SystemVersion | null | undefined;
    TestBed.inject(SystemApi)
      .version()
      .subscribe((v) => (got = v));
    http.expectOne('/system/version').flush(null, { status: 502, statusText: 'Bad Gateway' });
    expect(got).toBeNull();
  });

  it('is cached for the tab: a second read makes no request', () => {
    const api = TestBed.inject(SystemApi);
    api.version().subscribe();
    http.expectOne('/system/version').flush({ version: '0.2.0', commit: null, api_version: 'v1' });
    let got: SystemVersion | null = null;
    api.version().subscribe((v) => (got = v));
    http.expectNone('/system/version');
    expect(got).toEqual({ version: '0.2.0', commit: null, api_version: 'v1' });
  });

  it('shortens commits', () => {
    expect(shortCommit(null)).toBeNull();
    expect(shortCommit('abc')).toBe('abc');
  });
});
