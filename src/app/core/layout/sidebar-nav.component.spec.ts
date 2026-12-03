// SPDX-License-Identifier: AGPL-3.0-or-later
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { NavItem } from './nav-items';
import { SidebarNavComponent } from './sidebar-nav.component';

@Component({ template: '' })
class BlankComponent {}

const ITEMS: NavItem[] = [
  { key: 'nav.dashboard', icon: 'lucideLayoutDashboard', route: '/dashboard', permission: null },
  {
    key: 'nav.catalog',
    icon: 'lucideTags',
    route: '/catalog',
    permission: null,
    children: [
      {
        key: 'nav.catalogProducts',
        icon: 'lucideTag',
        route: '/catalog/products',
        permission: null,
      },
    ],
  },
  {
    key: 'nav.inventory',
    icon: 'lucideTags',
    route: '/inventory',
    permission: null,
    children: [
      {
        key: 'nav.inventoryStock',
        icon: 'lucideTag',
        route: '/inventory/stock',
        permission: null,
      },
    ],
  },
];

@Component({
  imports: [SidebarNavComponent],
  template: `<app-sidebar-nav [items]="items" [expanded]="expanded()" />`,
})
class HostComponent {
  items = ITEMS;
  expanded = signal(true);
}

describe('SidebarNavComponent', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<HostComponent>>;
  let el: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: BlankComponent }]),
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
      ],
    });
    fixture = TestBed.createComponent(HostComponent);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  const group = () => el.querySelector<HTMLButtonElement>('button[aria-expanded]')!;

  it('renders an Ng Icons svg per entry', () => {
    expect(el.querySelectorAll('ng-icon.nav__icon svg').length).toBe(3);
    expect(el.querySelector('a[href="/dashboard"]')).not.toBeNull();
  });

  it('unfolds a group on click and opens the group of the current route', async () => {
    expect(group().getAttribute('aria-expanded')).toBe('false');
    group().click();
    await fixture.whenStable();
    expect(el.querySelector('a[href="/catalog/products"]')).not.toBeNull();

    group().click();
    await fixture.whenStable();
    expect(el.querySelector('a[href="/catalog/products"]')).toBeNull();

    await TestBed.inject(Router).navigateByUrl('/catalog/products');
    await fixture.whenStable();
    expect(group().getAttribute('aria-expanded')).toBe('true');
    expect(group().classList).toContain('nav__link--active');
  });

  it('keeps only one group open at a time', async () => {
    const [catalog, inventory] = Array.from(
      el.querySelectorAll<HTMLButtonElement>('button[aria-expanded]'),
    );
    catalog.click();
    await fixture.whenStable();
    expect(el.querySelector('a[href="/catalog/products"]')).not.toBeNull();

    inventory.click();
    await fixture.whenStable();
    expect(el.querySelector('a[href="/inventory/stock"]')).not.toBeNull();
    expect(el.querySelector('a[href="/catalog/products"]')).toBeNull();
    expect(catalog.getAttribute('aria-expanded')).toBe('false');

    await TestBed.inject(Router).navigateByUrl('/catalog/products');
    await fixture.whenStable();
    expect(el.querySelector('a[href="/catalog/products"]')).not.toBeNull();
    expect(el.querySelector('a[href="/inventory/stock"]')).toBeNull();
  });

  it('keeps groups closed while the rail is collapsed', async () => {
    await TestBed.inject(Router).navigateByUrl('/catalog/products');
    fixture.componentInstance.expanded.set(false);
    await fixture.whenStable();
    expect(el.querySelector('a[href="/catalog/products"]')).toBeNull();
    fixture.componentInstance.expanded.set(true);
    await fixture.whenStable();
    expect(el.querySelector('a[href="/catalog/products"]')).not.toBeNull();
  });
});
