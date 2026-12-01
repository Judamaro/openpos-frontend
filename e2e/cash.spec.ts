// SPDX-License-Identifier: AGPL-3.0-or-later
import { Page, expect, test } from '@playwright/test';

/**
 * Runs after `setup-and-login.spec.ts`. The admin (no paired terminal in this browser context) picks the register,
 * opens it with a 50.000 float, withdraws 10.000 for a supplier payment (expected cash 40.000) and closes declaring
 * 35.000: the difference of -5.000 is shown, a note is required and the Z report is displayed.
 */
const ADMIN = { username: 'admin', password: 'Str0ng-Passw0rd-2026!' };

async function signIn(page: Page): Promise<void> {
  await page.goto('/auth/login');
  await page.locator('#username').fill(ADMIN.username);
  await page.locator('#password').fill(ADMIN.password);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

test.describe('cash: open, movement and closing with difference', () => {
  test('open with a float, withdraw, close declaring a different amount', async ({ page }) => {
    await signIn(page);
    await page.goto('/cash');

    // Admin without a paired terminal: choose the register when asked.
    const select = page.getByTestId('cash-register-select');
    // isVisible() does not wait, so wait for either the selector or the open button to appear.
    await expect(select.or(page.getByTestId('cash-open'))).toBeVisible({ timeout: 10_000 });
    if (await select.isVisible()) {
      await select.click();
      await page.getByRole('option').first().click();
    }

    await page.getByTestId('cash-open').click();
    await page.getByTestId('open-float').locator('input').fill('50000');
    await page.getByTestId('open-submit').click();
    await expect(page.getByTestId('cash-status')).toContainText('Abierta', { timeout: 15_000 });
    await expect(page.getByTestId('summary-opening')).toContainText('50.000');

    await page.getByTestId('movement-new-out').click();
    await page.getByTestId('movement-reason').click();
    await page.getByRole('option', { name: 'Pago a proveedor' }).click();
    await page.getByTestId('movement-amount').locator('input').fill('10000');
    await page.getByTestId('movement-submit').click();
    await expect(page.locator('[data-testid^="movement-row-"]')).toHaveCount(1, {
      timeout: 15_000,
    });
    await expect(page.getByTestId('summary-expected')).toContainText('40.000');

    await page.getByTestId('cash-close').click();
    await page.getByTestId('closing-start').click();
    await page.getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.getByTestId('closing-step-2')).toHaveClass(/active/, { timeout: 15_000 });

    // Count mode is the default; switch to a direct total and declare 35.000.
    await page.getByText('Monto total', { exact: true }).click();
    await page.getByTestId('closing-counted').locator('input').fill('35000');
    await page.getByTestId('closing-declare').click();
    await expect(page.getByTestId('closing-difference')).toContainText('5.000', {
      timeout: 15_000,
    });
    await expect(page.getByTestId('closing-difference-kind')).toContainText('Faltante');
    await expect(page.getByTestId('closing-approval-warning')).toBeVisible();

    await page.getByTestId('closing-note').fill('Faltante por error de conteo');
    await page.getByTestId('closing-confirm').click();

    await expect(page).toHaveURL(/\/cash\/sessions\/[0-9a-f-]{36}\/z-report$/, { timeout: 15_000 });
    await expect(page.getByTestId('z-report')).toBeVisible();
    await expect(page.getByTestId('z-expected')).toContainText('40.000');
    await expect(page.getByTestId('z-counted')).toContainText('35.000');
    await expect(page.getByTestId('z-difference')).toContainText('5.000');
  });
});
