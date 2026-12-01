// SPDX-License-Identifier: AGPL-3.0-or-later
import { DEFAULT_SCANNER_CONFIG, ScannerDetector } from './scanner-detector';

/** Types `text` with `gap` ms between keys starting at `t0`; returns the result of the last key and the next timestamp. */
function type(
  d: ScannerDetector,
  text: string,
  gap: number,
  t0 = 1000,
): { last: string | null; t: number } {
  let t = t0;
  let last: string | null = null;
  for (const ch of text) {
    last = d.feed(ch, t);
    t += gap;
  }
  return { last, t };
}

describe('ScannerDetector', () => {
  it('a fast burst followed by Enter is a scan', () => {
    const d = new ScannerDetector();
    const { t } = type(d, '7702004003508', 10);
    expect(d.looksLikeScan).toBe(true);
    expect(d.feed('Enter', t)).toBe('7702004003508');
  });

  it('human typing (gaps above the limit) never becomes a scan, even with Enter', () => {
    const d = new ScannerDetector();
    const { t } = type(d, '7702004003508', 120);
    expect(d.feed('Enter', t)).toBeNull();
  });

  it('the boundary is the configured gap: exactly 50 ms still counts, 51 ms does not', () => {
    const ok = new ScannerDetector();
    const a = type(ok, '12345', DEFAULT_SCANNER_CONFIG.maxGapMs);
    expect(ok.feed('Enter', a.t)).toBe('12345');

    const slow = new ScannerDetector();
    const b = type(slow, '12345', DEFAULT_SCANNER_CONFIG.maxGapMs + 1);
    expect(slow.feed('Enter', b.t)).toBeNull();
  });

  it('Enter alone, or after fewer keys than the minimum length, is not a scan', () => {
    const d = new ScannerDetector();
    expect(d.feed('Enter', 10)).toBeNull();
    const { t } = type(d, '123', 5);
    expect(d.feed('Enter', t)).toBeNull();
  });

  it('a burst keeps only the keys typed inside it: leading slow typing is discarded', () => {
    const d = new ScannerDetector();
    // "ab" typed slowly, then a scanner burst "99887766"
    const slow = type(d, 'ab', 300, 1000);
    const burst = type(d, '99887766', 8, slow.t + 300);
    expect(d.feed('Enter', burst.t)).toBe('99887766');
  });

  it('modifier and function keys do not break or extend the burst', () => {
    const d = new ScannerDetector();
    d.feed('1', 0);
    expect(d.feed('Shift', 5)).toBeNull();
    d.feed('2', 10);
    d.feed('3', 20);
    d.feed('4', 30);
    expect(d.feed('Enter', 40)).toBe('1234');
  });

  it('the buffer is cleared after a scan, so the next one starts clean', () => {
    const d = new ScannerDetector();
    let r = type(d, 'AAAA', 5);
    expect(d.feed('Enter', r.t)).toBe('AAAA');
    r = type(d, 'BBBBB', 5, 5000);
    expect(d.feed('Enter', r.t)).toBe('BBBBB');
  });

  it('honours a custom minimum length and terminator', () => {
    const d = new ScannerDetector({ maxGapMs: 30, minLength: 2, terminator: 'Tab' });
    d.feed('4', 0);
    d.feed('2', 10);
    expect(d.feed('Enter', 20)).toBeNull();
    d.feed('4', 100);
    d.feed('2', 110);
    expect(d.feed('Tab', 120)).toBe('42');
  });
});
