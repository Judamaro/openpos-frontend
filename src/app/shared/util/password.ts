// SPDX-License-Identifier: AGPL-3.0-or-later
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const SYMBOLS = '!@#$%*-_';

/** Random password (default 16 chars, no ambiguous glyphs) from `crypto.getRandomValues`. */
export function generatePassword(length = 16): string {
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  const chars = [...bytes].map((b, i) =>
    i % 5 === 4 ? SYMBOLS[b % SYMBOLS.length] : ALPHABET[b % ALPHABET.length],
  );
  return chars.join('');
}
