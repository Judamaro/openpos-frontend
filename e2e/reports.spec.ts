// SPDX-License-Identifier: AGPL-3.0-or-later
import { BrowserContext, Page, expect, test } from '@playwright/test';
import {
  ADMIN,
  Device,
  ROLE_CASHIER,
  adminToken,
  cashierSession,
  completeSale,
  createProduct,
  createUser,
  pairTerminal,
  signIn,
  uniquePin,
  closeOwnSession,
} from './helpers';

/**
 * Runs after `setup-and-login.spec.ts`. Through the API: a paired terminal, a cashier, a product, an open cash
 * session and one cash sale. Then, in the UI:
 *  1. the administrator's dashboard shows KPIs that include that sale (the dashboard reads today live; the backend
 *     caches it for 60 s, so the test refreshes until the sale shows);
 *  2. the sales report runs with its filters, shows the totals row and exports a CSV file (a download);
 *  3. a cashier cannot open the reports (redirected, no access message).
 */
test.describe.configure({ mode: 'serial' });

const run = Date.now().toString(36);
const CASHIER = {
  username: `rep.cajero.${run}`,
  password: 'Un-Cajero-Seguro-2026!',
  pin: uniquePin(),
};
const SKU = `REP-${run}`.toUpperCase();

let device: Device;
let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser, request }) => {
  const admin = await adminToken(request);
  device = await pairTerminal(request, admin, `E2E Reportes ${run}`);
  await createUser(request, admin, { ...CASHIER, role: ROLE_CASHIER });
  await createProduct(request, admin, `Producto reportes ${run}`, SKU, 8000);
  const cashierToken = await cashierSession(request, device, CASHIER);
  await completeSale(request, cashierToken, device, SKU);
  // Free the register for the next spec's cashier (the reports read the completed sale, not the session).
  await closeOwnSession(request, device, cashierToken);

  context = await browser.newContext({ locale: 'es-CO' });
  await context.addInitScript((d) => {
    localStorage.setItem('openpos.device', JSON.stringify(d));
  }, device);
  page = await context.newPage();
});

test.afterAll(async () => context?.close());

test.describe('dashboard and reports', () => {
  test('admin dashboard shows KPIs that include the sale', async () => {
    // The backend caches the dashboard for 60 s (an earlier spec may have warmed it), so poll past that.
    test.setTimeout(120_000);
    await signIn(page, ADMIN, /\/dashboard$/);
    await expect(page.getByTestId('dash-kpis')).toBeVisible({ timeout: 15_000 });
    await expect(async () => {
      await page.getByTestId('dash-refresh').click();
      const count = await page.getByTestId('kpi-sales-count').locator('.kpi__value').innerText();
      expect(Number(count.replace(/\D/g, ''))).toBeGreaterThanOrEqual(1);
    }).toPass({ timeout: 90_000, intervals: [2_000, 5_000, 10_000] });
    await expect(page.getByTestId('kpi-net-sales-value')).toContainText('$');
    await expect(page.getByTestId('kpi-comparison')).toBeVisible();

    // Another period reloads the data.
    await page.getByTestId('dash-period-7d').click();
    await expect(page.getByTestId('dash-kpis')).toBeVisible();
  });

  test('sales report: filter, totals and CSV export download', async () => {
    await page.goto('/reports/sales');
    await expect(page.getByTestId('report-result')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('report-totals')).toBeVisible();

    // A range over 366 days is rejected client-side: the run button is disabled, so it is not clicked.
    await page.getByTestId('report-filters-toggle').click(); // the filters start collapsed
    await page.getByTestId('report-from').fill('2020-01-01');
    await expect(page.getByTestId('report-form-error')).toBeVisible();
    await expect(page.getByTestId('report-run').locator('button')).toBeDisabled();

    // Back to a valid range and run the report again.
    const today = new Date().toISOString().slice(0, 10);
    await page.getByTestId('report-from').fill(`${today.slice(0, 4)}-01-01`);
    await expect(page.getByTestId('report-run').locator('button')).toBeEnabled();
    await page.getByTestId('report-run').click();
    await expect(page.getByTestId('report-totals')).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.getByTestId('export-csv').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.csv$/);
  });

  test('a cashier cannot open the reports', async ({ browser }) => {
    const ctx = await browser.newContext({ locale: 'es-CO' });
    await ctx.addInitScript((d) => {
      localStorage.setItem('openpos.device', JSON.stringify(d));
    }, device);
    const cashierPage = await ctx.newPage();
    await signIn(cashierPage, CASHIER, /\/pos$/);
    await cashierPage.goto('/reports/sales');
    await expect(cashierPage).toHaveURL(/\/dashboard$/);
    await expect(cashierPage.getByText('No tienes acceso al panel de inicio.')).toBeVisible();
    await ctx.close();
  });
});
