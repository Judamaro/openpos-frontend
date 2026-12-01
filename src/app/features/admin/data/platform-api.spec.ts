// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ifMatchInterceptor } from '@core/http/if-match.interceptor';
import { expiryIso } from '../components/api-key-dialog.component';
import { ApiKeysApi } from './api-keys.api';
import { AuditApi } from './audit.api';
import { BackupsApi } from './backups.api';
import { ExportAllApi } from './export-all.api';
import { PrintingApi } from './printing.api';

describe('platform api wire types', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([ifMatchInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  describe('backups', () => {
    it('restore sends the password and ALWAYS the Spanish phrase', () => {
      TestBed.inject(BackupsApi).restore('b1', 'pw').subscribe();
      const r = http.expectOne('/backups/b1/restore');
      expect(r.request.method).toBe('POST');
      expect(r.request.body).toEqual({ password: 'pw', confirmation: 'RESTAURAR' });
      r.flush({});
    });

    it('settings PUT sends integers as JSON numbers with If-Match', () => {
      TestBed.inject(BackupsApi)
        .saveSettings(
          {
            schedule_hour: 3,
            retention_daily: 7,
            retention_weekly: 4,
            retention_monthly: 12,
            destination_path: '',
            test_restore_enabled: true,
          },
          5,
        )
        .subscribe();
      const r = http.expectOne('/settings/backups');
      expect(r.request.method).toBe('PUT');
      expect(r.request.headers.get('If-Match')).toBe('"5"');
      const b = r.request.body as Record<string, unknown>;
      for (const k of ['schedule_hour', 'retention_daily', 'retention_weekly', 'retention_monthly'])
        expect(typeof b[k]).toBe('number');
      expect(typeof b['test_restore_enabled']).toBe('boolean');
      expect(JSON.stringify(b)).toContain('"schedule_hour":3');
      r.flush({});
    });

    it('create is a bodyless POST and list is cursor-paged', () => {
      const api = TestBed.inject(BackupsApi);
      api.create().subscribe();
      const c = http.expectOne('/backups');
      expect(c.request.method).toBe('POST');
      expect(c.request.body).toBeNull();
      c.flush({});
      api.list('cur').subscribe();
      const l = http.expectOne((x) => x.url === '/backups');
      expect(l.request.params.get('cursor')).toBe('cur');
      expect(l.request.params.get('limit')).toBe('25');
      l.flush({ data: [], next_cursor: null });
    });
  });

  describe('api keys', () => {
    it('create body: scopes array, ISO expiry or null, no secret field', () => {
      TestBed.inject(ApiKeysApi)
        .create({ name: 'ERP', user_id: 'u1', scopes: ['sales.read'], expires_at: null })
        .subscribe();
      const r = http.expectOne('/api-keys');
      expect(r.request.method).toBe('POST');
      expect(r.request.body).toEqual({
        name: 'ERP',
        user_id: 'u1',
        scopes: ['sales.read'],
        expires_at: null,
      });
      r.flush({});
    });

    it('revoke is POST /revoke and update uses PATCH with If-Match', () => {
      const api = TestBed.inject(ApiKeysApi);
      api.revoke('k1').subscribe();
      const rv = http.expectOne('/api-keys/k1/revoke');
      expect(rv.request.method).toBe('POST');
      rv.flush({});
      api.update('k1', { name: 'x', clear_expiry: true }, 2).subscribe();
      const u = http.expectOne('/api-keys/k1');
      expect(u.request.method).toBe('PATCH');
      expect(u.request.headers.get('If-Match')).toBe('"2"');
      expect(u.request.body).toEqual({ name: 'x', clear_expiry: true });
      u.flush({});
    });

    it('list unwraps { data }', () => {
      let out: unknown;
      TestBed.inject(ApiKeysApi)
        .list()
        .subscribe((v) => (out = v));
      http.expectOne('/api-keys').flush({ data: [{ id: 'k1' }], next_cursor: null });
      expect(out).toEqual([{ id: 'k1' }]);
    });

    it('expiry day -> last second of that day in the business timezone', () => {
      expect(expiryIso('2026-12-31', 'America/Bogota')).toBe('2027-01-01T04:59:59.000Z');
      expect(expiryIso(null, 'America/Bogota')).toBeNull();
    });
  });

  describe('printing', () => {
    it('printer create/update send paper_width as a number', () => {
      const api = TestBed.inject(PrintingApi);
      api
        .createPrinter({
          branch_id: null,
          name: 'Caja 1',
          connection_type: 'NETWORK',
          address: '10.0.0.5:9100',
          paper_width: 80,
          codepage: 'CP437',
        })
        .subscribe();
      const c = http.expectOne('/printers');
      expect(typeof (c.request.body as { paper_width: unknown }).paper_width).toBe('number');
      c.flush({});
      api.updatePrinter('p1', { paper_width: 58, address: null }, 3).subscribe();
      const u = http.expectOne('/printers/p1');
      expect(u.request.method).toBe('PATCH');
      expect(u.request.headers.get('If-Match')).toBe('"3"');
      expect(u.request.body).toEqual({ paper_width: 58, address: null });
      u.flush({});
    });

    it('template preview POSTs to /{id}/preview with an empty body, or the printer id', () => {
      const api = TestBed.inject(PrintingApi);
      api.preview('t1').subscribe();
      const a = http.expectOne('/print-templates/t1/preview');
      expect(a.request.method).toBe('POST');
      expect(a.request.body).toEqual({});
      a.flush({ columns: 48, text: 'x', escpos_base64: '' });
      api.preview('t1', 'p9').subscribe();
      const b = http.expectOne('/print-templates/t1/preview');
      expect(b.request.body).toEqual({ printer_id: 'p9' });
      b.flush({ columns: 32, text: 'x', escpos_base64: '' });
    });

    it('template create sends paper_width number, is_default boolean, register_id null', () => {
      TestBed.inject(PrintingApi)
        .createTemplate({
          type: 'RECEIPT',
          name: 'T',
          body: '{{rule}}',
          is_default: true,
          paper_width: 58,
          register_id: null,
        })
        .subscribe();
      const r = http.expectOne('/print-templates');
      const b = r.request.body as Record<string, unknown>;
      expect(typeof b['paper_width']).toBe('number');
      expect(typeof b['is_default']).toBe('boolean');
      expect(b['register_id']).toBeNull();
      r.flush({});
    });

    it('template list filters use type and paper_width', () => {
      TestBed.inject(PrintingApi).templates('RECEIPT', 58).subscribe();
      const r = http.expectOne((x) => x.url === '/print-templates');
      expect(r.request.params.get('type')).toBe('RECEIPT');
      expect(r.request.params.get('paper_width')).toBe('58');
      r.flush({ data: [], next_cursor: null });
    });
  });

  describe('audit and export-all', () => {
    it('audit list passes filters, cursor and numeric limit as query', () => {
      TestBed.inject(AuditApi).list({ action: 'sale.voided' }, 'c1', 50).subscribe();
      const r = http.expectOne((x) => x.url === '/audit');
      expect(r.request.params.get('action')).toBe('sale.voided');
      expect(r.request.params.get('cursor')).toBe('c1');
      expect(r.request.params.get('limit')).toBe('50');
      r.flush({ data: [], next_cursor: null });
    });

    it('verify only carries the range', () => {
      TestBed.inject(AuditApi).verify({ from: '2026-12-01T05:00:00.000Z' }).subscribe();
      const r = http.expectOne((x) => x.url === '/audit/verify');
      expect(r.request.params.keys()).toEqual(['from']);
      r.flush({ valid: true, first_broken_id: null, first_broken_seq: null, checked: 10 });
    });

    it('export-all sends {} without a password and { password } with one', () => {
      const api = TestBed.inject(ExportAllApi);
      api.start().subscribe();
      const a = http.expectOne('/system/export-all');
      expect(a.request.body).toEqual({});
      a.flush({ job_id: 'j', status: 'PENDING', status_url: '/x' });
      api.start('a-long-password').subscribe();
      const b = http.expectOne('/system/export-all');
      expect(b.request.body).toEqual({ password: 'a-long-password' });
      b.flush({ job_id: 'j', status: 'PENDING', status_url: '/x' });
    });
  });
});
