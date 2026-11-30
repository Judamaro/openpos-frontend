// SPDX-License-Identifier: AGPL-3.0-or-later
import { Observable, firstValueFrom, of, toArray } from 'rxjs';
import { canApply, hasErrorReport, isPhaseDone, pollImport, stepOf } from './import-flow';
import { ImportJob, ImportStatus } from './models';

const job = (status: ImportStatus, over: Partial<ImportJob> = {}): ImportJob => ({
  id: 'j1',
  type: 'PRODUCTS',
  mode: 'UPSERT',
  status,
  total_rows: 10,
  valid_rows: 10,
  error_rows: 0,
  warning_rows: 0,
  created_rows: 0,
  updated_rows: 0,
  unchanged_rows: 0,
  options: { delimiter: ',', skip_invalid: false, create_missing_categories: false },
  error_report_asset_id: null,
  failure_reason: null,
  created_at: '2026-01-01T00:00:00Z',
  started_at: null,
  finished_at: null,
  version: 1,
  ...over,
});

describe('import flow', () => {
  it('maps job status to the wizard step', () => {
    expect(stepOf(null)).toBe('upload');
    expect(stepOf(job('UPLOADED'))).toBe('validating');
    expect(stepOf(job('VALIDATING'))).toBe('validating');
    expect(stepOf(job('VALIDATED'))).toBe('validated');
    expect(stepOf(job('APPLYING'))).toBe('applying');
    expect(stepOf(job('COMPLETED'))).toBe('completed');
    expect(stepOf(job('FAILED'))).toBe('failed');
  });

  it('apply is only possible from VALIDATED and not with errors unless skip_invalid', () => {
    expect(canApply(job('VALIDATED'))).toBe(true);
    expect(canApply(job('VALIDATING'))).toBe(false);
    expect(canApply(job('COMPLETED'))).toBe(false);
    expect(canApply(job('VALIDATED', { error_rows: 2 }))).toBe(false);
    expect(
      canApply(
        job('VALIDATED', {
          error_rows: 2,
          options: { delimiter: ',', skip_invalid: true, create_missing_categories: false },
        }),
      ),
    ).toBe(true);
    expect(canApply(null)).toBe(false);
  });

  it('shows the error report when there are errors, warnings or a report asset', () => {
    expect(hasErrorReport(job('VALIDATED'))).toBe(false);
    expect(hasErrorReport(job('VALIDATED', { warning_rows: 1 }))).toBe(true);
    expect(hasErrorReport(job('VALIDATED', { error_report_asset_id: 'a' }))).toBe(true);
  });

  it('phase completion: validate stops at VALIDATED, apply keeps going until COMPLETED/FAILED', () => {
    expect(isPhaseDone('VALIDATED', 'validate')).toBe(true);
    expect(isPhaseDone('VALIDATING', 'validate')).toBe(false);
    expect(isPhaseDone('VALIDATED', 'apply')).toBe(false);
    expect(isPhaseDone('APPLYING', 'apply')).toBe(false);
    expect(isPhaseDone('COMPLETED', 'apply')).toBe(true);
    expect(isPhaseDone('FAILED', 'apply')).toBe(true);
  });

  it('poller emits every state and completes at the end of the phase', async () => {
    const seq: ImportStatus[] = ['VALIDATING', 'VALIDATING', 'VALIDATED'];
    let i = 0;
    const fetch = (): Observable<ImportJob> => of(job(seq[Math.min(i++, seq.length - 1)]));
    const states = await firstValueFrom(pollImport(fetch, 'validate', 1).pipe(toArray()));
    expect(states.map((s) => s.status)).toEqual(['VALIDATING', 'VALIDATING', 'VALIDATED']);
  });

  it('apply poller ignores a stale VALIDATED and waits for COMPLETED', async () => {
    const seq: ImportStatus[] = ['VALIDATED', 'APPLYING', 'COMPLETED'];
    let i = 0;
    const fetch = (): Observable<ImportJob> => of(job(seq[Math.min(i++, seq.length - 1)]));
    const states = await firstValueFrom(pollImport(fetch, 'apply', 1).pipe(toArray()));
    expect(states.map((s) => s.status)).toEqual(['VALIDATED', 'APPLYING', 'COMPLETED']);
  });
});
