// SPDX-License-Identifier: AGPL-3.0-or-later
import { canRestore, isRestoreConfirmed } from './restore-guard';

describe('backup restore confirmation guard', () => {
  it('accepts only the confirmation word (either language, any case, trimmed)', () => {
    expect(isRestoreConfirmed('RESTAURAR')).toBe(true);
    expect(isRestoreConfirmed(' restaurar ')).toBe(true);
    expect(isRestoreConfirmed('RESTORE')).toBe(true);
  });

  it('rejects anything else', () => {
    for (const t of ['', 'restaura', 'RESTAURAR!', 'si', 'RESTAURAR ahora']) {
      expect(isRestoreConfirmed(t)).toBe(false);
    }
  });

  it('also needs the administrator password', () => {
    expect(canRestore('RESTAURAR', '')).toBe(false);
    expect(canRestore('nope', 'secret')).toBe(false);
    expect(canRestore('RESTAURAR', 'secret')).toBe(true);
  });
});
