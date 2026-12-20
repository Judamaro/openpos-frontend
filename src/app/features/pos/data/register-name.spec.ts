// SPDX-License-Identifier: AGPL-3.0-or-later
import { readRegisterName, writeRegisterName } from './register-name';

describe('register name', () => {
  beforeEach(() => localStorage.clear());

  it('is remembered for its own register only', () => {
    expect(readRegisterName('r1')).toBeNull();
    writeRegisterName('r1', 'Caja 1');
    expect(readRegisterName('r1')).toBe('Caja 1');
    expect(readRegisterName('r2')).toBeNull();
    expect(readRegisterName(null)).toBeNull();
  });

  it('survives a damaged value', () => {
    localStorage.setItem('openpos.register-name', '{');
    expect(readRegisterName('r1')).toBeNull();
  });
});
