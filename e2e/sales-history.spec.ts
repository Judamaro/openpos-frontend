// SPDX-License-Identifier: AGPL-3.0-or-later
import { BrowserContext, Page, expect, test } from '@playwright/test';
import {
  CompletedSale,
  Device,
  ROLE_CASHIER,
  ROLE_SUPERVISOR,
  adminToken,
  cashierSession,
  completeSale,
  createProduct,
  createUser,
  pairTerminal,
  rawApi,
  signIn,
  uuid7,
  uniquePin,
  closeOwnSession,
} from './helpers';

/**
 * Runs after `setup-and-login.spec.ts`. Through the API: a paired terminal, a cashier (no `sales.void`, no
 * `sales.receipt.reprint`) and a supervisor with a PIN, a product, an open cash session and two cash sales (A, then B).
 * Signed in as the cashier:
 *  1. the sales search finds sale B by its ticket number;
 *  2. B is the last sale of the open session, so the cashier may reprint it: the dialog shows COPIA;
 *  3. voiding A asks for a supervisor override and leaves it VOIDED with the ANULADA receipt;
 *  4. the override token of that void (single use) is replayed on B through the API: 401 OVERRIDE_INVALID.
 */
test.describe.configure({ mode: 'serial' });

const run = Date.now().toString(36);
const CASHIER = {
  username: `ven.cajero.${run}`,
  password: 'Un-Cajero-Seguro-2026!',
  pin: uniquePin(),
};
const SUPERVISOR = {
  username: `ven.sup.${run}`,
  password: 'Un-Super-Seguro-2026!',
  pin: uniquePin(),
};
const SKU = `VEN-${run}`.toUpperCase();

let device: Device;
let cashierToken: string;
let saleA: CompletedSale;
let saleB: CompletedSale;
let context: BrowserContext;
let page: Page;
let usedOverrideToken: string | null = null;

test.beforeAll(async ({ browser, request }) => {
  const admin = await adminToken(request);
  device = await pairTerminal(request, admin, `E2E Ventas ${run}`);
  await createUser(request, admin, { ...CASHIER, role: ROLE_CASHIER });
  await createUser(request, admin, { ...SUPERVISOR, role: ROLE_SUPERVISOR });
  await createProduct(request, admin, `Producto ventas ${run}`, SKU, 5000);
  cashierToken = await cashierSession(request, device, CASHIER);
  saleA = await completeSale(request, cashierToken, device, SKU);
  saleB = await completeSale(request, cashierToken, device, SKU);

  context = await browser.newContext({ locale: 'es-CO' });
  await context.addInitScript((d) => {
    localStorage.setItem('openpos.device', JSON.stringify(d));
  }, device);
  page = await context.newPage();
  page.on('request', (req) => {
    const token = req.headers()['x-override-token'];
    if (token && req.url().endsWith('/void')) usedOverrideToken = token;
  });
  await signIn(page, CASHIER, /\/pos$/);
});

test.afterAll(async ({ request }) => {
  await context?.close();
  if (cashierToken) await closeOwnSession(request, device, cashierToken);
});

test.describe('sales history', () => {
  test('search by ticket number finds the sale', async () => {
    await page.goto('/sales');
    await page.getByTestId('filter-ticket').fill(saleB.ticket_number);
    await page.getByTestId('sales-search').click();
    const row = page.getByTestId(`sale-row-${saleB.ticket_number}`);
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('sales-table').locator('tbody tr')).toHaveCount(1);
    await row.getByTestId('sale-link').click();
    await expect(page).toHaveURL(new RegExp(`/sales/${saleB.id}$`));
    await expect(page.getByTestId('sale-receipt-preview').getByTestId('receipt-ticket')).toHaveText(
      saleB.ticket_number,
      { timeout: 15_000 },
    );
  });

  test('reprint of the last sale shows the COPIA receipt', async () => {
    await page.goto(`/sales/${saleB.id}`);
    await expect(page.getByTestId('sale-reprint').locator('button')).toBeEnabled({
      timeout: 15_000,
    });
    await page.getByTestId('sale-reprint').click();
    const dialog = page.getByTestId('reprint-dialog').getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByTestId('receipt-copy')).toContainText('COPIA');
    await expect(page.getByTestId('sale-reprint-count')).toHaveText('1', { timeout: 15_000 });
  });

  test('a cashier voids a sale with a supervisor override: VOIDED and ANULADA', async () => {
    await page.goto(`/sales/${saleA.id}`);
    await page.getByTestId('sale-void').click();
    await expect(page.getByTestId('void-dialog').getByRole('dialog')).toBeVisible();

    await page.getByTestId('void-reason').click();
    await page.getByRole('option').first().click();
    await page.getByTestId('void-submit').click();

    // The cashier lacks sales.void: the API answers 403 FORBIDDEN and the supervisor dialog opens.
    await expect(page.getByTestId('override-username')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('override-username').fill(SUPERVISOR.username);
    await page.getByTestId('override-pin').fill(SUPERVISOR.pin);
    await page.getByTestId('override-submit').click();

    await expect(page.getByTestId('sale-voided-msg')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('sale-void-info')).toBeVisible();
    await expect(
      page.getByTestId('sale-receipt-preview').getByTestId('receipt-voided'),
    ).toContainText('ANULADA', { timeout: 15_000 });
    expect(usedOverrideToken, 'the retry carried X-Override-Token').toBeTruthy();
  });

  test('reusing the same override token on another void fails with OVERRIDE_INVALID (401)', async ({
    request,
  }) => {
    const res = await rawApi(
      request,
      `/sales/${saleB.id}/void`,
      cashierToken,
      { reason_code: 'OTHER' },
      {
        'X-Device-Token': device.device_token,
        'X-Override-Token': usedOverrideToken as string,
        'Idempotency-Key': uuid7(),
      },
    );
    expect(res.status()).toBe(401);
    expect((await res.json()).code).toBe('OVERRIDE_INVALID');
  });
});
