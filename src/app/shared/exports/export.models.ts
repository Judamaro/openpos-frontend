// SPDX-License-Identifier: AGPL-3.0-or-later

/** `GET /exports/{job_id}`. Statuses: PENDING, PROCESSING, COMPLETED, FAILED, EXPIRED. */
export interface ExportJob {
  job_id: string;
  report: string;
  format: string;
  status: string;
  row_count: number;
  created_at: string;
  completed_at: string | null;
  expires_at: string | null;
  error: string | null;
  download_url: string | null;
}

/** Body of the `202 Accepted` answer of a report endpoint. */
export interface ExportAccepted {
  job_id: string;
  status: string;
  status_url: string;
}
