// SPDX-License-Identifier: AGPL-3.0-or-later
// Snake_case wire models of the platform endpoints (audit, backups, export-all, API keys, printing).
// None of these carry money: integers (retention days, paper width, schedule hour) are JSON numbers.

// ---- Audit (SEG-01) ----
export interface AuditEntry {
  id: string;
  seq: number;
  created_at: string;
  actor_id: string | null;
  authorized_by: string | null;
  terminal_id: string | null;
  branch_id: string | null;
  ip: string | null;
  user_agent: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  before: unknown;
  after: unknown;
  request_id: string | null;
  prev_hash: string;
  hash: string;
}

/** `GET /audit/verify` (always 200, even when the chain is broken). */
export interface AuditVerification {
  valid: boolean;
  first_broken_id: string | null;
  first_broken_seq: number | null;
  checked: number;
}

export interface AuditArchive {
  id: string;
  partition: string;
  range_from: string;
  range_to: string;
  row_count: number;
  sha256: string;
  signature: string;
  created_at: string;
}

// ---- Backups (SEG-02) ----
export type BackupStatus = 'RUNNING' | 'COMPLETED' | 'FAILED' | string;

export interface Backup {
  id: string;
  kind: string;
  status: BackupStatus;
  started_at: string;
  finished_at: string | null;
  size_bytes: number | null;
  checksum: string | null;
  file_name: string | null;
  core_version: string | null;
  schema_version: unknown;
  destinations: unknown;
  verified_at: string | null;
  error: string | null;
  created_by: string | null;
}

export interface BackupSettings {
  schedule_hour: number;
  retention_daily: number;
  retention_weekly: number;
  retention_monthly: number;
  destination_path: string | null;
  test_restore_enabled: boolean;
  updated_at: string;
  version: number;
}

/** Body of `PUT /settings/backups` (If-Match). Integers are JSON numbers. */
export interface BackupSettingsBody {
  schedule_hour: number;
  retention_daily: number;
  retention_weekly: number;
  retention_monthly: number;
  destination_path: string;
  test_restore_enabled: boolean;
}

/** Body of `POST /backups/{id}/restore`: the backend only accepts the Spanish phrase. */
export interface RestoreBackupBody {
  password: string;
  confirmation: 'RESTAURAR';
}

export interface RestoreResult {
  backup_file: string;
  backup_created_at: string;
  pre_restore_backup_id: string | null;
  migrations_applied: boolean;
  tables: number;
  rows: number;
  asset_files: number;
  restored_at: string;
}

// ---- Export all (OSS-05) ----
export interface ExportAllBody {
  password?: string;
}

// ---- API keys (API-01) ----
export interface ApiKey {
  id: string;
  name: string;
  user_id: string;
  key_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  version: number;
}

/** `POST /api-keys` (201): `secret` is the full `pos_sk_<id>_<secret>` key and is returned only here. */
export interface CreatedApiKey {
  key: ApiKey;
  secret: string;
  version: number;
}

export interface CreateApiKeyBody {
  name: string;
  user_id: string;
  scopes: string[];
  expires_at: string | null;
}

export interface UpdateApiKeyBody {
  name?: string;
  scopes?: string[];
  expires_at?: string;
  clear_expiry?: boolean;
}

// ---- Printing (TIC-01) ----
export const PRINTER_CONNECTIONS = ['USB', 'NETWORK', 'BLUETOOTH', 'SERIAL', 'BROWSER'] as const;
export const PRINTER_CODEPAGES = [
  'CP437',
  'CP850',
  'CP858',
  'CP860',
  'CP863',
  'CP865',
  'CP1252',
] as const;
export const PAPER_WIDTHS = [58, 80] as const;
export const TEMPLATE_TYPES = ['RECEIPT', 'Z_REPORT', 'CASH_MOVEMENT', 'KITCHEN'] as const;

export type PrinterConnection = (typeof PRINTER_CONNECTIONS)[number];
export type PaperWidth = (typeof PAPER_WIDTHS)[number];
export type TemplateType = (typeof TEMPLATE_TYPES)[number];

export interface Printer {
  id: string;
  branch_id: string | null;
  name: string;
  connection_type: PrinterConnection;
  address: string | null;
  paper_width: PaperWidth;
  columns: number;
  codepage: string;
  status: 'ACTIVE' | 'DISABLED';
  version: number;
}

export interface CreatePrinterBody {
  id?: string;
  branch_id: string | null;
  name: string;
  connection_type: PrinterConnection;
  address: string | null;
  paper_width: PaperWidth;
  codepage: string;
}

/** `PATCH /printers/{id}`; `address: null` clears it. */
export interface UpdatePrinterBody {
  name?: string;
  connection_type?: PrinterConnection;
  address?: string | null;
  paper_width?: PaperWidth;
  codepage?: string;
  status?: 'ACTIVE' | 'DISABLED';
}

export interface PrintTemplate {
  id: string;
  type: TemplateType;
  name: string;
  body: string;
  is_default: boolean;
  paper_width: PaperWidth;
  register_id: string | null;
  version: number;
}

export interface CreatePrintTemplateBody {
  id?: string;
  type: TemplateType;
  name: string;
  body: string;
  is_default: boolean;
  paper_width: PaperWidth;
  register_id: string | null;
}

/** `PATCH /print-templates/{id}`; `register_id: null` clears the register binding. */
export interface UpdatePrintTemplateBody {
  name?: string;
  body?: string;
  is_default?: boolean;
  paper_width?: PaperWidth;
  register_id?: string | null;
}

/** `POST /print-templates/{id}/preview`. */
export interface TemplatePreview {
  columns: number;
  text: string;
  escpos_base64: string;
}
