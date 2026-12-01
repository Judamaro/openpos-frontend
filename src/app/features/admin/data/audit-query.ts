// SPDX-License-Identifier: AGPL-3.0-or-later
import { QueryValue } from '@core/api/api-client';
import { zonedDayStartIso } from '@shared/util/zoned-time';

/** Filters of the audit screen. Dates are business-timezone calendar days (`YYYY-MM-DD`). */
export interface AuditFilters {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  from: string | null;
  to: string | null;
}

export const EMPTY_AUDIT_FILTERS: AuditFilters = {
  actorId: null,
  action: '',
  entityType: '',
  entityId: '',
  from: null,
  to: null,
};

const blank = (s: string | null | undefined): string | undefined => s?.trim() || undefined;

/** Instant range of the filter days: `from` = start of its day, `to` = last millisecond of its day (backend `to` is inclusive). */
export function auditRange(
  f: Pick<AuditFilters, 'from' | 'to'>,
  timeZone: string,
): { from?: string; to?: string } {
  const out: { from?: string; to?: string } = {};
  if (f.from) {
    const iso = zonedDayStartIso(f.from, timeZone);
    if (iso) out.from = iso;
  }
  if (f.to) {
    const next = zonedDayStartIso(f.to, timeZone, 1);
    if (next) out.to = new Date(new Date(next).getTime() - 1).toISOString();
  }
  return out;
}

/** Query string of `GET /audit`, `/audit/export` and `/audit/verify` (the last one only uses the range). */
export function buildAuditParams(
  f: AuditFilters,
  timeZone: string,
  extra: Record<string, QueryValue> = {},
): Record<string, QueryValue> {
  return {
    actor_id: f.actorId ?? undefined,
    action: blank(f.action),
    entity_type: blank(f.entityType),
    entity_id: blank(f.entityId),
    ...auditRange(f, timeZone),
    ...extra,
  };
}

export const hasAuditRangeError = (f: Pick<AuditFilters, 'from' | 'to'>): boolean =>
  !!f.from && !!f.to && f.to < f.from;

/** Before/after diff rows: one per top-level key whose value differs. */
export interface DiffRow {
  key: string;
  before: unknown;
  after: unknown;
  kind: 'added' | 'removed' | 'changed';
}

export function diffEntry(before: unknown, after: unknown): DiffRow[] {
  const b = isRecord(before) ? before : {};
  const a = isRecord(after) ? after : {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].sort();
  const rows: DiffRow[] = [];
  for (const key of keys) {
    const inB = key in b;
    const inA = key in a;
    if (inB && inA && JSON.stringify(b[key]) === JSON.stringify(a[key])) continue;
    rows.push({
      key,
      before: b[key],
      after: a[key],
      kind: !inB ? 'added' : !inA ? 'removed' : 'changed',
    });
  }
  return rows;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export const formatJson = (v: unknown): string =>
  v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v, null, 2);
