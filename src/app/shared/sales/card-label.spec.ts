// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardLabel } from './card-label';

describe('cardLabel', () => {
  it('joins brand and masked digits', () => {
    expect(cardLabel({ card_brand: 'VISA', last4: '4242' })).toBe('Visa ••••4242');
  });

  it('shows what was captured', () => {
    expect(cardLabel({ last4: '0005' })).toBe('••••0005');
    expect(cardLabel({ card_brand: 'AMEX' })).toBe('American Express');
    expect(cardLabel({ card_brand: 'OTHER', last4: '1111' })).toBe('••••1111');
  });

  it('is null when nothing was captured', () => {
    expect(cardLabel({})).toBeNull();
    expect(cardLabel({ card_brand: null, last4: null })).toBeNull();
    expect(cardLabel({ card_brand: 'OTHER' })).toBeNull();
  });
});
