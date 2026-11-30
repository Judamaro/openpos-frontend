// SPDX-License-Identifier: AGPL-3.0-or-later
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco } from '@jsverse/transloco';
import { PinKeypadComponent } from './pin-keypad.component';

@Component({
  imports: [PinKeypadComponent],
  template: `<app-pin-keypad
    [(value)]="pin"
    [disabled]="disabled()"
    (submitted)="done.push($event)"
  />`,
})
class HostComponent {
  pin = signal('');
  disabled = signal(false);
  done: string[] = [];
}

describe('PinKeypadComponent', () => {
  let host: HostComponent;
  let el: HTMLElement;
  let fixture: ReturnType<typeof TestBed.createComponent<HostComponent>>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideTransloco({
          config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true },
        }),
      ],
    });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  const click = (label: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click();
  const key = (k: string) =>
    document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

  it('collects digits with the on-screen keys and caps at 6', async () => {
    for (const d of '1234567') click(d);
    await fixture.whenStable();
    expect(host.pin()).toBe('123456');
  });

  it('supports keyboard input, Backspace and Enter', async () => {
    key('4');
    key('8');
    key('2');
    key('7');
    key('Backspace');
    key('1');
    expect(host.pin()).toBe('4821');
    key('Enter');
    expect(host.done).toEqual(['4821']);
  });

  it('does not submit fewer than 4 digits', () => {
    key('1');
    key('2');
    key('Enter');
    expect(host.done).toEqual([]);
  });

  it('ignores input while disabled', async () => {
    host.disabled.set(true);
    await fixture.whenStable();
    key('1');
    expect(host.pin()).toBe('');
  });
});
