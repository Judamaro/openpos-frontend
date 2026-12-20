// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  model,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { PosStore } from '../state/pos.store';

/** Backend limit of `parked_label`. */
export const PARK_LABEL_MAX = 40;

/** POS-02: parks the sale on screen with an optional label ("Mesa 4", "Señora del abrigo rojo"). */
@Component({
  selector: 'app-park-dialog',
  imports: [FormsModule, TranslocoPipe, ButtonModule, DialogModule, InputTextModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [(visible)]="visible"
      [modal]="true"
      [header]="'pos.park.title' | transloco"
      [style]="{ width: '26rem' }"
      [breakpoints]="breakpoints"
      data-testid="park-dialog"
    >
      <form class="form-stack" (ngSubmit)="park()" novalidate>
        <p class="muted">{{ 'pos.park.hint' | transloco }}</p>
        <label class="field">
          <span>{{ 'pos.park.label' | transloco }}</span>
          <input
            pInputText
            name="label"
            [maxlength]="max"
            [ngModel]="label()"
            (ngModelChange)="label.set($event)"
            [placeholder]="'pos.park.placeholder' | transloco"
            data-testid="park-label"
          />
        </label>
        <div class="actions">
          <p-button
            type="button"
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            (onClick)="visible.set(false)"
          />
          <p-button
            type="submit"
            icon="pi pi-pause"
            [label]="'pos.park.submit' | transloco"
            [loading]="saving()"
            [disabled]="saving() || store.lines().length === 0"
            data-testid="park-submit"
          />
        </div>
      </form>
    </p-dialog>
  `,
  styles: `
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class ParkDialogComponent {
  protected readonly store = inject(PosStore);
  readonly visible = model(false);

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly max = PARK_LABEL_MAX;
  protected readonly label = signal('');
  protected readonly saving = signal(false);

  constructor() {
    effect(() => {
      if (this.visible()) untracked(() => this.label.set(''));
    });
  }

  protected async park(): Promise<void> {
    if (this.saving() || this.store.lines().length === 0) return;
    this.saving.set(true);
    try {
      const ok = await this.store.park(this.label().slice(0, PARK_LABEL_MAX));
      if (ok) this.visible.set(false);
    } finally {
      this.saving.set(false);
    }
  }
}
