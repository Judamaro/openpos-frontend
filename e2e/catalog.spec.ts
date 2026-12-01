// SPDX-License-Identifier: AGPL-3.0-or-later
import { Page, expect, test } from '@playwright/test';

/**
 * Runs after `setup-and-login.spec.ts` (Playwright project dependency): the administrator exists.
 * Creates a product with a valid EAN-13, then tries to create a second one with the same barcode and expects
 * the backend's BARCODE_TAKEN error to appear on the barcode row, naming the SKU that owns it.
 */
const ADMIN = { username: 'admin', password: 'Str0ng-Passw0rd-2026!' };
const EAN13 = '7702004003508';
const run = Date.now().toString(36);
const FIRST = { name: `Gaseosa E2E ${run}`, sku: `E2E-${run}-A` };
const SECOND = { name: `Gaseosa duplicada ${run}`, sku: `E2E-${run}-B` };

async function signIn(page: Page): Promise<void> {
  await page.goto('/auth/login');
  await page.locator('#username').fill(ADMIN.username);
  await page.locator('#password').fill(ADMIN.password);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

async function fillProduct(
  page: Page,
  p: { name: string; sku: string },
  barcode: string,
): Promise<void> {
  await page.goto('/catalog/products/new');
  await page.getByTestId('product-name').fill(p.name);
  await page.getByTestId('product-sku').fill(p.sku);
  await page.getByTestId('product-price').locator('input').fill('3500');
  await page.getByTestId('barcode-add').click();
  await page.getByTestId('barcode-code-0').fill(barcode);
  await page.getByTestId('product-save').click();
}

test.describe('catalog: products and barcodes', () => {
  test('creates a product with a valid EAN-13 and rejects a duplicate barcode (BARCODE_TAKEN)', async ({
    page,
  }) => {
    await signIn(page);

    await fillProduct(page, FIRST, EAN13);
    await expect(page).toHaveURL(/\/catalog\/products\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    await expect(page.getByTestId('price-card')).toBeVisible();

    await fillProduct(page, SECOND, EAN13);
    const err = page.getByTestId('barcode-error-0');
    await expect(err).toBeVisible({ timeout: 15_000 });
    await expect(err).toContainText(FIRST.sku);
    await expect(page).toHaveURL(/\/catalog\/products\/new$/);
  });

  test('a barcode with a wrong check digit is blocked on the client', async ({ page }) => {
    await signIn(page);
    await page.goto('/catalog/products/new');
    await page.getByTestId('product-name').fill(`Checksum ${run}`);
    await page.getByTestId('product-price').locator('input').fill('1000');
    await page.getByTestId('barcode-add').click();
    await page.getByTestId('barcode-code-0').fill('7702004003509');
    await page.getByTestId('product-save').click();
    await expect(page.getByTestId('barcode-error-0')).toBeVisible();
    await expect(page).toHaveURL(/\/catalog\/products\/new$/);
  });
});
