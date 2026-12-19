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

  it('gets the focus as plain digits, all selected, so typing replaces them', async () => {
    const { fixture, el } = await create();
    el.focus();
    await fixture.whenStable();
    expect(el.value).toBe('13500');
    expect([el.selectionStart, el.selectionEnd]).toEqual([0, 5]);
  });

  it('selects a value that arrives once it has the focus', async () => {
    const { fixture, host, el } = await create();
    el.focus();
    host.value.set('7900.0000');
    await fixture.whenStable();
    expect(el.value).toBe('7900');
    expect([el.selectionStart, el.selectionEnd]).toEqual([0, 4]);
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
