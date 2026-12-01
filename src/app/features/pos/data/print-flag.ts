// SPDX-License-Identifier: AGPL-3.0-or-later

const PRINT_KEY = 'openpos.pos.print';

/** "Imprimir ticket" preference of the cashier (default on), kept per browser. */
export function readPrintFlag(): boolean {
  try {
    return localStorage.getItem(PRINT_KEY) !== '0';
  } catch {
    return true;
  }
}

export function writePrintFlag(on: boolean): void {
  try {
    localStorage.setItem(PRINT_KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
}
