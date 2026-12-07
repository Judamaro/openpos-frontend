// SPDX-License-Identifier: AGPL-3.0-or-later
import { Page, expect, test } from '@playwright/test';
import { ADMIN, adminToken, api, uuid7 } from './helpers';

/**
 * Runs after `setup-and-login.spec.ts`. With a stock-tracked product and an active supplier created through the API,
 * orders 5 units at 1000 in the UI, approves the order, receives 3 of them and posts the receipt: the order ends
 * PARTIALLY_RECEIVED with 2 pending.
 */
const run = Date.now().toString(36);
const PRODUCT = { name: `Purchase E2E ${run}`, sku: `PUR-${run}` };
const SUPPLIER = `Supplier E2E ${run}`;

async function signIn(page: Page): Promise<void> {
  await page.goto('/auth/login');
  await page.locator('#username').fill(ADMIN.username);
  await page.locator('#password').fill(ADMIN.password);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

async function accept(page: Page, label: string): Promise<void> {
  await page.locator('.p-confirmdialog').getByRole('button', { name: label }).click();
}

test.describe('purchasing: orders and goods receipts', () => {
  test('an approved order receives part of its goods', async ({ page, request }) => {
    const token = await adminToken(request);
    await api(request, 'post', '/products', token, {
      id: uuid7(),
      name: PRODUCT.name,
      track_stock: true,
      sell_by: 'UNIT',
      uom: 'unit',
      allow_zero_price: false,
      allow_negative_stock: false,
      no_discount: false,
      variant: { sku: PRODUCT.sku, price: '3500.0000' },
    });
    await api(request, 'post', '/suppliers', token, { name: SUPPLIER });

    await signIn(page);
    await page.goto('/purchasing/orders/new');
    await page.getByTestId('po-supplier').click();
    await page.getByRole('option', { name: SUPPLIER }).click();
    await page.getByTestId('variant-picker').locator('input').fill(PRODUCT.sku);
    await page.getByRole('option', { name: new RegExp(PRODUCT.sku) }).click();
    await page.getByTestId(`purchase-qty-${PRODUCT.sku}`).fill('5');
    await page.getByTestId(`purchase-cost-${PRODUCT.sku}`).fill('1000');
    await page.getByTestId('po-save').click();
    await expect(page).toHaveURL(/\/purchasing\/orders\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    const orderUrl = page.url();
    await expect(page.getByTestId('po-status')).toContainText('Borrador');

    await page.getByTestId('po-approve').click();
    await accept(page, 'Aprobar');
    await expect(page.getByTestId('po-status')).toContainText('Aprobada', { timeout: 15_000 });

    await page.getByTestId('po-receive').click();
    await page.getByTestId('po-receive-invoice').fill(`FV-${run}`);
    await page.getByTestId('po-receive-start').click();
    await expect(page).toHaveURL(/\/purchasing\/receipts\/[0-9a-f-]{36}$/, { timeout: 15_000 });

    // Everything pending (5) is proposed; only 3 arrived.
    await expect(page.getByTestId(`purchase-qty-${PRODUCT.sku}`)).toHaveValue('5');
    await page.getByTestId(`purchase-qty-${PRODUCT.sku}`).fill('3');
    await expect(page.getByTestId('gr-post').locator('button')).toBeDisabled();
    await page.getByTestId('gr-save-lines').click();
    await expect(page.getByTestId('gr-post').locator('button')).toBeEnabled({ timeout: 15_000 });
    await page.getByTestId('gr-post').click();
    await accept(page, 'Contabilizar');
    await expect(page.getByTestId('gr-status')).toContainText('Contabilizada', { timeout: 15_000 });

    await page.goto(orderUrl);
    await expect(page.getByTestId('po-status')).toContainText('Recibida parcialmente', {
      timeout: 15_000,
    });
    await expect(page.getByTestId(`po-line-received-${PRODUCT.sku}`)).toHaveText('3');
    await expect(page.getByTestId(`po-line-pending-${PRODUCT.sku}`)).toHaveText('2');
  });
});
