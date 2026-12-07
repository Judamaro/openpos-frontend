// SPDX-License-Identifier: AGPL-3.0-or-later
import AxeBuilder from '@axe-core/playwright';
import { BrowserContext, Page, expect, test } from '@playwright/test';
import { ADMIN, signIn } from './helpers';

/**
 * Accessibility smoke test: runs axe-core (WCAG 2 A/AA rules) on the main screens in the light and the dark theme
 * and fails on any critical or serious violation. Runs after `setup-and-login.spec.ts` (needs the installed system).
 */
const THEMES = ['light', 'dark'] as const;

const SCREENS: { name: string; path: string; auth: boolean }[] = [
  { name: 'login', path: '/auth/login', auth: false },
  { name: 'dashboard', path: '/dashboard', auth: true },
  { name: 'pos', path: '/pos', auth: true },
  { name: 'cash', path: '/cash', auth: true },
  { name: 'catalog products', path: '/catalog/products', auth: true },
  { name: 'catalog new product', path: '/catalog/products/new', auth: true },
  { name: 'catalog categories', path: '/catalog/categories', auth: true },
  { name: 'catalog taxes', path: '/catalog/taxes', auth: true },
  { name: 'catalog import', path: '/catalog/import', auth: true },
  { name: 'inventory stock', path: '/inventory/stock', auth: true },
  { name: 'inventory adjustments', path: '/inventory/adjustments', auth: true },
  { name: 'inventory new adjustment', path: '/inventory/adjustments/new', auth: true },
  { name: 'inventory initial stock', path: '/inventory/initial-stock', auth: true },
  { name: 'inventory alerts', path: '/inventory/alerts', auth: true },
  { name: 'inventory discrepancies', path: '/inventory/discrepancies', auth: true },
  { name: 'inventory settings', path: '/inventory/settings', auth: true },
  { name: 'purchasing suppliers', path: '/purchasing/suppliers', auth: true },
  { name: 'purchasing orders', path: '/purchasing/orders', auth: true },
  { name: 'purchasing new order', path: '/purchasing/orders/new', auth: true },
  { name: 'purchasing receipts', path: '/purchasing/receipts', auth: true },
  { name: 'purchasing direct receipt', path: '/purchasing/receipts/new', auth: true },
  { name: 'sales', path: '/sales', auth: true },
  { name: 'customers', path: '/customers', auth: true },
  { name: 'reports', path: '/reports/sales', auth: true },
  { name: 'reports payments', path: '/reports/payments', auth: true },
  { name: 'reports cash differences', path: '/reports/cash-differences', auth: true },
  { name: 'admin', path: '/admin', auth: true },
  { name: 'admin business', path: '/admin/business', auth: true },
  { name: 'admin users', path: '/admin/users', auth: true },
  { name: 'admin roles', path: '/admin/roles', auth: true },
  { name: 'admin branches', path: '/admin/branches', auth: true },
  { name: 'admin payment methods', path: '/admin/payment-methods', auth: true },
  { name: 'admin security', path: '/admin/security', auth: true },
  { name: 'admin printing', path: '/admin/printing', auth: true },
  { name: 'admin api keys', path: '/admin/api-keys', auth: true },
  { name: 'admin audit', path: '/admin/audit', auth: true },
  { name: 'admin backups', path: '/admin/backups', auth: true },
  { name: 'admin export all', path: '/admin/export-all', auth: true },
];

/** True once the page has left the login form (a reload then restores the session from the refresh token). */
function isSignedIn(page: Page): boolean {
  return page.url() !== 'about:blank' && !/\/auth\//.test(page.url());
}

async function audit(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
}

for (const theme of THEMES) {
  test.describe(`a11y (${theme} theme)`, () => {
    // One sign-in per theme: the backend rate-limits /auth/login. Reloads restore the session from the refresh token.
    test.describe.configure({ mode: 'serial' });
    let context: BrowserContext;
    let page: Page;

    test.beforeAll(async ({ browser }) => {
      context = await browser.newContext({ locale: 'es-CO' });
      await context.addInitScript((t) => localStorage.setItem('openpos.theme', t), theme);
      page = await context.newPage();
    });
    test.afterAll(async () => context?.close());

    for (const screen of SCREENS) {
      test(`${screen.name} has no critical or serious violations`, async () => {
        if (screen.auth && !isSignedIn(page)) {
          await signIn(page, ADMIN, /\/dashboard$/);
        }
        await page.goto(screen.path);
        await page.waitForLoadState('networkidle');
        if (screen.auth) await expect(page).not.toHaveURL(/\/auth\//);
        const dark = await page.evaluate(() =>
          document.documentElement.classList.contains('app-dark'),
        );
        expect(dark).toBe(theme === 'dark');
        const violations = await audit(page);
        expect(
          violations.map(
            (v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s) e.g. ${v.nodes[0]?.target}`,
          ),
        ).toEqual([]);
      });
    }
  });
}
