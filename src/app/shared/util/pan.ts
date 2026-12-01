// SPDX-License-Identifier: AGPL-3.0-or-later

/** Luhn checksum of a digit string. */
export function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/** Maximal run of digits, each pair possibly separated by ONE space or dash (same rule as the backend detector). */
const DIGIT_RUN = /\d(?:[ -]?\d)*/g;

/**
 * True when the text contains something that looks like a card number (PAG-05): a maximal run of 13-19 digits,
 * optionally separated by single spaces or dashes, that passes the Luhn check. This mirrors the backend
 * `SensitiveDataDetector`, which rejects such strings with `SENSITIVE_DATA_REJECTED`; the POS refuses them first.
 */
export function looksLikePan(text: string | null | undefined): boolean {
  if (!text) return false;
  for (const m of text.matchAll(DIGIT_RUN)) {
    const digits = m[0].replace(/[ -]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) return true;
  }
  return false;
}
