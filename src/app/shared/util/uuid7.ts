// SPDX-License-Identifier: AGPL-3.0-or-later
import { v7 } from 'uuid';

/** Client-generated ids and idempotency keys must be UUID v7. */
export const uuid7 = (): string => v7();
