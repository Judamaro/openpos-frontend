// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import {
  CreatePrintTemplateBody,
  CreatePrinterBody,
  PrintTemplate,
  Printer,
  TemplatePreview,
  UpdatePrintTemplateBody,
  UpdatePrinterBody,
} from './platform.models';

const OPTS = { skipErrorToast: true } as const;

/** TIC-01: printers and print templates (writes need `settings.printing.manage`). */
@Injectable({ providedIn: 'root' })
export class PrintingApi {
  private readonly api = inject(ApiClient);

  printers(branchId?: string): Observable<Printer[]> {
    return this.api
      .get<{ data: Printer[] }>('/printers', { params: { branch_id: branchId }, ...OPTS })
      .pipe(map((r) => r.data));
  }

  createPrinter(body: CreatePrinterBody): Observable<Printer> {
    return this.api.post<Printer>('/printers', body, OPTS);
  }

  updatePrinter(id: string, body: UpdatePrinterBody, version: number): Observable<Printer> {
    return this.api.patch<Printer>(`/printers/${id}`, body, { version, ...OPTS });
  }

  deletePrinter(id: string): Observable<void> {
    return this.api.delete<void>(`/printers/${id}`, OPTS);
  }

  templates(type?: string, paperWidth?: number): Observable<PrintTemplate[]> {
    return this.api
      .get<{ data: PrintTemplate[] }>('/print-templates', {
        params: { type, paper_width: paperWidth },
        ...OPTS,
      })
      .pipe(map((r) => r.data));
  }

  template(id: string): Observable<PrintTemplate> {
    return this.api.get<PrintTemplate>(`/print-templates/${id}`, OPTS);
  }

  createTemplate(body: CreatePrintTemplateBody): Observable<PrintTemplate> {
    return this.api.post<PrintTemplate>('/print-templates', body, OPTS);
  }

  updateTemplate(
    id: string,
    body: UpdatePrintTemplateBody,
    version: number,
  ): Observable<PrintTemplate> {
    return this.api.patch<PrintTemplate>(`/print-templates/${id}`, body, { version, ...OPTS });
  }

  deleteTemplate(id: string): Observable<void> {
    return this.api.delete<void>(`/print-templates/${id}`, OPTS);
  }

  /** Renders the SAVED template with a sample sale; `printerId` picks its paper width and codepage. */
  preview(id: string, printerId?: string): Observable<TemplatePreview> {
    return this.api.post<TemplatePreview>(
      `/print-templates/${id}/preview`,
      printerId ? { printer_id: printerId } : {},
      OPTS,
    );
  }
}
