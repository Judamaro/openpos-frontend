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
 * Entries are stored with their ids (`v2`). A copy with labels only is kept in the key used by earlier versions, so a
 * rolled-back frontend still sees every warning; its own changes there are read back when moving forward again.
 */
const key = (countId: string) => `openpos.inventory.count.v2.${countId}`;
const legacyKey = (countId: string) => `openpos.inventory.count.${countId}`;
const EMPTY: CountEntries = { pending: [], unresolved: [], notSent: [] };

/** Stored warnings; a bare label (stored by an earlier version) gets an id of its own. */
const warnings = (v: unknown): EntryWarning[] =>
  Array.isArray(v)
    ? v.flatMap((x: unknown, i): EntryWarning[] => {
        if (typeof x === 'string') return [{ id: `legacy-${i}-${x}`, label: x }];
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
 * One outcome per entry: an entry that may have been applied (unresolved, or sent and still waiting) is never also
 * reported as not sent, since entering it again could count it twice. Duplicated ids are kept once.
 */
export function normalizeCountEntries(e: CountEntries): CountEntries {
  const once = (w: EntryWarning[]) => w.filter((x, i) => w.findIndex((y) => y.id === x.id) === i);
  const unresolved = once(e.unresolved);
  const mayApply = new Set([
    ...unresolved.map((x) => x.id),
    ...e.pending.filter((p) => p.sent).map((p) => p.id),
  ]);
  return {
    pending: e.pending.filter((p, i) => e.pending.findIndex((q) => q.id === p.id) === i),
    unresolved,
    notSent: once(e.notSent).filter((x) => !mayApply.has(x.id)),
  };
}

function parse(text: string | null): CountEntries | null {
  try {
    const raw = JSON.parse(text ?? 'null') as Partial<CountEntries> | null;
    if (!raw || typeof raw !== 'object') return null;
    const pending = Array.isArray(raw.pending)
      ? raw.pending.filter(
          (p): p is PendingEntry =>
            !!p &&
            typeof p.id === 'string' &&
            typeof p.label === 'string' &&
            typeof p.sent === 'boolean',
        )
      : [];
    return { pending, unresolved: warnings(raw.unresolved), notSent: warnings(raw.notSent) };
  } catch {
    return EMPTY;
  }
}

/** The stored entries of a count, or null when storage cannot be used. */
export function loadCountEntries(countId: string): CountEntries | null {
  let current: CountEntries | null;
  let legacy: CountEntries | null;
  try {
    current = parse(sessionStorage.getItem(key(countId)));
    legacy = parse(sessionStorage.getItem(legacyKey(countId)));
  } catch {
    return null;
  }
  if (!current) return normalizeCountEntries(legacy ?? EMPTY);
  if (!legacy) return normalizeCountEntries(current);
  // What an earlier version wrote meanwhile (its copy has labels only): its entries and labels not known here are added.
  const add = (mine: EntryWarning[], theirs: EntryWarning[]) => [
    ...mine,
    ...theirs.filter((t) => !mine.some((m) => m.label === t.label)),
  ];
  return normalizeCountEntries({
    pending: [
      ...current.pending,
      ...legacy.pending.filter((p) => !current.pending.some((c) => c.id === p.id)),
    ],
    unresolved: add(current.unresolved, legacy.unresolved),
    notSent: add(current.notSent, legacy.notSent),
  });
}

/** Stores the entries; false when storage cannot be written (they then live only in the page). */
export function saveCountEntries(countId: string, e: CountEntries): boolean {
  try {
    if (!e.pending.length && !e.unresolved.length && !e.notSent.length) {
      sessionStorage.removeItem(key(countId));
      sessionStorage.removeItem(legacyKey(countId));
    } else {
      sessionStorage.setItem(key(countId), JSON.stringify(e));
      const labels = (w: EntryWarning[]) => w.map((x) => x.label);
      sessionStorage.setItem(
        legacyKey(countId),
        JSON.stringify({
          pending: e.pending,
          unresolved: labels(e.unresolved),
          notSent: labels(e.notSent),
        }),
      );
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
