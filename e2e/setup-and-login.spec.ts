// SPDX-License-Identifier: AGPL-3.0-or-later
import { BrowserContext, Page, expect, test } from '@playwright/test';

/**
 * Requires the backend on :8080 with a CLEAN database. The tests are serial: the first one installs the system
 * (and pairs this browser as Terminal 1), the next ones sign in with the PIN created in the wizard.
 */
test.describe.configure({ mode: 'serial' });

const ADMIN = {
  username: 'admin',
  fullName: 'Admin E2E',
  password: 'Str0ng-Passw0rd-2026!',
  pin: '4827',
};

async function typePin(page: Page, pin: string): Promise<void> {
  for (const d of pin) await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByTestId('pin-ok').click();
}

test.describe('setup and sign-in', () => {
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext({ locale: 'es-CO' });
    page = await context.newPage();
  });
  test.afterAll(async () => context.close());

  test('fresh install: wizard -> dashboard', async () => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);

    // 1. Business (defaults: CO, COP, America/Bogota, es-CO)
    await page.getByTestId('legal-name').fill('Tienda E2E SAS');
    await page.getByTestId('tax-id').fill('890900608-9');
    await page.getByTestId('next-1').click();

    // 2. Administrator
    await page.getByTestId('admin-username').fill(ADMIN.username);
    await page.getByTestId('admin-fullname').fill(ADMIN.fullName);
    await page.locator('#password').fill(ADMIN.password);
    await page.locator('#confirm').fill(ADMIN.password);
    await page.locator('#pin').fill(ADMIN.pin);
    await page.getByTestId('next-2').click();

    // 3. Branch and register (defaults) -> 4. Summary
    await page.getByTestId('next-3').click();
    await page.getByTestId('setup-submit').click();

    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    await expect(page.getByTestId('user-menu')).toContainText(ADMIN.fullName);
  });

  test('PIN sign-in on the paired terminal', async () => {
    await page.getByTestId('user-menu').click();
    await page.getByRole('menuitem', { name: /Cambiar cajero/ }).click();
    await expect(page).toHaveURL(/\/auth\/pin/);

    await page.getByRole('button', { name: new RegExp(ADMIN.fullName) }).click();
    await typePin(page, ADMIN.pin);
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('PIN without a valid device token shows PIN_NOT_ALLOWED_ON_DEVICE', async ({ browser }) => {
    const ctx = await browser.newContext({ locale: 'es-CO' });
    const p = await ctx.newPage();
    // A browser that thinks it is paired but whose device token the backend does not know.
    await p.addInitScript(() =>
      localStorage.setItem(
        'openpos.device',
        JSON.stringify({
          device_token: 'not-a-real-token',
          terminal_id: null,
          register_id: null,
          branch_id: null,
        }),
      ),
    );
    await p.route('**/api/v1/terminals/current/cashiers', (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: '00000000-0000-7000-8000-000000000001',
              username: 'admin',
              full_name: ADMIN.fullName,
              avatar_url: null,
            },
          ],
          next_cursor: null,
        },
      }),
    );
    await p.goto('/auth/pin');
    await p.getByRole('button', { name: new RegExp(ADMIN.fullName) }).click();
    await typePin(p, ADMIN.pin);
    await expect(p.getByTestId('pin-error')).toContainText(/no está emparejado/i);
    // The terminal is forgotten: the PIN screen is no longer reachable.
    await expect.poll(() => p.evaluate(() => localStorage.getItem('openpos.device'))).toBeNull();
    await ctx.close();
  });
});
