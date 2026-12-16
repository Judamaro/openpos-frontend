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
 * A warning about one entry. It keeps the entry's id, so the page that sent it can settle it once the outcome is known,
 * and acknowledging one occurrence leaves a later one with the same label in place.
 */
export interface EntryWarning {
  id: string;
  label: string;
}

/**
 * Entries of a count whose outcome the counter must check, kept per tab so a reload or a visit to another page does
 * not lose them: `unresolved` were sent without an answer (they may be applied), `notSent` never left the browser
 * (they are not applied and must be entered again).
 */
export interface CountEntries {
  pending: PendingEntry[];
  unresolved: EntryWarning[];
  notSent: EntryWarning[];
}

/**
 * One key per count, in the format earlier versions read (warnings as labels), written in a single step. The ids of the
 * warnings travel in an extra field those versions ignore and drop when they rewrite the key: then their labels are the
 * reference (what they acknowledged stays cleared, what they added is kept).
 */
const key = (countId: string) => `openpos.inventory.count.${countId}`;
const EMPTY: CountEntries = { pending: [], unresolved: [], notSent: [] };

type WarningKind = 'unresolved' | 'notSent';

/** Stored warnings; a bare label (stored by an earlier version) gets an id of its own, distinct per kind. */
const warnings = (v: unknown, kind: WarningKind): EntryWarning[] =>
  Array.isArray(v)
    ? v.flatMap((x: unknown, i): EntryWarning[] => {
        if (typeof x === 'string') return [{ id: `legacy-${kind}-${i}-${x}`, label: x }];
        const w = x as Partial<EntryWarning> | null;
        return w && typeof w.id === 'string' && typeof w.label === 'string'
          ? [{ id: w.id, label: w.label }]
          : [];
      })
    : [];

/** The labels of some warnings, as shown to the counter. */
export const warningLabels = (w: EntryWarning[]): string =>
  [...new Set(w.map((x) => x.label))].join(', ');

/**
 * One outcome per entry: an entry that may have been applied (unresolved, or sent and still waiting) is never reported
 * as not sent, since entering it again could count it twice; such a warning is kept as unresolved (check the table)
 * rather than dropped. Duplicated ids are kept once.
 */
export function normalizeCountEntries(e: CountEntries): CountEntries {
  const once = (w: EntryWarning[]) => w.filter((x, i) => w.findIndex((y) => y.id === x.id) === i);
  const sent = new Set(e.pending.filter((p) => p.sent).map((p) => p.id));
  const notSent = once(e.notSent);
  const unresolved = once([...e.unresolved, ...notSent.filter((x) => sent.has(x.id))]);
  const mayApply = new Set(unresolved.map((x) => x.id));
  return {
    pending: e.pending.filter((p, i) => e.pending.findIndex((q) => q.id === p.id) === i),
    unresolved,
    notSent: notSent.filter((x) => !mayApply.has(x.id)),
  };
}

interface StoredEntries {
  pending?: unknown;
  unresolved?: unknown;
  notSent?: unknown;
  /** The warnings with their ids, as this version wrote them. */
  ids?: { unresolved?: unknown; notSent?: unknown };
}

/** The warnings with their ids if they match the labels stored next to them; else the labels as warnings. */
function storedWarnings(labels: unknown, withIds: unknown, kind: WarningKind): EntryWarning[] {
  const plain = warnings(labels, kind);
  const ided = warnings(withIds, kind);
  const same = ided.length === plain.length && ided.every((w, i) => w.label === plain[i].label);
  return same ? ided : plain;
}

/** The stored entries of a count, or null when storage cannot be used. */
export function loadCountEntries(countId: string): CountEntries | null {
  let text: string | null;
  try {
    text = sessionStorage.getItem(key(countId));
  } catch {
    return null;
  }
  try {
    const raw = JSON.parse(text ?? 'null') as StoredEntries | null;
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
    return normalizeCountEntries({
      pending,
      unresolved: storedWarnings(raw.unresolved, raw.ids?.unresolved, 'unresolved'),
      notSent: storedWarnings(raw.notSent, raw.ids?.notSent, 'notSent'),
    });
  } catch {
    return EMPTY;
  }
}

/** Stores the entries; false when storage cannot be written (they then live only in the page). */
export function saveCountEntries(countId: string, e: CountEntries): boolean {
  try {
    if (!e.pending.length && !e.unresolved.length && !e.notSent.length) {
      sessionStorage.removeItem(key(countId));
    } else {
      const labels = (w: EntryWarning[]) => w.map((x) => x.label);
      const stored: StoredEntries = {
        pending: e.pending,
        unresolved: labels(e.unresolved),
        notSent: labels(e.notSent),
        ids: { unresolved: e.unresolved, notSent: e.notSent },
      };
      sessionStorage.setItem(key(countId), JSON.stringify(stored));
    }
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
  const warn = (sent: boolean) =>
    e.pending.filter((p) => p.sent === sent).map(({ id, label }) => ({ id, label }));
  return normalizeCountEntries({
    pending: [],
    unresolved: [...e.unresolved, ...warn(true)],
    notSent: [...e.notSent, ...warn(false)],
  });
}
