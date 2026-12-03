// SPDX-License-Identifier: AGPL-3.0-or-later
import { importRowName } from './import-rows.component';

describe('importRowName', () => {
  it('reads the name value of the file', () => {
    expect(importRowName({ values: { name: 'Coca-Cola 400 ml', price: '3500' } })).toBe(
      'Coca-Cola 400 ml',
    );
  });

  it('is empty when the value is missing or not text', () => {
    expect(importRowName({ values: {} })).toBe('');
    expect(importRowName({ values: { name: 12 } })).toBe('');
  });
});
