// SPDX-License-Identifier: AGPL-3.0-or-later
const STORAGE_KEY = 'openpos.register-name';

/**
 * The name of the register, as its last receipt printed it: the API only gives it to a cashier there. Kept with the id
 * of the register, so a device paired with another one does not show the old name.
 */
export function readRegisterName(registerId: string | null): string | null {
  if (!registerId) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as {
      id?: string;
      name?: string;
    } | null;
    return saved?.id === registerId ? (saved.name ?? null) : null;
  } catch {
    return null;
  }
}

export function writeRegisterName(id: string, name: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ id, name }));
  } catch {
    /* storage unavailable: only the cashier is shown */
  }
}
