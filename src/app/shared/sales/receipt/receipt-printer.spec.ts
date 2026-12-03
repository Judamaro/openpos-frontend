// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { DirectPrintError, DirectPrinter } from '@shared/printing/direct-printer';
import { ReceiptPrinter } from './receipt-printer';

describe('ReceiptPrinter (direct ESC/POS)', () => {
  let http: HttpTestingController;
  let send: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    send = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: TranslocoService,
          useValue: { translate: (k: string) => k },
        },
        {
          provide: DirectPrinter,
          useValue: {
            config: () => ({ printer_id: 'p1' }),
            enabled: () => true,
            supports: () => true,
            send,
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  async function flushReceipt(path: string, method: string) {
    const req = http.expectOne((r) => r.url.endsWith(path));
    expect(req.request.method).toBe(method);
    expect(req.request.params.get('format')).toBe('escpos');
    expect(req.request.params.get('printer_id')).toBe('p1');
    req.flush(new Blob([new Uint8Array([0x1b, 0x40])]));
    // Let the blob be read and the bytes sent before the status report goes out.
    return vi.waitFor(() => http.expectOne((r) => r.url.endsWith('/sales/s1/print-status')));
  }

  it('prints the original as ESC/POS and reports PRINTED with the printer', async () => {
    const printer = TestBed.inject(ReceiptPrinter);
    const done = printer.print('s1', null);
    const report = await flushReceipt('/sales/s1/receipt', 'GET');
    expect(send).toHaveBeenCalledWith(
      new Uint8Array([0x1b, 0x40]),
      expect.objectContaining({ printer_id: 'p1' }),
    );
    expect(report.request.body).toEqual({ status: 'PRINTED', printer_id: 'p1' });
    report.flush({});
    await expect(done).resolves.toEqual({ ok: true });
  });

  it('reprints the copy through POST /reprint and reports FAILED when the device fails', async () => {
    send.mockRejectedValue(new DirectPrintError('deviceMissing'));
    const printer = TestBed.inject(ReceiptPrinter);
    const done = printer.printCopyDirect('s1');
    const report = await flushReceipt('/sales/s1/reprint', 'POST');
    expect(report.request.body).toMatchObject({ status: 'FAILED', printer_id: 'p1' });
    report.flush({});
    await expect(done).resolves.toEqual({
      ok: false,
      detail: 'printing.direct.errors.deviceMissing',
    });
  });
});
