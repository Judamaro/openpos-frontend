// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';

/** CLI-01 RN-6: irreversible erasure of the personal data; the user must type the keyword to enable the button. */
@Component({
  selector: 'app-anonymize-dialog',
  imports: [FormsModule, TranslocoPipe, ButtonModule, DialogModule, InputTextModule, MessageModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [closable]="!busy()"
      [header]="'customers.anonymize.title' | transloco"
      [style]="{ width: '30rem' }"
      [breakpoints]="breakpoints"
      data-testid="anonymize-dialog"
    >
      <div class="form-stack">
        <p-message severity="warn">{{
          'customers.anonymize.warning' | transloco: { name: name() }
        }}</p-message>
        @if (error()) {
          <p-message severity="error" data-testid="anonymize-error">{{ error() }}</p-message>
        }
        <div class="form-field">
          <label for="an-typed">{{
            'customers.anonymize.typePrompt' | transloco: { word: keyword() }
          }}</label>
          <input
            pInputText
            id="an-typed"
            autocomplete="off"
            [ngModel]="typed()"
            (ngModelChange)="typed.set($event)"
            data-testid="anonymize-typed"
          />
        </div>
        <div class="actions">
          <p-button
            type="button"
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            [disabled]="busy()"
            (onClick)="visible.set(false)"
          />
          <p-button
            type="button"
            severity="danger"
            icon="pi pi-eraser"
            [label]="'customers.anonymize.confirm' | transloco"
            [disabled]="typed().trim().toUpperCase() !== keyword().toUpperCase()"
            [loading]="busy()"
            data-testid="anonymize-confirm"
            (onClick)="confirmed.emit()"
          />
        </div>
      </div>
    </p-dialog>
  `,
  styles: `
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class AnonymizeDialogComponent {
  readonly visible = model(false);
  readonly name = input('');
  /** Word the user has to type (translated). */
  readonly keyword = input.required<string>();
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  readonly confirmed = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly typed = signal('');

  constructor() {
    effect(() => {
      if (this.visible()) untracked(() => this.typed.set(''));
    });
  }
}
