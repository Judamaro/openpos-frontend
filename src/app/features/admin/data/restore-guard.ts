// SPDX-License-Identifier: AGPL-3.0-or-later

/** The only phrase the backend accepts (`confirmation` is compared ordinally). */
export const RESTORE_PHRASE = 'RESTAURAR' as const;
/** English alias accepted in the UI; the wire value is always {@link RESTORE_PHRASE}. */
export const RESTORE_PHRASE_EN = 'RESTORE';

/** True when the typed text is the confirmation word (either language, case-insensitive, trimmed). */
export function isRestoreConfirmed(typed: string): boolean {
  const t = typed.trim().toUpperCase();
  return t === RESTORE_PHRASE || t === RESTORE_PHRASE_EN;
}

/** The restore button is enabled only with the confirmation word AND the administrator password. */
export function canRestore(typed: string, password: string): boolean {
  return isRestoreConfirmed(typed) && password.length > 0;
}
