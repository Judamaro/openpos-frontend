// SPDX-License-Identifier: AGPL-3.0-or-later
import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';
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
  { name: 'sales', path: '/sales', auth: true },
  { name: 'customers', path: '/customers', auth: true },
  { name: 'reports', path: '/reports/sales', auth: true },
  { name: 'admin', path: '/admin', auth: true },
];

async function audit(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
}

for (const theme of THEMES) {
  test.describe(`a11y (${theme} theme)`, () => {
    test.beforeEach(async ({ context }) => {
      await context.addInitScript((t) => localStorage.setItem('openpos.theme', t), theme);
    });

    for (const screen of SCREENS) {
      test(`${screen.name} has no critical or serious violations`, async ({ page }) => {
        if (screen.auth) await signIn(page, ADMIN, /\/dashboard$/);
        await page.goto(screen.path);
        await page.waitForLoadState('networkidle');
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
