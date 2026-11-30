// SPDX-License-Identifier: AGPL-3.0-or-later
import { Page, expect, test } from '@playwright/test';

/**
 * Runs after `setup-and-login.spec.ts`. Creates a product, loads 10 units through the initial-stock CSV import,
 * posts a -2 adjustment with the DAMAGE reason (seeded by the Inventory migration) and verifies on_hand = 8 and the
 * ADJUSTMENT_OUT movement with balance_after 8. Also checks that an adjustment without a reason is blocked.
 */
const ADMIN = { username: 'admin', password: 'Str0ng-Passw0rd-2026!' };
const run = Date.now().toString(36);
const PRODUCT = { name: `Stock E2E ${run}`, sku: `INV-${run}` };

async function signIn(page: Page): Promise<void> {
  await page.goto('/auth/login');
  await page.locator('#username').fill(ADMIN.username);
  await page.locator('#password').fill(ADMIN.password);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

async function addLine(page: Page, sku: string): Promise<void> {
  await page.getByTestId('variant-picker').locator('input').fill(sku);
  await page.getByRole('option', { name: new RegExp(sku) }).click();
}

test.describe('inventory: adjustments and kardex', () => {
  test('adjustment of -2 with reason DAMAGE leaves 8 on hand and an ADJUSTMENT_OUT movement', async ({
    page,
  }) => {
    await signIn(page);

    await page.goto('/catalog/products/new');
    await page.getByTestId('product-name').fill(PRODUCT.name);
    await page.getByTestId('product-sku').fill(PRODUCT.sku);
    await page.getByTestId('product-price').locator('input').fill('3500');
    await page.getByTestId('product-save').click();
    await expect(page).toHaveURL(/\/catalog\/products\/[0-9a-f-]{36}$/, { timeout: 15_000 });

    await page.goto('/inventory/initial-stock');
    await page.getByTestId('initial-file').setInputFiles({
      name: 'initial.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(`sku,quantity,unit_cost\n${PRODUCT.sku},10,1000\n`),
    });
    await page.getByTestId('initial-upload').click();
    await expect(page.getByTestId('initial-result')).toBeVisible({ timeout: 15_000 });

    await page.goto('/inventory/adjustments/new');
    await page.getByTestId('adj-reason').click();
    await page.getByRole('option', { name: 'Daño' }).click();
    await addLine(page, PRODUCT.sku);
    await page.getByTestId('adj-sign-0').getByText('-', { exact: true }).click();
    await page.getByTestId('adj-qty-0').fill('2');
    await page.getByTestId('adj-publish').click();
    await expect(page).toHaveURL(/\/inventory\/adjustments\/[0-9a-f-]{36}$/, { timeout: 15_000 });

    await page.goto('/inventory/stock');
    await page.getByTestId('stock-search').fill(PRODUCT.sku);
    await expect(page.getByTestId(`stock-onhand-${PRODUCT.sku}`)).toContainText('8', {
      timeout: 15_000,
    });
    await page.getByTestId(`stock-movements-${PRODUCT.sku}`).click();
    const row = page.getByTestId('movement-row-ADJUSTMENT_OUT');
    await expect(row).toBeVisible();
    await expect(row.getByTestId('movement-quantity')).toContainText('2');
    await expect(row.getByTestId('movement-balance')).toContainText('8');
  });

  test('an adjustment without a reason is blocked', async ({ page }) => {
    await signIn(page);
    await page.goto('/inventory/adjustments/new');
    await addLine(page, PRODUCT.sku);
    await page.getByTestId('adj-qty-0').fill('1');
    await page.getByTestId('adj-publish').click();
    await expect(page.getByTestId('adj-reason-error')).toBeVisible();
    await expect(page).toHaveURL(/\/inventory\/adjustments\/new$/);
  });
});
