// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/** Large numeric keypad (4 to 6 digits). Also accepts the physical keyboard (digits, Backspace, Enter). */
@Component({
  selector: 'app-pin-keypad',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'onKey($event)' },
  template: `
    <div
      class="dots"
      role="status"
      [attr.aria-label]="'auth.pin.entered' | transloco: { n: value().length }"
    >
      @for (i of slots(); track i) {
        <span class="dot" [class.dot--on]="i < value().length"></span>
      }
    </div>
    <div class="pad" role="group" [attr.aria-label]="'auth.pin.keypad' | transloco">
      @for (d of digits; track d) {
        <button type="button" class="key" [disabled]="disabled()" (click)="press(d)">
          {{ d }}
        </button>
      }
      <button
        type="button"
        class="key key--aux"
        [disabled]="disabled() || !value()"
        [attr.aria-label]="'auth.pin.delete' | transloco"
        (click)="backspace()"
      >
        <i class="pi pi-delete-left" aria-hidden="true"></i>
      </button>
      <button type="button" class="key" [disabled]="disabled()" (click)="press('0')">0</button>
      <button
        type="button"
        class="key key--ok"
        data-testid="pin-ok"
        [disabled]="disabled() || !canSubmit()"
        [attr.aria-label]="'auth.pin.enter' | transloco"
        (click)="submit()"
      >
        <i class="pi pi-check" aria-hidden="true"></i>
      </button>
    </div>
  `,
  styles: `
    :host {
      display: block;
      max-width: 20rem;
      margin: 0 auto;
    }
    .dots {
      display: flex;
      justify-content: center;
      gap: 0.75rem;
      margin: 0.5rem 0 1.25rem;
      min-height: 1rem;
    }
    .dot {
      width: 0.9rem;
      height: 0.9rem;
      border-radius: 50%;
      border: 2px solid var(--p-primary-color);
    }
    .dot--on {
      background: var(--p-primary-color);
    }
    .pad {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 0.75rem;
    }
    .key {
      min-height: 4rem;
      font-size: 1.6rem;
      font-weight: 600;
      border-radius: var(--p-content-border-radius);
      border: 1px solid var(--p-content-border-color);
      background: var(--p-surface-0);
      color: var(--p-text-color);
      cursor: pointer;
      touch-action: manipulation;
    }
    :host-context(.app-dark) .key {
      background: var(--p-surface-800);
    }
    .key:hover:not(:disabled) {
      background: var(--p-surface-100);
    }
    :host-context(.app-dark) .key:hover:not(:disabled) {
      background: var(--p-surface-700);
    }
    .key:active:not(:disabled) {
      transform: scale(0.97);
    }
    .key:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: 2px;
    }
    .key:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .key .pi {
      font-size: 1.4rem;
    }
    /* Repeated under :host-context(.app-dark): otherwise the dark .key rules, more specific, paint the OK key with
       the surface colour and its primary-contrast (dark) icon disappears. */
    .key--ok,
    :host-context(.app-dark) .key--ok {
      background: var(--p-primary-color);
      color: var(--p-primary-contrast-color);
      border-color: var(--p-primary-color);
    }
    .key--ok:hover:not(:disabled),
    :host-context(.app-dark) .key--ok:hover:not(:disabled) {
      background: var(--p-primary-hover-color);
    }
  `,
})
export class PinKeypadComponent {
  readonly value = model('');
  readonly minLength = input(4);
  readonly maxLength = input(6);
  readonly disabled = input(false);
  /** Emitted with the PIN when the user confirms (OK button or Enter). */
  readonly submitted = output<string>();

  protected readonly digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  protected readonly slots = computed(() =>
    Array.from({ length: Math.max(this.maxLength(), this.value().length) }, (_, i) => i),
  );
  protected readonly canSubmit = computed(() => this.value().length >= this.minLength());

  press(d: string): void {
    if (this.disabled() || this.value().length >= this.maxLength()) return;
    this.value.set(this.value() + d);
  }

  backspace(): void {
    if (!this.disabled()) this.value.set(this.value().slice(0, -1));
  }

  submit(): void {
    if (!this.disabled() && this.canSubmit()) this.submitted.emit(this.value());
  }

  protected onKey(e: KeyboardEvent): void {
    if (this.disabled() || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (/^\d$/.test(e.key)) this.press(e.key);
    else if (e.key === 'Backspace') this.backspace();
    else if (e.key === 'Enter') this.submit();
    else return;
    e.preventDefault();
  }
}
