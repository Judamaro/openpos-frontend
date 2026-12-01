// SPDX-License-Identifier: AGPL-3.0-or-later
import { looksLikePan, luhnValid } from './pan';

describe('PAN detector (PAG-05)', () => {
  it('Luhn: known test card numbers pass, a tampered digit fails', () => {
    expect(luhnValid('4111111111111111')).toBe(true);
    expect(luhnValid('5500005555555559')).toBe(true);
    expect(luhnValid('378282246310005')).toBe(true);
    expect(luhnValid('4111111111111112')).toBe(false);
  });

  it('rejects card numbers typed plain, with spaces or with dashes', () => {
    expect(looksLikePan('4111111111111111')).toBe(true);
    expect(looksLikePan('4111 1111 1111 1111')).toBe(true);
    expect(looksLikePan('4111-1111-1111-1111')).toBe(true);
    expect(looksLikePan('card 378282246310005 ok')).toBe(true);
  });

  it('accepts ordinary payment references', () => {
    expect(looksLikePan('A1B2C3')).toBe(false);
    expect(looksLikePan('123456')).toBe(false);
    expect(looksLikePan('voucher 4821')).toBe(false);
    expect(looksLikePan('')).toBe(false);
    expect(looksLikePan(null)).toBe(false);
  });

  it('a 16-digit number that fails Luhn is not a PAN', () => {
    expect(looksLikePan('4111111111111112')).toBe(false);
  });

  it('only a maximal run of 13-19 digits counts (same as the backend)', () => {
    expect(looksLikePan('4111111111111111' + '1234')).toBe(false); // 20 digits
    expect(looksLikePan('4111111111111111 x 12')).toBe(true);
    expect(looksLikePan('411111111111')).toBe(false); // 12 digits
  });
});
