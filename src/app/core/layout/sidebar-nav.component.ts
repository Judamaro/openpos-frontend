// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { filter, map } from 'rxjs';
import { NAV_ICONS, NavItem } from './nav-items';

/**
 * Sidebar navigation with Ng Icons. Collapsed (`expanded` false) it shows only the icons (labels are clipped
 * by the rail but stay in the accessibility tree); groups unfold as accordions while expanded, and the group
 * of the current route opens by itself.
 */
@Component({
  selector: 'app-sidebar-nav',
  imports: [NgTemplateOutlet, RouterLink, RouterLinkActive, TranslocoPipe, NgIcon],
  viewProviders: [provideIcons(NAV_ICONS)],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="nav">
      @for (item of items(); track item.key) {
        <li>
          @if (item.children; as children) {
            @let open = expanded() && openGroups().has(item.key);
            <button
              type="button"
              class="nav__link"
              [class.nav__link--active]="inGroup(item)"
              [attr.aria-expanded]="open"
              [attr.aria-controls]="groupId(item)"
              (click)="toggle(item)"
            >
              <ng-icon class="nav__icon" [name]="item.icon" size="1.25rem" aria-hidden="true" />
              <span class="nav__label">{{ item.key | transloco }}</span>
              <ng-icon
                class="nav__chevron"
                [class.nav__chevron--open]="open"
                name="lucideChevronDown"
                size="1rem"
                aria-hidden="true"
              />
            </button>
            @if (open) {
              <ul class="nav nav__children" [id]="groupId(item)">
                @for (child of children; track child.key) {
                  <li>
                    <ng-container
                      *ngTemplateOutlet="
                        link;
                        context: { $implicit: child, exact: child.route === item.route }
                      "
                    />
                  </li>
                }
              </ul>
            }
          } @else {
            <ng-container *ngTemplateOutlet="link; context: { $implicit: item, exact: false }" />
          }
        </li>
      }
    </ul>

    <ng-template #link let-item let-exact="exact">
      <a
        class="nav__link"
        [routerLink]="item.route"
        routerLinkActive="nav__link--active"
        [routerLinkActiveOptions]="{ exact }"
        ariaCurrentWhenActive="page"
        (click)="navigate.emit()"
      >
        <ng-icon class="nav__icon" [name]="item.icon" size="1.25rem" aria-hidden="true" />
        <span class="nav__label">{{ item.key | transloco }}</span>
      </a>
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    .nav {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.125rem;
    }
    .nav__children {
      margin: 0.125rem 0 0.25rem 1rem;
      padding-left: 0.5rem;
      border-left: 1px solid var(--p-content-border-color);
    }
    .nav__link {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      width: 100%;
      min-height: 2.75rem;
      padding: 0 0.875rem;
      border: 0;
      border-radius: var(--p-content-border-radius);
      background: transparent;
      color: var(--p-text-color);
      font: inherit;
      text-align: left;
      text-decoration: none;
      white-space: nowrap;
      cursor: pointer;
    }
    .nav__link:hover {
      background: var(--p-content-hover-background);
    }
    .nav__link:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: -2px;
    }
    .nav__link--active {
      background: var(--p-highlight-background);
      color: var(--p-highlight-color);
      font-weight: 600;
    }
    .nav__icon {
      flex: none;
    }
    .nav__label {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .nav__chevron {
      flex: none;
      transition: transform 0.15s ease;
    }
    .nav__chevron--open {
      transform: rotate(180deg);
    }
  `,
})
export class SidebarNavComponent {
  private readonly router = inject(Router);

  /** Entries already filtered by permission. */
  readonly items = input.required<readonly NavItem[]>();
  /** False in the collapsed rail: groups stay closed and only the icons are visible. */
  readonly expanded = input(true);
  /** Emitted when a link is followed (the mobile drawer closes on it). */
  readonly navigate = output<void>();

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  protected readonly openGroups = signal<ReadonlySet<string>>(new Set());

  constructor() {
    // Open the group of the current route (manual toggles are kept).
    effect(() => {
      const active = this.items().find((i) => i.children && this.inGroup(i));
      if (active)
        this.openGroups.update((s) => (s.has(active.key) ? s : new Set(s).add(active.key)));
    });
  }

  protected inGroup(item: NavItem): boolean {
    const url = this.url().split(/[?#]/)[0];
    return url === item.route || url.startsWith(item.route + '/');
  }

  protected groupId(item: NavItem): string {
    return 'nav-group-' + item.route.replace(/\W/g, '');
  }

  protected toggle(item: NavItem): void {
    this.openGroups.update((s) => {
      const next = new Set(s);
      if (next.has(item.key)) next.delete(item.key);
      else next.add(item.key);
      return next;
    });
  }
}
