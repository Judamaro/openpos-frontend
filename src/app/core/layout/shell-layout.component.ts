// SPDX-License-Identifier: AGPL-3.0-or-later
import { BreakpointObserver } from '@angular/cdk/layout';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterOutlet } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MenuItem } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DrawerModule } from 'primeng/drawer';
import { MenuModule } from 'primeng/menu';
import { map } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { LanguageSelectorComponent } from '@core/i18n/language-selector.component';
import { ThemeToggleComponent } from '@core/theme/theme-toggle.component';
import { NAV_ITEMS } from './nav-items';

/** Application shell: topbar + sidebar (fixed at >= lg, p-drawer below). */
@Component({
  selector: 'app-shell-layout',
  imports: [
    RouterOutlet,
    TranslocoPipe,
    ButtonModule,
    DrawerModule,
    MenuModule,
    LanguageSelectorComponent,
    ThemeToggleComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="topbar">
      @if (!isDesktop()) {
        <p-button
          icon="pi pi-bars"
          [text]="true"
          severity="secondary"
          [rounded]="true"
          [ariaLabel]="'common.menu' | transloco"
          (onClick)="drawerOpen.set(true)"
        />
      }
      <span class="topbar__brand"
        ><i class="pi pi-shop" aria-hidden="true"></i> {{ 'app.name' | transloco }}</span
      >
      <span class="topbar__spacer"></span>
      <app-language-selector />
      <app-theme-toggle />
      @if (auth.user(); as user) {
        <span class="topbar__user">{{ user.full_name }}</span>
        <p-button
          icon="pi pi-sign-out"
          [text]="true"
          severity="secondary"
          [rounded]="true"
          [ariaLabel]="'common.logout' | transloco"
          (onClick)="auth.logoutAndRedirect()"
        />
      }
    </header>

    <div class="body">
      @if (isDesktop()) {
        <nav class="sidebar" [attr.aria-label]="'common.menu' | transloco">
          <p-menu [model]="menu()" styleClass="sidebar__menu" />
        </nav>
      } @else {
        <p-drawer [(visible)]="drawerOpen" [header]="'app.name' | transloco">
          <p-menu [model]="menu()" styleClass="sidebar__menu" (click)="drawerOpen.set(false)" />
        </p-drawer>
      }
      <main class="content"><router-outlet /></main>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100dvh;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      height: 3.5rem;
      padding: 0 1rem;
      background: var(--p-content-background);
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .topbar__brand {
      font-weight: 700;
      color: var(--p-primary-color);
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .topbar__spacer {
      flex: 1;
    }
    .topbar__user {
      display: none;
      color: var(--p-text-muted-color);
    }
    @media (min-width: 768px) {
      .topbar__user {
        display: inline;
      }
    }
    .body {
      display: flex;
      flex: 1;
      min-height: 0;
    }
    .sidebar {
      width: 15rem;
      flex: none;
      padding: 0.75rem;
      background: var(--p-content-background);
      border-right: 1px solid var(--p-content-border-color);
    }
    :host ::ng-deep .sidebar__menu {
      width: 100%;
      border: 0;
    }
    .content {
      flex: 1;
      min-width: 0;
      padding: 1rem;
      background: var(--p-surface-50);
    }
    :host-context(.app-dark) .content {
      background: var(--p-surface-950);
    }
    @media (min-width: 768px) {
      .content {
        padding: 1.5rem;
      }
    }
  `,
})
export class ShellLayoutComponent {
  protected readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);
  private readonly breakpoints = inject(BreakpointObserver);

  protected readonly drawerOpen = signal(false);
  protected readonly isDesktop = toSignal(
    this.breakpoints.observe('(min-width: 992px)').pipe(map((s) => s.matches)),
    {
      initialValue: this.breakpoints.isMatched('(min-width: 992px)'),
    },
  );
  private readonly lang = toSignal(this.i18n.langChanges$, {
    initialValue: this.i18n.getActiveLang(),
  });

  /** Entries the current user may see (permission-filtered), translated. */
  protected readonly menu = computed<MenuItem[]>(() => {
    this.lang();
    return NAV_ITEMS.filter((i) => this.auth.hasPermission(i.permission)).map((i) => ({
      label: this.i18n.translate(i.key),
      icon: i.icon,
      routerLink: i.route,
    }));
  });
}
