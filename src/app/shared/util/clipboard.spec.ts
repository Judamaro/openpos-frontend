// SPDX-License-Identifier: AGPL-3.0-or-later
import { copyText } from './clipboard';

describe('copyText', () => {
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const originalSecure = Object.getOwnPropertyDescriptor(globalThis, 'isSecureContext');
  let execCommand: ReturnType<typeof vi.fn>;

  function setContext(secure: boolean, writeText?: (t: string) => Promise<void>): void {
    Object.defineProperty(globalThis, 'isSecureContext', { value: secure, configurable: true });
    Object.defineProperty(navigator, 'clipboard', {
      value: writeText ? { writeText } : undefined,
      configurable: true,
    });
  }

  beforeEach(() => {
    execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
  });

  afterEach(() => {
    if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
    else Reflect.deleteProperty(navigator, 'clipboard');
    if (originalSecure) Object.defineProperty(globalThis, 'isSecureContext', originalSecure);
    Reflect.deleteProperty(document, 'execCommand');
  });

  it('uses the Clipboard API in a secure context', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    setContext(true, writeText);
    expect(await copyText('ABCD1234')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('ABCD1234');
    expect(execCommand).not.toHaveBeenCalled();
  });

  it('falls back to a hidden textarea over plain HTTP', async () => {
    setContext(false);
    let selected = '';
    execCommand.mockImplementation(() => {
      selected = (document.activeElement as HTMLTextAreaElement).value;
      return true;
    });
    const button = document.createElement('button');
    document.body.appendChild(button);
    button.focus();

    expect(await copyText('ABCD1234')).toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(selected).toBe('ABCD1234');
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
    button.remove();
  });

  it('falls back when the Clipboard API refuses, and reports a refused fallback', async () => {
    setContext(true, () => Promise.reject(new Error('denied')));
    expect(await copyText('x')).toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');

    execCommand.mockReturnValue(false);
    expect(await copyText('x')).toBe(false);
  });
});
