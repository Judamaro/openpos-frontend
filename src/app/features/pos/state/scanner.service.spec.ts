// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { ScannerService } from './scanner.service';

describe('ScannerService', () => {
  let scanner: ScannerService;
  let scans: string[];
  let rejected: string[];
  let step: ReturnType<typeof vi.fn<(key: string) => void>>;
  let now: number;

  /** What the POS page does with + and -. */
  const onShortcut = (e: KeyboardEvent) => {
    if (e.key === '+' || e.key === '-') scanner.shortcut(() => step(e.key));
  };

  /** Presses a key on the focused element; types it there unless it was prevented. */
  function press(key: string, gap: number): KeyboardEvent {
    now += gap;
    vi.advanceTimersByTime(gap);
    const el = document.activeElement ?? document.body;
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    Object.defineProperty(e, 'timeStamp', { value: now });
    el.dispatchEvent(e);
    if (!e.defaultPrevented && key.length === 1 && el instanceof HTMLInputElement) el.value += key;
    return e;
  }
  const type = (text: string, gap: number) => [...text].forEach((k) => press(k, gap));
  function scan(code: string): KeyboardEvent {
    vi.advanceTimersByTime(500);
    now += 500;
    type(code, 5);
    return press('Enter', 5);
  }
  function field(inputmode: string | null, value: string): HTMLInputElement {
    const el = document.createElement('input');
    if (inputmode) el.setAttribute('inputmode', inputmode);
    el.value = value;
    document.body.appendChild(el);
    el.focus();
    return el;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    now = 1000;
    scans = [];
    rejected = [];
    step = vi.fn<(key: string) => void>();
    TestBed.configureTestingModule({ providers: [ScannerService] });
    scanner = TestBed.inject(ScannerService);
    scanner.scans$.subscribe((c) => scans.push(c));
    scanner.rejected$.subscribe((c) => rejected.push(c));
    scanner.start();
    document.addEventListener('keydown', onShortcut);
  });
  afterEach(() => {
    document.removeEventListener('keydown', onShortcut);
    scanner.stop();
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('the hyphen or plus of a scanned code is never a quantity shortcut', () => {
    for (const code of ['SKU-001', '-12345', 'AB+CD-9', '1234-']) scan(code);
    vi.advanceTimersByTime(1000);
    expect(scans).toEqual(['SKU-001', '-12345', 'AB+CD-9', '1234-']);
    expect(step).not.toHaveBeenCalled();
  });

  it('+ and - pressed on their own run, one by one, in a quick run or held down', () => {
    press('-', 500);
    vi.advanceTimersByTime(100);
    expect(step.mock.calls).toEqual([['-']]);
    press('+', 500);
    type('++', 30);
    vi.advanceTimersByTime(100);
    expect(step).toHaveBeenCalledTimes(4);
  });

  it('gives a text field back what it held before the scan', () => {
    const el = field(null, 'coca');
    scan('7702004003508');
    expect(el.value).toBe('coca');
    expect(scans).toEqual(['7702004003508']);
  });

  describe('with a dialog open', () => {
    beforeEach(() => void (scanner.mode = 'guard'));

    it('a scan over an amount neither submits nor changes it, and is reported', () => {
      const el = field('decimal', '13500');
      const enter = scan('7702004003508');
      expect(enter.defaultPrevented).toBe(true);
      expect(el.value).toBe('13500');
      expect(rejected).toEqual(['7702004003508']);
      expect(scans).toEqual([]);
    });

    it('a scan over a button does not press it', () => {
      const button = document.createElement('button');
      document.body.appendChild(button);
      button.focus();
      expect(scan('7702004003508').defaultPrevented).toBe(true);
      expect(rejected).toHaveLength(1);
    });

    const inDialog = (el: HTMLInputElement) => {
      const dialog = document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      document.body.appendChild(dialog);
      dialog.appendChild(el);
      el.focus();
      return el;
    };

    it('a scan while the dialog is still opening does not stay in the search box behind it', () => {
      const el = field(null, 'coca');
      scan('7702004003508');
      expect(el.value).toBe('coca');
      expect(rejected).toEqual(['7702004003508']);
    });

    it('a text field keeps what was scanned into it, without submitting', () => {
      const el = inDialog(field(null, ''));
      expect(scan('1020304050').defaultPrevented).toBe(true);
      expect(el.value).toBe('1020304050');
      expect(rejected).toEqual([]);
    });

    it('an amount typed by hand is confirmed with Enter', () => {
      field('decimal', '');
      type('20000', 120);
      expect(press('Enter', 120).defaultPrevented).toBe(false);
    });
  });

  it('leaves every key alone while it is off', () => {
    scanner.mode = 'off';
    expect(scan('7702004003508').defaultPrevented).toBe(false);
    expect(scans).toEqual([]);
  });
});
