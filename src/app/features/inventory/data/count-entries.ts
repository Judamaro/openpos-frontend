// SPDX-License-Identifier: AGPL-3.0-or-later

/** One scan or correction typed in a count, while its outcome is not known. */
export interface PendingEntry {
  id: string;
  /** What the counter entered: the code scanned or typed, or the SKU picked. */
  label: string;
  /** It left the browser: the server may have applied it. */
  sent: boolean;
}

/**
 * Entries of a count whose outcome the counter must check, kept per tab so a reload or a visit to another page does
 * not lose them: `unresolved` were sent without an answer (they may be applied), `notSent` never left the browser
 * (they are not applied and must be entered again).
 */
export interface CountEntries {
  pending: PendingEntry[];
  unresolved: string[];
  notSent: string[];
}

const key = (countId: string) => `openpos.inventory.count.${countId}`;
const EMPTY: CountEntries = { pending: [], unresolved: [], notSent: [] };

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** The stored entries of a count, or null when storage cannot be used. */
export function loadCountEntries(countId: string): CountEntries | null {
  let text: string | null;
  try {
    text = sessionStorage.getItem(key(countId));
  } catch {
    return null;
  }
  try {
    const raw = JSON.parse(text ?? 'null') as Partial<CountEntries> | null;
    if (!raw || typeof raw !== 'object') return EMPTY;
    const pending = Array.isArray(raw.pending)
      ? raw.pending.filter(
          (p): p is PendingEntry =>
            !!p &&
            typeof p.id === 'string' &&
            typeof p.label === 'string' &&
            typeof p.sent === 'boolean',
        )
      : [];
    return { pending, unresolved: strings(raw.unresolved), notSent: strings(raw.notSent) };
  } catch {
    return EMPTY;
  }
}

/** Stores the entries; false when storage cannot be written (they then live only in the page). */
export function saveCountEntries(countId: string, e: CountEntries): boolean {
  try {
    if (!e.pending.length && !e.unresolved.length && !e.notSent.length)
      sessionStorage.removeItem(key(countId));
    else sessionStorage.setItem(key(countId), JSON.stringify(e));
    return true;
  } catch {
    return false;
  }
}

/**
 * The entries left by a page that is gone (reloaded, closed, left): the ones it sent are unresolved, the ones still
 * waiting in its queue were never sent.
 */
export function recoverCountEntries(e: CountEntries): CountEntries {
  const add = (list: string[], labels: string[]) => [...new Set([...list, ...labels])];
  return {
    pending: [],
    unresolved: add(
      e.unresolved,
      e.pending.filter((p) => p.sent).map((p) => p.label),
    ),
    notSent: add(
      e.notSent,
      e.pending.filter((p) => !p.sent).map((p) => p.label),
    ),
  };
}
