// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ReportsApi, parseAccepted } from './reports.api';

describe('ReportsApi.export', () => {
  const setup = () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    return { api: TestBed.inject(ReportsApi), http: TestBed.inject(HttpTestingController) };
  };

  it('200 yields the file', async () => {
    const { api, http } = setup();
    const p = firstValueFrom(api.export('/reports/sales', { format: 'csv' }));
    http
      .expectOne((r) => r.url === '/reports/sales' && r.params.get('format') === 'csv')
      .flush(new Blob(['x']), {
        status: 200,
        statusText: 'OK',
      });
    expect((await p).kind).toBe('file');
  });

  it('202 yields the job to follow', async () => {
    const { api, http } = setup();
    const p = firstValueFrom(api.export('/reports/payments', { format: 'pdf' }));
    const body = JSON.stringify({
      job_id: 'j-1',
      status: 'PENDING',
      status_url: '/api/v1/exports/j-1',
    });
    http
      .expectOne((r) => r.url === '/reports/payments')
      .flush(new Blob([body]), {
        status: 202,
        statusText: 'Accepted',
      });
    expect(await p).toEqual({ kind: 'job', jobId: 'j-1' });
  });

  it('parseAccepted requires a job_id', () => {
    expect(parseAccepted('{"job_id":"a","status":"PENDING","status_url":"/x"}').job_id).toBe('a');
    expect(() => parseAccepted('{}')).toThrow();
  });
});
