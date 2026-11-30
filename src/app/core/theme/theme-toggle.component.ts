// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { ThemeService } from './theme.service';

const ICONS = { light: 'pi pi-sun', dark: 'pi pi-moon', system: 'pi pi-desktop' } as const;

/** Cycles light -> dark -> system. */
@Component({
  selector: 'app-theme-toggle',
  imports: [ButtonModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-button
      [icon]="icon()"
      [rounded]="true"
      [text]="true"
      severity="secondary"
      [ariaLabel]="('theme.label' | transloco) + ': ' + ('theme.' + theme.mode() | transloco)"
      (onClick)="theme.cycle()"
    />
  `,
})
export class ThemeToggleComponent {
  protected readonly theme = inject(ThemeService);
  protected readonly icon = computed(() => ICONS[this.theme.mode()]);
}
