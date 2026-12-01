// SPDX-License-Identifier: AGPL-3.0-or-later
import { SecretOnce } from './secret-once';

describe('SecretOnce (API key secret shown exactly once)', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('holds the secret while the dialog is open', () => {
    const s = new SecretOnce();
    expect(s.value()).toBeNull();
    s.show('pos_sk_abc_secret');
    expect(s.value()).toBe('pos_sk_abc_secret');
  });

  it('wipes it on dismiss: it cannot be retrieved afterwards', () => {
    const s = new SecretOnce();
    s.show('pos_sk_abc_secret');
    s.dismiss();
    expect(s.value()).toBeNull();
  });

  it('never writes the secret to browser storage', () => {
    new SecretOnce().show('pos_sk_abc_secret');
    const dump = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(dump).not.toContain('pos_sk_abc_secret');
  });
});
