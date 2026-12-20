// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';

/** What each key does at the till, in the order of a sale. Keep it in step with `PosPage.onKey`. */
const SHORTCUTS: readonly { keys: readonly string[]; text: string }[] = [
  { keys: ['F2'], text: 'search' },
  { keys: ['Enter'], text: 'add' },
  { keys: ['↑', '↓', '←', '→'], text: 'arrows' },
  { keys: ['+', '-'], text: 'quantity' },
  { keys: ['12', '*'], text: 'setQuantity' },
  { keys: ['Alt + ↑', 'Alt + ↓'], text: 'lines' },
  { keys: ['Delete'], text: 'remove' },
  { keys: ['F4'], text: 'customer' },
  { keys: ['F6'], text: 'park' },
  { keys: ['F7'], text: 'parked' },
  { keys: ['F8'], text: 'discount' },
  { keys: ['F12', 'F9'], text: 'pay' },
  { keys: ['Esc'], text: 'close' },
  { keys: ['?'], text: 'help' },
];

/** The keyboard shortcuts of the POS (`?`). */
@Component({
  selector: 'app-shortcuts-dialog',
  imports: [FormsModule, TranslocoPipe, CheckboxModule, DialogModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [(visible)]="visible"
      [modal]="true"
      [header]="'pos.shortcuts.title' | transloco"
      [style]="{ width: '30rem' }"
      [breakpoints]="breakpoints"
      data-testid="shortcuts-dialog"
    >
      <dl>
        @for (s of shortcuts; track s.text) {
          <div>
            <dt>
              @for (k of s.keys; track k) {
                <kbd>{{ k === 'Delete' ? ('pos.shortcuts.deleteKey' | transloco) : k }}</kbd>
              }
            </dt>
            <dd>{{ 'pos.shortcuts.' + s.text | transloco }}</dd>
          </div>
        }
      </dl>
      <label class="sound" for="pos-scan-sound">
        <p-checkbox
          [binary]="true"
          [(ngModel)]="sound"
          inputId="pos-scan-sound"
          data-testid="shortcuts-sound"
        />
        {{ 'pos.scan.sound' | transloco }}
      </label>
    </p-dialog>
  `,
  styles: `
    dl {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }
    .sound {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin-top: 1rem;
      padding-top: 1rem;
      border-top: 1px solid var(--p-content-border-color);
    }
    dl div {
      display: grid;
      grid-template-columns: 8rem minmax(0, 1fr);
      gap: 0.75rem;
      align-items: baseline;
    }
    dt {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
    }
    dd {
      margin: 0;
    }
    kbd {
      min-width: 1.5rem;
      padding: 0.1rem 0.4rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: 4px;
      font: inherit;
      font-size: 0.85rem;
      text-align: center;
    }
  `,
})
export class ShortcutsDialogComponent {
  readonly visible = model(false);
  /** A scan that adds nothing is heard. */
  readonly sound = model(true);

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly shortcuts = SHORTCUTS;
}
