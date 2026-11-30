// SPDX-License-Identifier: AGPL-3.0-or-later
import { MovementType } from './models';

export interface MovementReason {
  code: string;
  direction: 'IN' | 'OUT' | 'BOTH';
  requiresNote: boolean;
}

/**
 * Catalog of cash-movement reasons. The backend seeds it (CAJ-04 RN-1) but exposes no listing endpoint, so it is
 * mirrored here; names live in i18n under `cash.reasons.<CODE>`. An unknown/inactive code is rejected by the API
 * (`unknown_reason`), the note rule is also enforced there (`REASON_REQUIRED`).
 */
export const MOVEMENT_REASONS: readonly MovementReason[] = [
  { code: 'VAULT_DROP', direction: 'OUT', requiresNote: false },
  { code: 'SUPPLIER_PAYMENT', direction: 'OUT', requiresNote: false },
  { code: 'PETTY_EXPENSE', direction: 'OUT', requiresNote: false },
  { code: 'FLOAT_IN', direction: 'IN', requiresNote: false },
  { code: 'OTHER', direction: 'BOTH', requiresNote: true },
];

export const reasonsFor = (type: MovementType): MovementReason[] =>
  MOVEMENT_REASONS.filter((r) => r.direction === 'BOTH' || r.direction === type);
