// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute, RouterOutlet } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { LanguageSelectorComponent } from '@core/i18n/language-selector.component';
import { ThemeToggleComponent } from '@core/theme/theme-toggle.component';

/** Centered card layout for setup and sign-in screens. */
@Component({
  selector: 'app-auth-layout',
  imports: [RouterOutlet, TranslocoPipe, LanguageSelectorComponent, ThemeToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth">
      <div class="auth__tools">
        <app-language-selector />
        <app-theme-toggle />
      </div>
      <main class="auth__card" [class.auth__card--wide]="wide">
        <div class="auth__brand">
          <i class="pi pi-shop" aria-hidden="true"></i> {{ 'app.name' | transloco }}
        </div>
        <router-outlet />
      </main>
    </div>
  `,
  styles: `
    .auth {
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 1rem;
      background: var(--p-surface-100);
      position: relative;
    }
    :host-context(.app-dark) .auth {
      background: var(--p-surface-950);
    }
    .auth__tools {
      position: absolute;
      top: 0.75rem;
      right: 0.75rem;
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .auth__card {
      width: min(100%, 28rem);
      background: var(--p-content-background);
      color: var(--p-text-color);
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      padding: 1.5rem;
      box-shadow: 0 4px 24px rgb(0 0 0 / 8%);
    }
    .auth__card--wide {
      width: min(100%, 48rem);
    }
    .auth__brand {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 1.25rem;
      font-weight: 700;
      color: var(--p-primary-color);
      margin-bottom: 1rem;
    }
  `,
})
export class AuthLayoutComponent {
  /** Routes can opt into a wider card (`data: { wide: true }`), e.g. the setup wizard. */
  protected readonly wide = inject(ActivatedRoute).snapshot.data['wide'] === true;
}
