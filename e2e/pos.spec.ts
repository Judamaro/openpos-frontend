// SPDX-License-Identifier: AGPL-3.0-or-later
import AxeBuilder from '@axe-core/playwright';
import { APIRequestContext, BrowserContext, Page, expect, test } from '@playwright/test';
import { closeOwnSession, uniquePin } from './helpers';

/**
 * Runs after `setup-and-login.spec.ts`. Prerequisites are created through the API in `beforeAll`: this browser is paired
 * as a terminal, a product with an EAN-13 and a cashier (5 % discount limit) and a supervisor (PIN) exist, and the cash
 * session of the register is open. Then, signed in as the cashier:
 *  1. scanning the barcode twice (keyboard burst + Enter, focus outside any input) leaves ONE line with quantity 2;
 *  2. a cash payment with a bigger bill shows the change and completes the sale (ticket on screen);
 *  3. a 20 % discount (above the cashier's limit) asks for a supervisor override and is then applied;
 *  4. a sale on layaway takes a deposit, and a later payment from the branch's layaway list completes it (PAG-03).
 */
test.describe.configure({ mode: 'serial' });

const ADMIN = { username: 'admin', password: 'Str0ng-Passw0rd-2026!' };
const run = Date.now().toString(36);
const CASHIER = {
  username: `pos.cajero.${run}`,
  password: 'Un-Cajero-Seguro-2026!',
  pin: uniquePin(),
};
const SUPERVISOR = {
  username: `pos.sup.${run}`,
  password: 'Un-Super-Seguro-2026!',
  pin: uniquePin(),
};
const ROLE_CASHIER = '01990000-0000-7000-8000-000000000003';
const ROLE_SUPERVISOR = '01990000-0000-7000-8000-000000000002';
const SKU = `POS-${run}`.toUpperCase();
/** An identified customer for the layaway (PAG-03): Consumidor final cannot hold one. */
const CUSTOMER = `Cliente Separado ${run}`;
const PRICE = 5000;

/** EAN-13 from 12 digits (adds the GS1 check digit). */
function ean13(body12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(body12[11 - i]) * (i % 2 === 0 ? 3 : 1);
  return body12 + ((10 - (sum % 10)) % 10);
}
/** Luhn check (card-number checksum): the backend's PAN filter used to reject such barcodes on sale lines. */
function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}
/** A unique EAN-13 that is also Luhn-valid, so the scan below is a regression test for that filter. */
const BARCODE = (() => {
  const base = Number(String(Date.now()).slice(-7));
  for (let n = 0; ; n++) {
    const code = ean13(`77020${String((base + n) % 10_000_000).padStart(7, '0')}`);
    if (luhnValid(code)) return code;
  }
})();

/** Minimal UUID v7 (the API requires v7 for client-generated ids). */
function uuid7(): string {
  const hex = (n: number, len: number) => n.toString(16).padStart(len, '0');
  const ts = hex(Date.now(), 12);
  const rnd = () => Math.floor(Math.random() * 0x10000);
  return `${ts.slice(0, 8)}-${ts.slice(8)}-7${hex(rnd() & 0xfff, 3)}-${hex(0x8000 | (rnd() & 0x3fff), 4)}-${hex(rnd(), 4)}${hex(rnd(), 4)}${hex(rnd(), 4)}`;
}

interface Ready {
  device: { device_token: string; terminal_id: string; register_id: string; branch_id: string };
}

async function api<T>(
  request: APIRequestContext,
  method: 'get' | 'post',
  path: string,
  token: string | null,
  data?: unknown,
  extra: Record<string, string> = {},
): Promise<T> {
  const res = await request[method](`/api/v1${path}`, {
    data,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra },
  });
  expect(res.ok(), `${method} ${path} -> ${res.status()} ${await res.text()}`).toBeTruthy();
  return (res.status() === 204 ? null : await res.json()) as T;
}

let ready: Ready;
let cashier: { access_token: string } | undefined;
let context: BrowserContext;
let page: Page;

async function signInAsCashier(p: Page): Promise<void> {
  await p.goto('/auth/login');
  await p.locator('#username').fill(CASHIER.username);
  await p.locator('#password').fill(CASHIER.password);
  await p.getByTestId('login-submit').click();
  await expect(p).toHaveURL(/\/pos$/, { timeout: 30_000 });
  await expect(p.getByTestId('pos-search')).toBeVisible({ timeout: 15_000 });
}

async function scan(p: Page, code: string): Promise<void> {
  // A scanner is a very fast keyboard that ends with Enter; focus is not in any input.
  await p.locator('body').click({ position: { x: 1, y: 1 } });
  await p.keyboard.type(code, { delay: 2 });
  await p.keyboard.press('Enter');
}

test.beforeAll(async ({ browser, request }) => {
  const admin = await api<{ access_token: string }>(request, 'post', '/auth/login', null, {
    username: ADMIN.username,
    password: ADMIN.password,
  });
  const adminToken = admin.access_token;

  const registers = await api<{ data: { id: string; branch_id: string }[] }>(
    request,
    'get',
    '/registers',
    adminToken,
  );
  const register = registers.data[0];
  const code = await api<{ code: string }>(
    request,
    'post',
    `/registers/${register.id}/pairing-codes`,
    adminToken,
  );
  const paired = await api<{ terminal_id: string; device_token: string }>(
    request,
    'post',
    '/terminals/pair',
    null,
    { code: code.code, name: `E2E POS ${run}`, platform: 'web' },
  );
  ready = {
    device: {
      device_token: paired.device_token,
      terminal_id: paired.terminal_id,
      register_id: register.id,
      branch_id: register.branch_id,
    },
  };

  for (const [u, role, pin, password] of [
    [CASHIER.username, ROLE_CASHIER, CASHIER.pin, CASHIER.password],
    [SUPERVISOR.username, ROLE_SUPERVISOR, SUPERVISOR.pin, SUPERVISOR.password],
  ] as const) {
    await api(request, 'post', '/users', adminToken, {
      username: u,
      full_name: u,
      password,
      pin,
      must_change_password: false,
      roles: [{ role_id: role, branch_id: null }],
    });
  }

  await api(request, 'post', '/products', adminToken, {
    id: uuid7(),
    name: `Producto POS ${run}`,
    track_stock: false,
    sell_by: 'UNIT',
    uom: 'unit',
    allow_zero_price: false,
    allow_negative_stock: false,
    no_discount: false,
    variant: {
      sku: SKU,
      price: `${PRICE}.0000`,
      barcodes: [{ code: BARCODE, symbology: 'EAN13' }],
    },
  });

  await api(request, 'post', '/customers', adminToken, {
    id: uuid7(),
    full_name: CUSTOMER,
    document_type: 'CC',
    document_number: String(Date.now()).slice(-10),
  });

  // Open the register's cash session as the cashier on the paired terminal (reuse one that is already open).
  cashier = await api<{ access_token: string }>(
    request,
    'post',
    '/auth/login',
    null,
    { username: CASHIER.username, password: CASHIER.password },
    { 'X-Device-Token': paired.device_token },
  );
  const current = await request.get(`/api/v1/registers/${register.id}/current-session`, {
    headers: { Authorization: `Bearer ${cashier.access_token}` },
  });
  const open = current.ok() && (await current.json()).status === 'OPEN';
  if (!open) {
    await api(
      request,
      'post',
      '/cash-sessions',
      cashier.access_token,
      { id: uuid7(), register_id: register.id, opening_float: '100000.0000', note: 'E2E float' },
      { 'Idempotency-Key': uuid7(), 'X-Device-Token': paired.device_token },
    );
  }

  context = await browser.newContext({ locale: 'es-CO' });
  await context.addInitScript((device) => {
    localStorage.setItem('openpos.device', JSON.stringify(device));
  }, ready.device);
  page = await context.newPage();
  await signInAsCashier(page);
});

test.afterAll(async ({ request }) => {
  await context?.close();
  if (cashier && ready) await closeOwnSession(request, ready.device, cashier.access_token);
});

test.describe('pos', () => {
  test('scanning the same barcode twice keeps ONE line with quantity 2', async () => {
    await scan(page, BARCODE);
    const line = page.getByTestId(`cart-line-${SKU}`);
    await expect(line).toBeVisible({ timeout: 15_000 });
    await expect(line.getByTestId('line-qty')).toHaveText('1');

    await scan(page, BARCODE);
    await expect(line.getByTestId('line-qty')).toHaveText('2', { timeout: 15_000 });
    await expect(page.getByTestId('cart-lines').locator('li')).toHaveCount(1);
    await expect(page.getByTestId('total-total')).toContainText('10.000');
  });

  test('a scanned SKU with a hyphen adds the product: its hyphen is not the "-" shortcut', async () => {
    const line = page.getByTestId(`cart-line-${SKU}`);
    await scan(page, SKU);
    await expect(line.getByTestId('line-qty')).toHaveText('3', { timeout: 15_000 });

    // On its own, "-" still takes one unit off the selected line.
    await page.keyboard.press('-');
    await expect(line.getByTestId('line-qty')).toHaveText('2', { timeout: 15_000 });
  });

  test('sells with the keyboard alone: SKU + Enter, + and -, F12 + amount + Enter', async () => {
    const line = page.getByTestId(`cart-line-${SKU}`);
    const search = page.getByTestId('pos-search');
    await expect(search).toBeFocused();
    await page.keyboard.press('+');
    await expect(line.getByTestId('line-qty')).toHaveText('3', { timeout: 15_000 });
    await expect(search).toHaveValue('');
    await page.keyboard.type(SKU, { delay: 70 });
    await page.keyboard.press('Enter');
    await expect(line.getByTestId('line-qty')).toHaveText('4', { timeout: 15_000 });
    await expect(search).toBeFocused();

    // F2 and F12 in a row: the search box must not take the focus back from the checkout.
    await page.keyboard.press('F2');
    await page.keyboard.press('F12');
    const amount = page.getByTestId('checkout-amount-0').locator('input');
    await expect(amount).toBeFocused();
    await page.keyboard.type('50000', { delay: 70 });
    await expect(page.getByTestId('checkout-change')).toContainText('30.000');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('receipt-change-big')).toContainText('30.000', {
      timeout: 20_000,
    });
    await page.getByTestId('receipt-new-sale').click();
    await expect(search).toBeFocused();

    // Back to two units on one line for the next tests.
    await scan(page, BARCODE);
    await scan(page, BARCODE);
    await expect(line.getByTestId('line-qty')).toHaveText('2', { timeout: 15_000 });
  });

  test('every dialog of the page names its close button', async () => {
    for (const opener of ['cart-customer', 'pos-split', 'pos-park', 'pos-parked', 'pos-layaways']) {
      await page.getByTestId(opener).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).first().waitFor();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });

  test('? lists the shortcuts, and a stray Enter does not discard the sale', async () => {
    await page.getByTestId('pos-search').focus();
    await page.keyboard.press('?');
    const help = page.getByTestId('shortcuts-dialog').getByRole('dialog');
    await expect(help).toContainText('F12');
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);

    await page.getByTestId('pos-discard').click();
    await expect(page.getByRole('button', { name: 'Seguir vendiendo' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Seguir vendiendo' })).toHaveCount(0);
    await expect(page.getByTestId(`cart-line-${SKU}`)).toBeVisible();
  });

  test('on a phone the header fits and its actions are in a menu, with their names', async () => {
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 360, height: 800 });
    const menu = page.getByTestId('pos-menu').locator('button');
    await expect(menu).toBeInViewport({ ratio: 1 });
    await menu.click();
    await expect(page.getByRole('menuitem', { name: 'Caja' })).toBeInViewport({ ratio: 1 });
    await page.getByRole('menuitem', { name: 'Ventas en espera' }).click();
    await expect(page.getByTestId('parked-dialog').getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Splitting: every bill of every line is on screen, and so are the buttons.
    await menu.click();
    await page.getByRole('menuitem', { name: 'Dividir' }).click();
    await expect(page.getByTestId('split-qty-1').first()).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('split-submit')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.setViewportSize(desktop);
  });

  test('a removed line can be put back', async () => {
    const line = page.getByTestId(`cart-line-${SKU}`);
    await line.getByTestId('line-remove').click();
    await expect(page.getByTestId('cart-empty')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('pos-undo').click();
    await expect(line.getByTestId('line-qty')).toHaveText('2', { timeout: 15_000 });
  });

  test('a scan over the amount received neither changes it nor charges the sale', async () => {
    await page.getByTestId('pos-pay').click();
    const amount = page.getByTestId('checkout-amount-0').locator('input');
    await amount.click();
    await expect(amount).toHaveValue('10.000');
    await page.keyboard.type(BARCODE, { delay: 2 });
    await page.keyboard.press('Enter');
    await expect(page.getByText(BARCODE)).toBeVisible();
    await expect(amount).toHaveValue('10.000');
    await expect(page.getByTestId('checkout-confirm').locator('button')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('checkout-total')).toBeHidden();
  });

  test('changing the payment method keeps one payment and says in sight what is missing', async () => {
    await page.getByTestId('pos-pay').click();
    await expect(page.getByTestId('checkout-amount-0')).toBeVisible();
    const methods = page.getByTestId('checkout-dialog');
    await methods.getByRole('button', { name: 'Tarjeta datáfono' }).click();
    await methods.getByRole('button', { name: 'Transferencia' }).click();
    await expect(page.getByTestId('checkout-rows').locator('> li')).toHaveCount(1);
    await expect(page.getByTestId('checkout-issue')).toContainText('referencia');
    await expect(page.getByTestId('checkout-issue')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('checkout-confirm')).toBeInViewport({ ratio: 1 });
    await page.getByTestId('checkout-reference-0').fill('1234');
    await expect(page.getByTestId('checkout-issue')).toBeHidden();
    await expect(page.getByTestId('checkout-confirm').locator('button')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('checkout-total')).toBeHidden();
  });

  test('a scan without connection stays on screen until it is retried', async () => {
    const line = page.getByTestId(`cart-line-${SKU}`);
    await page.route('**/pos/lookup**', (r) => r.abort());
    await scan(page, BARCODE);
    await expect(page.getByTestId('pos-not-added')).toContainText(BARCODE);
    await page.unroute('**/pos/lookup**');
    await page.getByTestId('pos-not-added-retry').click();
    await expect(line.getByTestId('line-qty')).toHaveText('3', { timeout: 15_000 });
    await expect(page.getByTestId('pos-not-added')).toHaveCount(0);
    await line.getByTestId('line-dec').click();
    await expect(line.getByTestId('line-qty')).toHaveText('2', { timeout: 15_000 });
  });

  test('a barcode typed by hand adds the product; an unknown one stays to be corrected', async () => {
    const line = page.getByTestId(`cart-line-${SKU}`);
    const search = page.getByTestId('pos-search');
    await search.focus();
    await page.keyboard.type(BARCODE, { delay: 70 });
    await page.keyboard.press('Enter');
    await expect(line.getByTestId('line-qty')).toHaveText('3', { timeout: 15_000 });
    await expect(search).toHaveValue('');

    await page.keyboard.type('99887766', { delay: 70 });
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('pos-not-found')).toContainText('99887766');
    await expect(search).toHaveValue('99887766');
    await search.fill('');
  });

  test('the keyboard sets a quantity, removes the line, parks and swaps sales', async () => {
    const line = page.getByTestId(`cart-line-${SKU}`);
    await page.getByTestId('pos-search').focus();
    await page.keyboard.type('12', { delay: 70 });
    await page.keyboard.press('*');
    await expect(line.getByTestId('line-qty')).toHaveText('12', { timeout: 15_000 });
    await expect(page.getByTestId('pos-search')).toHaveValue('');
    await page.keyboard.press('Delete');
    await expect(page.getByTestId('cart-empty')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('pos-undo').click();
    await expect(line.getByTestId('line-qty')).toHaveText('12', { timeout: 15_000 });

    await page.keyboard.press('F6');
    await page.getByTestId('park-label').fill('Primera');
    await page.getByTestId('park-submit').click();
    await expect(page.getByTestId('cart-empty')).toBeVisible({ timeout: 15_000 });
    await scan(page, BARCODE);
    await expect(line.getByTestId('line-qty')).toHaveText('1', { timeout: 15_000 });

    // With a sale on screen: resuming the other one parks it.
    await page.keyboard.press('F7');
    await page.getByTestId('parked-row').filter({ hasText: 'Primera' }).getByRole('button').click();
    await expect(line.getByTestId('line-qty')).toHaveText('12', { timeout: 15_000 });
    await page.keyboard.press('F7');
    await page
      .getByTestId('parked-row')
      .filter({ hasText: 'Sin etiqueta' })
      .getByRole('button')
      .click();
    await expect(line.getByTestId('line-qty')).toHaveText('1', { timeout: 15_000 });
    // The one of 12 is not needed any more.
    await page.keyboard.press('F7');
    await page
      .getByTestId('parked-row')
      .filter({ hasText: 'Sin etiqueta' })
      .getByRole('button')
      .click();
    await expect(line.getByTestId('line-qty')).toHaveText('12', { timeout: 15_000 });
    await page.getByTestId('pos-discard').click();
    await page.getByRole('button', { name: 'Descartar venta' }).click();
    await expect(page.getByTestId('cart-empty')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('F7');
    await page.getByTestId('parked-row').getByRole('button').click();
    await expect(line.getByTestId('line-qty')).toHaveText('1', { timeout: 15_000 });
    await page.getByTestId('pos-search').focus();
    await page.keyboard.press('+');
    await expect(line.getByTestId('line-qty')).toHaveText('2', { timeout: 15_000 });
  });

  test('the checkout goes to the reference, and refuses a card number in it', async () => {
    await page.keyboard.press('F12');
    await page
      .getByTestId('checkout-dialog')
      .getByRole('button', { name: 'Transferencia' })
      .click();
    const reference = page.getByTestId('checkout-reference-0');
    await expect(reference).toBeFocused();
    await page.keyboard.type('4111111111111111', { delay: 70 });
    await expect(page.getByTestId('checkout-row-error-0')).toContainText('número de tarjeta');
    await expect(page.getByTestId('checkout-confirm').locator('button')).toBeDisabled();
    await page.getByTestId('checkout-amount-0').locator('input').focus();
    await page.keyboard.press('Enter');
    await expect(reference).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('checkout-total')).toBeHidden();
  });

  test('a customer search that fails is not "no customers"; a document needs its type', async () => {
    await page.keyboard.press('F4');
    await page.route('**/customers**', (r) => r.abort());
    await page.getByTestId('customer-search').fill('Cliente');
    await expect(page.getByTestId('customer-failed')).toBeVisible();
    await expect(page.getByTestId('customer-none')).toHaveCount(0);
    await page.unroute('**/customers**');
    await page.getByTestId('customer-retry').click();
    await expect(page.getByTestId('customer-results')).toContainText(CUSTOMER);

    // Reopened with the same text typed at once: the results are there again.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.keyboard.press('F4');
    await page.getByTestId('customer-search').fill('Cliente');
    await expect(page.getByTestId('customer-results')).toContainText(CUSTOMER);

    await page.getByTestId('customer-new').click();
    await expect(page.getByTestId('customer-name')).toBeFocused();
    await page.getByTestId('customer-doc').fill('123456');
    await page.getByTestId('customer-create').click();
    await expect(page.getByTestId('customer-dialog').getByRole('alert')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('the digits typed right after F8 are the discount, shown before it is applied', async () => {
    await page.keyboard.press('F8');
    await expect(page.getByTestId('discount-value').locator('input')).toBeFocused();
    await page.keyboard.type('5', { delay: 70 });
    await expect(page.getByTestId('discount-preview')).toContainText('9.500');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('the cart and the dialogs of a sale have no serious accessibility violations', async () => {
    const audit = async (name: string) => {
      // The root has an empty confirmation dialog while nothing is asked.
      const { violations } = await new AxeBuilder({ page })
        .exclude('app-root > p-confirmdialog')
        .analyze();
      const bad = violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      expect(bad.map((v) => `${name}: ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
    };
    const dialog = page.getByRole('dialog');
    await audit('cart');
    for (const key of ['F4', 'F8', 'F6', 'F7', 'F12', '?']) {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press(key);
      await expect(dialog).toBeVisible();
      await page.waitForTimeout(400); // its entrance: half-transparent text has no contrast to measure
      await audit(key);
      if (key === 'F4') {
        await page.getByTestId('customer-new').click();
        await audit('new customer');
      }
      if (key === 'F12') {
        await dialog.getByRole('button', { name: 'Tarjeta datáfono' }).click();
        await audit('card payment');
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
    await page.getByTestId('pos-discard').click();
    await expect(
      page.locator('.p-confirmdialog').getByRole('button', { name: 'Cerrar' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Seguir vendiendo' }).click();
    await expect(page.getByRole('button', { name: 'Seguir vendiendo' })).toHaveCount(0);
  });

  test('a charge without an answer says that confirming again does not charge twice', async () => {
    await page.route('**/complete', (r) => r.abort());
    await page.keyboard.press('F12');
    await page.getByTestId('checkout-confirm').click();
    await expect(page.getByTestId('checkout-error')).toContainText('no se cobrará dos veces');
    await page.unroute('**/complete');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('checkout-total')).toBeHidden();
  });

  test('cash sale with change: 20.000 received for 10.000 gives 10.000 back', async () => {
    await expect(page.getByTestId('pos-pay').locator('button')).toBeEnabled();
    await page.getByTestId('pos-pay').click();
    await expect(page.getByTestId('checkout-total')).toBeVisible();
    await expect(page.getByTestId('checkout-total')).toContainText('10.000');

    // The cash row is pre-filled with the exact amount; the customer hands over 20.000.
    await page.getByTestId('checkout-amount-0').locator('input').fill('20000');
    await expect(page.getByTestId('checkout-change')).toContainText('10.000');
    await expect(page.getByTestId('checkout-remaining')).toHaveCount(0);

    await expect(page.getByTestId('checkout-confirm').locator('button')).toBeEnabled();
    await page.getByTestId('checkout-confirm').click();
    await expect(page.getByTestId('receipt-change-big')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('receipt-change-big')).toContainText('10.000');
    await expect(page.getByTestId('receipt-ticket')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('receipt-total')).toContainText('10.000');

    // Enter goes on with the next customer.
    await expect(page.getByTestId('receipt-new-sale').locator('button')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('receipt-new-sale')).toBeHidden();
    await expect(page.getByTestId('cart-empty')).toBeVisible();
  });

  test('a discount above the cashier limit asks for a supervisor override', async () => {
    await scan(page, BARCODE);
    const line = page.getByTestId(`cart-line-${SKU}`);
    await expect(line).toBeVisible({ timeout: 15_000 });

    await line.getByTestId('line-discount').click();
    await expect(page.getByTestId('discount-value')).toBeVisible();
    await expect(page.getByTestId('discount-missing')).toContainText('porcentaje');
    await page.getByTestId('discount-value').locator('input').fill('20');
    await page.getByTestId('discount-reason').click();
    await page.getByRole('option').first().click();
    await expect(page.getByTestId('discount-submit').locator('button')).toBeEnabled();
    await page.getByTestId('discount-submit').click();

    // 20 % > 5 %: the API answers DISCOUNT_LIMIT_EXCEEDED and the supervisor dialog opens.
    await expect(page.getByTestId('override-username')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('override-action')).toHaveText(
      'Aplicar un descuento por encima del límite',
    );
    await expect(page.getByTestId('override-detail')).toContainText('20 %');
    await page.getByTestId('override-username').fill(SUPERVISOR.username);
    await page.getByTestId('override-pin').fill(SUPERVISOR.pin);
    await page.getByTestId('override-submit').click();

    await expect(page.getByTestId('discount-value')).toBeHidden({ timeout: 15_000 });
    // The figures add up as people read them: 5.000 - 1.000 = 4.000.
    await expect(page.getByTestId('total-subtotal')).toContainText('5.000');
    await expect(page.getByTestId('total-discount')).toContainText('1.000');
    await expect(page.getByTestId('total-total')).toContainText('4.000');
  });

  test('parks the sale with a label and resumes it from the parked list (POS-02)', async () => {
    const label = `Mesa ${run}`;
    await expect(page.getByTestId(`cart-line-${SKU}`)).toBeVisible();
    await page.getByTestId('pos-park').click();
    await page.getByTestId('park-label').fill(label);
    await page.getByTestId('park-submit').click();
    await expect(page.getByTestId('park-dialog')).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId('cart-empty')).toBeVisible();

    await expect(page.getByTestId('pos-parked')).toContainText('(1)', { timeout: 15_000 });
    await page.getByTestId('pos-parked').click();
    const row = page.getByTestId('parked-row').filter({ hasText: label });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row.getByTestId('parked-contents')).toBeVisible({ timeout: 15_000 });
    await expect(row).toContainText('4.000');
    await row.getByTestId('parked-resume').click();
    await expect(page.getByTestId('parked-dialog')).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId(`cart-line-${SKU}`)).toBeVisible();
    await expect(page.getByTestId('total-total')).toContainText('4.000');

    await page.getByTestId('pos-discard').click();
    await page.locator('.p-confirmdialog').getByRole('button', { name: 'Descartar venta' }).click();
    await expect(page.getByTestId('cart-empty')).toBeVisible({ timeout: 15_000 });
  });

  test('splits a bill of 2 units into two bills charged one after the other (POS-05)', async () => {
    await scan(page, BARCODE);
    const line = page.getByTestId(`cart-line-${SKU}`);
    await expect(line).toBeVisible({ timeout: 15_000 });
    await scan(page, BARCODE);
    await expect(line.getByTestId('line-qty')).toHaveText('2', { timeout: 15_000 });

    await page.getByTestId('pos-split').click();
    await expect(page.getByTestId('split-count')).toHaveText('2');
    // Split evenly by default: one unit on each bill.
    await expect(page.getByTestId('split-qty-0')).toHaveValue('1');
    await expect(page.getByTestId('split-qty-1')).toHaveValue('1');
    await expect(page.getByTestId('split-submit').locator('button')).toBeEnabled();
    await page.getByTestId('split-submit').click();
    await expect(page.getByTestId('split-dialog')).toBeHidden({ timeout: 15_000 });

    for (const part of [1, 2]) {
      await expect(page.getByTestId('pos-split-info')).toContainText(new RegExp(`${part}\\D+2`));
      await expect(line.getByTestId('line-qty')).toHaveText('1', { timeout: 15_000 });
      await expect(page.getByTestId('total-total')).toContainText('5.000');

      // The button of the first receipt charges the second bill: its checkout opens by itself.
      if (part === 1) await page.getByTestId('pos-pay').click();
      await expect(page.getByTestId('checkout-confirm').locator('button')).toBeEnabled();
      await page.getByTestId('checkout-confirm').click();
      await expect(page.getByTestId('receipt-new-sale')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('dialog', { name: `Cuenta ${part} de 2 cobrada` })).toBeVisible();
      await expect(page.getByTestId('receipt-new-sale')).toContainText(
        part === 1 ? 'Cobrar la cuenta 2' : 'Nueva venta',
      );
      await page.getByTestId('receipt-new-sale').click();
      await expect(page.getByTestId('receipt-new-sale')).toBeHidden();
    }
    await expect(page.getByTestId('cart-empty')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('pos-split-info')).toBeHidden();
  });

  test('a layaway takes a deposit and is completed later from the layaway list (PAG-03)', async () => {
    await scan(page, BARCODE);
    const line = page.getByTestId(`cart-line-${SKU}`);
    await expect(line).toBeVisible({ timeout: 15_000 });
    await scan(page, BARCODE);
    await expect(line.getByTestId('line-qty')).toHaveText('2', { timeout: 15_000 });

    // A layaway needs an identified customer: choosing one from the checkout comes back to it.
    await page.getByTestId('pos-pay').click();
    await page.getByTestId('checkout-mode').getByText('Separado').click();
    await page.getByTestId('checkout-layaway-choose-customer').click();
    await page.getByTestId('customer-search').fill(CUSTOMER);
    await page.getByTestId('customer-results').getByText(CUSTOMER).click();
    await expect(page.getByTestId('customer-dialog')).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId('checkout-deposit')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('checkout-layaway-customer')).toBeHidden();
    await page.getByTestId('checkout-amount-0').locator('input').fill('3000');
    await expect(page.getByTestId('checkout-balance')).toContainText('7.000');
    await expect(page.getByTestId('checkout-confirm').locator('button')).toBeEnabled();
    await page.getByTestId('checkout-confirm').click();

    // The deposit receipt: no ticket number yet, the balance to pay.
    await expect(page.getByTestId('receipt-layaway')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('receipt-layaway-balance')).toContainText('7.000');
    await expect(page.getByTestId('receipt-ticket')).toBeHidden();
    await page.getByTestId('receipt-new-sale').click();
    await expect(page.getByTestId('cart-empty')).toBeVisible({ timeout: 15_000 });

    // The customer comes back and pays the rest.
    await page.getByTestId('pos-layaways').click();
    const row = page.getByTestId('layaway-row').filter({ hasText: CUSTOMER });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row.getByTestId('layaway-balance')).toContainText('7.000');
    await row.getByTestId('layaway-pay').click();
    await expect(page.getByTestId('checkout-total')).toContainText('7.000');
    await expect(page.getByTestId('checkout-confirm').locator('button')).toBeEnabled();
    await page.getByTestId('checkout-confirm').click();

    // The last payment completes the sale: the receipt now has its ticket number.
    await expect(page.getByTestId('receipt-ticket')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('receipt-layaway')).toBeHidden();
    await page.getByTestId('receipt-new-sale').click();
    await expect(page.getByTestId('receipt-new-sale')).toBeHidden();

    await page.getByTestId('pos-layaways').click();
    await expect(page.getByTestId('layaways-dialog').getByRole('dialog')).toBeVisible();
    await expect(page.getByTestId('layaway-row').filter({ hasText: CUSTOMER })).toHaveCount(0, {
      timeout: 15_000,
    });
    await page.keyboard.press('Escape');
  });

  test('a supervisor cannot sell in the session of the cashier, and is told so before trying', async ({
    browser,
  }) => {
    const other = await browser.newContext({ locale: 'es-CO' });
    await other.addInitScript((device) => {
      localStorage.setItem('openpos.device', JSON.stringify(device));
    }, ready.device);
    const p = await other.newPage();
    await p.goto('/auth/login');
    await p.locator('#username').fill(SUPERVISOR.username);
    await p.locator('#password').fill(SUPERVISOR.password);
    await p.getByTestId('login-submit').click();
    await expect(p).not.toHaveURL(/login/, { timeout: 30_000 });
    await p.goto('/pos');
    await expect(p.getByTestId('pos-opened-by-other')).toContainText(CASHIER.username, {
      timeout: 15_000,
    });
    await expect(p.getByTestId('pos-search')).toHaveCount(0);
    await p.getByTestId('pos-go-to-cash').click();
    await expect(p.getByTestId('cash-close')).toBeVisible({ timeout: 15_000 });
    await other.close();
  });

  test('an admin releases the session of the cashier without closing it, and takes it to sell', async ({
    browser,
    request,
  }) => {
    const other = await browser.newContext({ locale: 'es-CO' });
    await other.addInitScript((device) => {
      localStorage.setItem('openpos.device', JSON.stringify(device));
    }, ready.device);
    const p = await other.newPage();
    await p.goto('/auth/login');
    await p.locator('#username').fill(ADMIN.username);
    await p.locator('#password').fill(ADMIN.password);
    await p.getByTestId('login-submit').click();
    await expect(p).not.toHaveURL(/login/, { timeout: 30_000 });
    await p.goto('/pos');
    await expect(p.getByTestId('pos-opened-by-other')).toContainText(CASHIER.username, {
      timeout: 15_000,
    });

    await p.getByTestId('cash-release').click();
    await p.getByRole('alertdialog').getByRole('button', { name: 'Liberar caja' }).click();
    await expect(p.getByTestId('pos-released')).toBeVisible({ timeout: 15_000 });
    await expect(p.getByTestId('pos-search')).toHaveCount(0);

    await p.getByTestId('cash-claim').click();
    await expect(p.getByTestId('pos-search')).toBeVisible({ timeout: 15_000 });
    await other.close();

    // Give the session back to the cashier, so the cleanup can close it.
    const admin = await api<{ access_token: string }>(request, 'post', '/auth/login', null, ADMIN);
    const headers = { 'X-Device-Token': ready.device.device_token };
    const released = await api<{ id: string }>(
      request,
      'post',
      `/registers/${ready.device.register_id}/current-session/release`,
      admin.access_token,
      null,
      headers,
    );
    await api(
      request,
      'post',
      `/cash-sessions/${released.id}/claim`,
      cashier!.access_token,
      null,
      headers,
    );
  });
});
