// SPDX-License-Identifier: AGPL-3.0-or-later
import { Page, expect, test } from '@playwright/test';
import { uniquePin } from './helpers';

/**
 * Runs after `setup-and-login.spec.ts` (Playwright project dependency): the system is installed and the
 * administrator (`admin`) exists. Signs in with the password and creates a cashier with a PIN and the `cajero` role.
 */
const ADMIN = { username: 'admin', password: 'Str0ng-Passw0rd-2026!' };
const CASHIER = {
  username: 'cajero.e2e',
  fullName: 'Cajero E2E',
  password: 'Un-Cajero-Seguro-2026!',
  pin: uniquePin(),
};

async function signIn(page: Page): Promise<void> {
  await page.goto('/auth/login');
  await page.locator('#username').fill(ADMIN.username);
  await page.locator('#password').fill(ADMIN.password);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

test.describe('admin: users', () => {
  test('admin creates a cashier with PIN and role cajero, then it appears in the list', async ({
    page,
  }) => {
    await signIn(page);

    await page.goto('/admin/users');
    await page.getByTestId('user-create').click();

    await page.getByTestId('user-username').fill(CASHIER.username);
    await page.getByTestId('user-fullname').fill(CASHIER.fullName);
    await page.getByTestId('user-password').fill(CASHIER.password);
    await page.getByTestId('user-pin').fill(CASHIER.pin);

    await page.getByTestId('add-role').click();
    await page.getByTestId('role-select-0').click();
    await page
      .getByRole('option', { name: /cajero|cashier/i })
      .first()
      .click();

    await page.getByTestId('user-create-submit').click();

    const row = page.getByTestId(`user-row-${CASHIER.username}`);
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row).toContainText(CASHIER.fullName);
    await expect(row).toContainText('cajero');

    // It is persisted: search finds it after a reload.
    await page.reload();
    await page.getByTestId('user-search').fill('cajero.e2e');
    await expect(page.getByTestId(`user-row-${CASHIER.username}`)).toBeVisible();
  });
});
