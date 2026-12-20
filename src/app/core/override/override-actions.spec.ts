// SPDX-License-Identifier: AGPL-3.0-or-later
import en from '../../../../public/i18n/en.json';
import es from '../../../../public/i18n/es.json';
import { OVERRIDE_ACTIONS, overrideActionKey } from './override-actions';

describe('overrideActionKey', () => {
  it('has words in both languages for every action, and for an unknown one', () => {
    for (const p of [...OVERRIDE_ACTIONS, 'plugins.manage', undefined]) {
      const key = overrideActionKey(p).replace('override.actions.', '');
      expect(es.override.actions, key).toHaveProperty(key);
      expect(en.override.actions, key).toHaveProperty(key);
    }
    expect(overrideActionKey('plugins.manage')).toBe('override.actions.other');
  });
});
