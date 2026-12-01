// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/** Full-screen layout for the POS (no sidebar; the feature renders its own compact header). */
@Component({
  selector: 'app-pos-layout',
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<main class="pos"><router-outlet /></main>`,
  styles: `
    .pos {
      height: 100dvh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      background: var(--p-surface-50);
      color: var(--p-text-color);
    }
    :host-context(.app-dark) .pos {
      background: var(--p-surface-950);
    }
  `,
})
export class PosLayoutComponent {}
