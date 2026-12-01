// SPDX-License-Identifier: AGPL-3.0-or-later
import { Observable } from 'rxjs';
import { pollJob } from '@shared/util/poll';
import { ImportJob, ImportStatus } from './models';

/** UI step of the import wizard derived from the job (or its absence). */
export type ImportStep =
  'upload' | 'validating' | 'validated' | 'applying' | 'completed' | 'failed';

export function stepOf(job: Pick<ImportJob, 'status'> | null): ImportStep {
  if (!job) return 'upload';
  switch (job.status) {
    case 'UPLOADED':
    case 'VALIDATING':
      return 'validating';
    case 'VALIDATED':
      return 'validated';
    case 'APPLYING':
      return 'applying';
    case 'COMPLETED':
      return 'completed';
    case 'FAILED':
      return 'failed';
  }
}

/** Poll stops when the job needs the user (VALIDATED) or is done (COMPLETED/FAILED). */
export const isSettled = (status: ImportStatus): boolean =>
  status === 'VALIDATED' || status === 'COMPLETED' || status === 'FAILED';

/** Apply is only possible from VALIDATED with at least one valid row (or skip_invalid / no error rows). */
export function canApply(job: ImportJob | null): boolean {
  if (!job || job.status !== 'VALIDATED') return false;
  return job.error_rows === 0 || job.options.skip_invalid;
}

export const hasErrorReport = (job: ImportJob | null): boolean =>
  !!job && (job.error_rows > 0 || job.warning_rows > 0 || job.error_report_asset_id !== null);

/** `validate`: stop at VALIDATED/COMPLETED/FAILED. `apply`: keep polling through VALIDATED until COMPLETED/FAILED. */
export type PollPhase = 'validate' | 'apply';

export const isPhaseDone = (status: ImportStatus, phase: PollPhase): boolean =>
  phase === 'apply' ? status === 'COMPLETED' || status === 'FAILED' : isSettled(status);

/** Polls a job until the phase is done; emits every intermediate state. */
export function pollImport(
  fetch: () => Observable<ImportJob>,
  phase: PollPhase,
  intervalMs = 1500,
): Observable<ImportJob> {
  return pollJob<ImportJob>(fetch, { intervalMs, isTerminal: (j) => isPhaseDone(j.status, phase) });
}
