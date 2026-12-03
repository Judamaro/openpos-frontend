// SPDX-License-Identifier: AGPL-3.0-or-later
import { BreakpointObserver } from '@angular/cdk/layout';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { RouterOutlet } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MenuItem } from 'primeng/api';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { DrawerModule } from 'primeng/drawer';
import { MenuModule } from 'primeng/menu';
import { map } from 'rxjs';
import { SystemApi } from '@core/api/system.api';
import { AuthStore } from '@core/auth/auth.store';
import { SessionService } from '@core/auth/session.service';
import { TerminalStore } from '@core/terminal/terminal.store';
import { LanguageSelectorComponent } from '@core/i18n/language-selector.component';
import { ThemeToggleComponent } from '@core/theme/theme-toggle.component';
import { BUILD_INFO } from '@env/build-info';
import { NAV_ITEMS, NavItem } from './nav-items';
import { SidebarNavComponent } from './sidebar-nav.component';

/** Hover intent: the rail expands after the pointer rests this long, and collapses this long after it leaves. */
const OPEN_DELAY_MS = 120;
const CLOSE_DELAY_MS = 200;

/**
 * Application shell: topbar + sidebar. At >= lg the sidebar is an icon rail that unfolds over the content
 * while the pointer is on it (or while it holds keyboard focus); below lg it is a p-drawer.
 */
@Component({
  selector: 'app-shell-layout',
  imports: [
    NgTemplateOutlet,
    RouterOutlet,
    TranslocoPipe,
    AvatarModule,
    ButtonModule,
    DrawerModule,
    MenuModule,
    LanguageSelectorComponent,
    ThemeToggleComponent,
    SidebarNavComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip-link" href="#main-content" (click)="focusMain($event)">{{
      'common.skipToContent' | transloco
    }}</a>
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
        <button
          type="button"
          class="topbar__account"
          aria-haspopup="menu"
          data-testid="user-menu"
          (click)="userMenu.toggle($event)"
        >
          <p-avatar [label]="initials()" shape="circle" size="normal" />
          <span class="topbar__user">
            <strong>{{ user.full_name }}</strong>
            @if (session.branchName(); as branch) {
              <small>{{ branch }}</small>
            }
          </span>
          <i class="pi pi-chevron-down" aria-hidden="true"></i>
        </button>
        <p-menu #userMenu [model]="userItems()" [popup]="true" appendTo="body" />
      }
    </header>

    <div class="body">
      @if (isDesktop()) {
        <div class="sidebar-slot">
          <!-- Escape is handled for the focusable links and buttons inside, which bubble it up. -->
          <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -->
          <nav
            class="sidebar"
            [class.sidebar--open]="sidebarOpen()"
            [attr.aria-label]="'common.menu' | transloco"
            data-testid="sidebar"
            (mouseenter)="hover(true)"
            (mouseleave)="hover(false)"
            (focusin)="setOpen(true)"
            (focusout)="onFocusOut($event)"
            (keydown.escape)="setOpen(false)"
          >
            <app-sidebar-nav [items]="navItems()" [expanded]="sidebarOpen()" />
            <ng-container *ngTemplateOutlet="version" />
          </nav>
        </div>
      } @else {
        <p-drawer [(visible)]="drawerOpen" [header]="'app.name' | transloco">
          <app-sidebar-nav [items]="navItems()" (navigate)="drawerOpen.set(false)" />
          <ng-template #footer><ng-container *ngTemplateOutlet="version" /></ng-template>
        </p-drawer>
      }

      <ng-template #version>
        <p class="app-version" data-testid="app-version">
          <span class="sr-only">{{ 'common.version' | transloco }}</span>
          <span>v{{ build.version }}</span>
          @if (build.commit) {
            <span class="app-version__commit">· {{ build.commit }}</span>
          }
          @if (server(); as srv) {
            <span class="app-version__server" data-testid="server-version">
              {{ 'common.serverVersion' | transloco }} v{{ srv.version }}
              @if (srv.commit) {
                · {{ srv.commit }}
              }
            </span>
          }
        </p>
      </ng-template>
      <main id="main-content" class="content" tabindex="-1"><router-outlet /></main>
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
    .topbar__account {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.25rem 0.5rem;
      background: transparent;
      border: 0;
      border-radius: var(--p-content-border-radius);
      color: var(--p-text-color);
      cursor: pointer;
    }
    .topbar__account:hover,
    .topbar__account:focus-visible {
      background: var(--p-surface-100);
    }
    :host-context(.app-dark) .topbar__account:hover,
    :host-context(.app-dark) .topbar__account:focus-visible {
      background: var(--p-surface-800);
    }
    .topbar__user {
      display: none;
      flex-direction: column;
      align-items: flex-start;
      line-height: 1.2;
    }
    .topbar__user small {
      color: var(--p-text-muted-color);
    }
    @media (min-width: 768px) {
      .topbar__user {
        display: flex;
      }
    }
    .body {
      display: flex;
      flex: 1;
      min-height: 0;
    }
    /* Keeps the rail's width in the layout; the sidebar itself widens over the content. */
    .sidebar-slot {
      flex: none;
      width: 4rem;
      position: relative;
      z-index: 5;
    }
    .sidebar {
      position: sticky;
      top: 3.5rem;
      height: calc(100dvh - 3.5rem);
      width: 4rem;
      overflow-x: hidden;
      overflow-y: auto;
      padding: 0.75rem 0.5rem;
      background: var(--p-content-background);
      border-right: 1px solid var(--p-content-border-color);
      transition:
        width 0.18s ease,
        box-shadow 0.18s ease;
    }
    .sidebar {
      display: flex;
      flex-direction: column;
    }
    .app-version {
      margin: auto 0 0;
      padding: 0.75rem 0.25rem 0;
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
      text-align: center;
      white-space: nowrap;
    }
    /* The collapsed rail only has room for the version number. */
    .sidebar:not(.sidebar--open) .app-version__commit,
    .sidebar:not(.sidebar--open) .app-version__server {
      display: none;
    }
    .app-version__server {
      display: block;
    }
    .sidebar--open .app-version {
      text-align: left;
      padding-inline: 0.875rem;
    }
    .sidebar--open {
      width: 16rem;
      box-shadow: 4px 0 16px rgb(0 0 0 / 0.12);
    }
    .content:focus {
      outline: none;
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
  protected readonly session = inject(SessionService);
  private readonly terminal = inject(TerminalStore);
  private readonly i18n = inject(TranslocoService);
  private readonly breakpoints = inject(BreakpointObserver);

  /** App version (package.json) and commit, generated at build time by scripts/build-info.mjs. */
  protected readonly build = BUILD_INFO;
  /** Server version (`GET /system/version`); omitted when it cannot be read. */
  protected readonly server = toSignal(inject(SystemApi).version(), { initialValue: null });
  protected readonly drawerOpen = signal(false);
  protected readonly sidebarOpen = signal(false);
  private hoverTimer: ReturnType<typeof setTimeout> | undefined;

  /** Hover intent, so sweeping the pointer across the rail does not flash it open. */
  protected hover(inside: boolean): void {
    clearTimeout(this.hoverTimer);
    this.hoverTimer = setTimeout(
      () => this.setOpen(inside),
      inside ? OPEN_DELAY_MS : CLOSE_DELAY_MS,
    );
  }

  protected setOpen(open: boolean): void {
    clearTimeout(this.hoverTimer);
    this.sidebarOpen.set(open);
  }

  /** Collapses when keyboard focus leaves the sidebar (not when it moves inside it). */
  protected onFocusOut(event: FocusEvent): void {
    const nav = event.currentTarget as HTMLElement;
    if (!nav.contains(event.relatedTarget as Node | null) && !nav.matches(':hover'))
      this.setOpen(false);
  }

  /** Skip link: moves focus to the main region (an in-page anchor alone does not move focus with the router). */
  protected focusMain(event: Event): void {
    event.preventDefault();
    document.getElementById('main-content')?.focus();
  }
  protected readonly isDesktop = toSignal(
    this.breakpoints.observe('(min-width: 992px)').pipe(map((s) => s.matches)),
    {
      initialValue: this.breakpoints.isMatched('(min-width: 992px)'),
    },
  );
  /** Emits once the active language's translations are loaded (and on every language change), so the menus
   *  re-translate: `translate()` returns the raw key while the file is still loading. */
  private readonly lang = toSignal(this.i18n.selectTranslation());

  protected readonly initials = computed(() =>
    (this.auth.user()?.full_name ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join(''),
  );

  /** User menu: switch cashier (paired terminal only; the cash session is untouched) and sign out. */
  protected readonly userItems = computed<MenuItem[]>(() => {
    this.lang();
    const items: MenuItem[] = [];
    if (this.terminal.isPaired())
      items.push({
        label: this.i18n.translate('auth.menu.switchCashier'),
        icon: 'pi pi-users',
        command: () => void this.session.switchCashier(),
      });
    items.push({
      label: this.i18n.translate('common.logout'),
      icon: 'pi pi-sign-out',
      command: () => void this.session.signOut(),
    });
    return items;
  });

  constructor() {
    effect(() => this.session.loadBranchName(this.auth.branchId()));
  }

  /** Entries the current user may see (permission-filtered); groups keep only their visible children. */
  protected readonly navItems = computed<NavItem[]>(() => {
    const visible = (i: NavItem): boolean =>
      i.children
        ? i.children.some(visible)
        : i.anyPermission
          ? this.auth.hasAnyPermission(i.anyPermission)
          : this.auth.hasPermission(i.permission);
    const prune = (i: NavItem): NavItem =>
      i.children ? { ...i, children: i.children.filter(visible) } : i;
    return NAV_ITEMS.filter(visible).map(prune);
  });
}
