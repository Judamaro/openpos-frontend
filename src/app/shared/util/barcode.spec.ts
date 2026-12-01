// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  detectSymbology,
  gtinCheckDigit,
  validateBarcode,
  validateEan13,
  validateEan8,
  validateUpcA,
} from './barcode';

describe('barcode', () => {
  it('computes GS1 check digits', () => {
    expect(gtinCheckDigit('770200400350')).toBe(8);
    expect(gtinCheckDigit('400638133393')).toBe(1);
    expect(gtinCheckDigit('9638507')).toBe(4);
    expect(gtinCheckDigit('03600029145')).toBe(2);
  });

  it('validates EAN-13 with known vectors', () => {
    expect(validateEan13('7702004003508')).toBeNull();
    expect(validateEan13('4006381333931')).toBeNull();
    expect(validateEan13('7702004003509')).toBe('checksum');
    expect(validateEan13('770200400350')).toBe('format');
    expect(validateEan13('77020040035AB')).toBe('format');
  });

  it('validates EAN-8 and UPC-A', () => {
    expect(validateEan8('96385074')).toBeNull();
    expect(validateEan8('96385075')).toBe('checksum');
    expect(validateEan8('7702004003508')).toBe('format');
    expect(validateUpcA('036000291452')).toBeNull();
    expect(validateUpcA('036000291453')).toBe('checksum');
    expect(validateUpcA('0360002914')).toBe('format');
  });

  it('detects the symbology from the code', () => {
    expect(detectSymbology('7702004003508')).toBe('EAN13');
    expect(detectSymbology('96385074')).toBe('EAN8');
    expect(detectSymbology('036000291452')).toBe('UPCA');
    expect(detectSymbology('ABC-123')).toBe('CODE128');
    expect(detectSymbology('12345')).toBe('CODE128');
    expect(detectSymbology('añb')).toBe('INTERNAL');
  });

  it('validates by symbology', () => {
    expect(validateBarcode('7702004003508', 'EAN13')).toBeNull();
    expect(validateBarcode('7702004003509', 'EAN13')).toBe('checksum');
    expect(validateBarcode('2512345', 'INTERNAL')).toBeNull();
    expect(validateBarcode('', 'CODE128')).toBe('format');
  });
});
