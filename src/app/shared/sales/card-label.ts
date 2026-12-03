// SPDX-License-Identifier: AGPL-3.0-or-later
import { CardBrand } from './sale.models';

/** Brand names are proper nouns and are not translated; OTHER is translated by the caller when shown on its own. */
export const BRAND_LABELS: Record<CardBrand, string> = {
  VISA: 'Visa',
  MASTERCARD: 'Mastercard',
  AMEX: 'American Express',
  DINERS: 'Diners Club',
  DISCOVER: 'Discover',
  JCB: 'JCB',
  OTHER: 'Other',
};

/**
 * Masked card text of a payment (PAG-05): `Visa ••••4242`, `••••4242` or `Visa`; null when nothing was captured.
 * OTHER is left out because it says nothing on a receipt.
 */
export function cardLabel(p: {
  card_brand?: CardBrand | null;
  last4?: string | null;
}): string | null {
  const brand = p.card_brand && p.card_brand !== 'OTHER' ? BRAND_LABELS[p.card_brand] : '';
  const digits = p.last4 ? `••••${p.last4}` : '';
  const text = [brand, digits].filter(Boolean).join(' ');
  return text || null;
}
