// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { FocusReturnService } from './focus-return.service';

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('FocusReturnService', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  it('returns focus to the opener when the modal mask is removed', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    TestBed.inject(FocusReturnService);
    opener.focus();

    const mask = document.createElement('div');
    mask.className = 'p-dialog-mask';
    const inner = document.createElement('button');
    mask.appendChild(inner);
    document.body.appendChild(mask);
    inner.focus();
    await flush();
    expect(document.activeElement).toBe(inner);

    mask.remove();
    await flush();
    expect(document.activeElement).toBe(opener);
  });

  it('notices a mask rendered inside its component, and uses the fallback when the opener is disabled', async () => {
    const opener = document.createElement('button');
    const host = document.createElement('p-dialog');
    document.body.append(opener, host);
    const service = TestBed.inject(FocusReturnService);
    service.fallback = vi.fn();
    const openAndClose = async () => {
      opener.focus();
      const mask = document.createElement('div');
      mask.className = 'p-dialog-mask';
      const inner = document.createElement('button');
      mask.appendChild(inner);
      host.appendChild(mask);
      inner.focus();
      opener.disabled = disabled;
      mask.remove();
      await flush();
    };

    let disabled = false;
    await openAndClose();
    expect(document.activeElement).toBe(opener);
    expect(service.fallback).not.toHaveBeenCalled();

    disabled = true;
    await openAndClose();
    expect(service.fallback).toHaveBeenCalledOnce();
  });

  it('goes back to the overlay below when one opened over another closes', async () => {
    TestBed.inject(FocusReturnService);
    const open = () => {
      const mask = document.createElement('div');
      mask.className = 'p-dialog-mask';
      const inner = document.createElement('button');
      mask.appendChild(inner);
      document.body.appendChild(mask);
      inner.focus();
      return { mask, inner };
    };
    const first = open();
    const second = open();
    second.mask.remove();
    await flush();
    expect(document.activeElement).toBe(first.inner);
  });

  it('does not steal focus when the user already moved it elsewhere', async () => {
    const opener = document.createElement('button');
    const other = document.createElement('button');
    document.body.append(opener, other);
    TestBed.inject(FocusReturnService);
    opener.focus();
    const mask = document.createElement('div');
    mask.className = 'p-dialog-mask';
    document.body.appendChild(mask);
    other.focus();
    mask.remove();
    await flush();
    expect(document.activeElement).toBe(other);
  });
});
