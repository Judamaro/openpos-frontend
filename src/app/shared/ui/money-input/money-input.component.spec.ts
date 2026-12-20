// SPDX-License-Identifier: AGPL-3.0-or-later
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { MoneyInputComponent } from './money-input.component';

@Component({
  imports: [FormsModule, MoneyInputComponent],
  template: `<app-money-input [ngModel]="value()" (ngModelChange)="value.set($event)" />`,
})
class Host {
  readonly value = signal<string | null>('13500.0000');
}

describe('MoneyInputComponent', () => {
  async function create() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = (fixture.nativeElement as HTMLElement).querySelector('input')!;
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    return { fixture, host: fixture.componentInstance, el };
  }

  it('shows the thousands while it is not being edited, without changing the value', async () => {
    const { host, el } = await create();
    expect(el.value).toBe('13.500');
    expect(host.value()).toBe('13500.0000');
  });

  it('gets the focus all selected, so typing replaces what it held', async () => {
    const { fixture, el } = await create();
    el.focus();
    await fixture.whenStable();
    expect(el.value).toBe('13.500');
    expect([el.selectionStart, el.selectionEnd]).toEqual([0, 6]);
  });

  it('selects a value that arrives once it has the focus', async () => {
    const { fixture, host, el } = await create();
    el.focus();
    host.value.set('7900.0000');
    await fixture.whenStable();
    expect(el.value).toBe('7.900');
    expect([el.selectionStart, el.selectionEnd]).toEqual([0, 5]);
  });

  it('takes what is typed and groups it again on blur', async () => {
    const { fixture, host, el } = await create();
    el.focus();
    el.value = '2000000';
    el.dispatchEvent(new Event('input'));
    expect(host.value()).toBe('2000000.0000');
    el.blur();
    await fixture.whenStable();
    expect(el.value).toBe('2.000.000');
    expect(host.value()).toBe('2000000.0000');
  });

  /** One key at the caret, as the browser does it. */
  function type(el: HTMLInputElement, text: string) {
    for (const data of text) {
      const at = el.selectionStart ?? el.value.length;
      el.value = el.value.slice(0, at) + data + el.value.slice(el.selectionEnd ?? at);
      el.setSelectionRange(at + 1, at + 1);
      el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data }));
    }
  }

  function backspace(el: HTMLInputElement) {
    const at = el.selectionStart!;
    el.value = el.value.slice(0, at - 1) + el.value.slice(at);
    el.setSelectionRange(at - 1, at - 1);
    el.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward' }));
  }

  it('groups the thousands while typing and keeps the caret in its place', async () => {
    const { host, el } = await create();
    el.focus();
    type(el, '500000');
    expect(el.value).toBe('500.000');
    expect(host.value()).toBe('500000.0000');

    el.setSelectionRange(1, 1); // 5|00.000
    type(el, '1');
    expect([el.value, el.selectionStart]).toEqual(['5.100.000', 3]);
    backspace(el);
    expect([el.value, el.selectionStart]).toEqual(['500.000', 1]);
    expect(host.value()).toBe('500000.0000');
  });

  it('in a currency without cents the point is for the thousands and the comma for decimals', async () => {
    const { host, el } = await create();
    el.focus();
    type(el, '20.000');
    expect([el.value, host.value()]).toEqual(['20.000', '20000.0000']);
    el.select();
    type(el, '12,5');
    expect([el.value, host.value()]).toEqual(['12,5', '12.5000']);
  });

  it('takes a pasted amount with or without thousands', async () => {
    const { host, el } = await create();
    el.focus();
    const paste = (text: string) => {
      el.value = text;
      el.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste', data: text }));
    };
    paste('1.250.000');
    expect(host.value()).toBe('1250000.0000');
    paste('12500.50');
    expect(host.value()).toBe('12500.5000');
  });

  it('leaves text that is not a number as typed', async () => {
    const { fixture, host, el } = await create();
    el.focus();
    el.value = '2000x';
    el.dispatchEvent(new Event('input'));
    el.blur();
    await fixture.whenStable();
    expect(el.value).toBe('2000x');
    expect(host.value()).toBeNull();
  });
});
