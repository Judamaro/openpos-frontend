// SPDX-License-Identifier: AGPL-3.0-or-later

/** Symbologies accepted by the backend (`BarcodeInput.symbology`). */
export const BARCODE_SYMBOLOGIES = ['EAN13', 'EAN8', 'UPCA', 'CODE128', 'INTERNAL'] as const;
export type BarcodeSymbology = (typeof BARCODE_SYMBOLOGIES)[number];

/** `null` = valid; `format` = wrong length/characters; `checksum` = the check digit does not match. */
export type BarcodeProblem = 'format' | 'checksum' | null;

const DIGITS = /^\d+$/;

/** GS1 check digit of `body` (the code without its last digit): weights 3,1,3,1... from the right. */
export function gtinCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const digit = body.charCodeAt(body.length - 1 - i) - 48;
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function validateGtin(code: string, length: number): BarcodeProblem {
  if (code.length !== length || !DIGITS.test(code)) return 'format';
  return gtinCheckDigit(code.slice(0, -1)) === code.charCodeAt(length - 1) - 48 ? null : 'checksum';
}

export const validateEan13 = (code: string): BarcodeProblem => validateGtin(code, 13);
export const validateEan8 = (code: string): BarcodeProblem => validateGtin(code, 8);
export const validateUpcA = (code: string): BarcodeProblem => validateGtin(code, 12);

/** Best guess of the symbology for a scanned/typed code (numeric codes by length; otherwise CODE128). */
export function detectSymbology(code: string): BarcodeSymbology {
  if (DIGITS.test(code)) {
    if (code.length === 13) return 'EAN13';
    if (code.length === 12) return 'UPCA';
    if (code.length === 8) return 'EAN8';
  }
  return /^[\x20-\x7E]+$/.test(code) ? 'CODE128' : 'INTERNAL';
}

/** Client-side validation by symbology; CODE128/INTERNAL only require a non-empty printable value. */
export function validateBarcode(code: string, symbology: BarcodeSymbology): BarcodeProblem {
  switch (symbology) {
    case 'EAN13':
      return validateEan13(code);
    case 'EAN8':
      return validateEan8(code);
    case 'UPCA':
      return validateUpcA(code);
    default:
      return code.length > 0 && code.length <= 64 ? null : 'format';
  }
}
