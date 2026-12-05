// SPDX-License-Identifier: AGPL-3.0-or-later
import { AbstractControl } from '@angular/forms';
import {
  BRANCH_CODE,
  REGISTER_CODE,
  TICKET_PREFIX,
  branchFormValue,
  registerFormValue,
  toCreateBranch,
  toCreateRegister,
  toUpdateBranch,
  toUpdateRegister,
  upperPattern,
} from './branch-form';
import { Branch, Register } from './models';

const branch: Branch = {
  id: 'b1',
  code: 'CENTRO',
  name: 'Centro',
  address: 'Cra 7 # 12-34',
  phone: null,
  timezone: 'America/Bogota',
  fiscal_establishment_code: null,
  status: 'ACTIVE',
  is_main: true,
  version: 2,
};

const register: Register = {
  id: 'r1',
  branch_id: 'b1',
  code: 'CAJA-1',
  name: 'Caja 1',
  ticket_prefix: 'C1',
  next_ticket_number: 120,
  status: 'ACTIVE',
  default_printer_id: null,
  version: 5,
};

describe('branch form', () => {
  it('creates a branch with an upper-cased code and null blanks', () => {
    expect(
      toCreateBranch({
        code: ' norte ',
        name: ' Norte ',
        address: '',
        phone: ' 601 ',
        timezone: null,
        fiscal_establishment_code: '',
      }),
    ).toEqual({
      code: 'NORTE',
      name: 'Norte',
      address: null,
      phone: '601',
      timezone: null,
      fiscal_establishment_code: null,
    });
  });

  it('updates only what changed and clears texts with an empty string', () => {
    const v = branchFormValue(branch);
    expect(toUpdateBranch(v, branch)).toBeNull();
    expect(toUpdateBranch({ ...v, address: ' ', phone: '300', timezone: null }, branch)).toEqual({
      address: '',
      phone: '300',
      timezone: '',
    });
  });

  it('creates and updates a register', () => {
    expect(
      toCreateRegister(
        { code: 'caja-2', name: 'Caja 2', ticket_prefix: 'c2', next_ticket_number: null },
        'b1',
      ),
    ).toEqual({
      branch_id: 'b1',
      code: 'CAJA-2',
      name: 'Caja 2',
      ticket_prefix: 'C2',
      next_ticket_number: null,
    });
    const v = registerFormValue(register);
    expect(toUpdateRegister(v, register)).toBeNull();
    expect(
      toUpdateRegister({ ...v, ticket_prefix: 'c9', next_ticket_number: 200 }, register),
    ).toEqual({ ticket_prefix: 'C9', next_ticket_number: 200 });
  });

  it('checks the backend formats', () => {
    expect(BRANCH_CODE.test('N')).toBe(false);
    expect(BRANCH_CODE.test('NORTE-2')).toBe(true);
    expect(REGISTER_CODE.test('1')).toBe(true);
    expect(TICKET_PREFIX.test('')).toBe(true);
    expect(TICKET_PREFIX.test('A B')).toBe(false);
  });

  it('refuses a code of spaces and accepts an empty ticket prefix', () => {
    const control = (value: string) => ({ value }) as AbstractControl;
    expect(upperPattern(BRANCH_CODE)(control('   '))).toEqual({ pattern: true });
    expect(upperPattern(REGISTER_CODE)(control(' caja-1 '))).toBeNull();
    expect(upperPattern(TICKET_PREFIX)(control(''))).toBeNull();
  });
});
