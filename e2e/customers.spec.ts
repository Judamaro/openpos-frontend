// SPDX-License-Identifier: AGPL-3.0-or-later
import { Page, expect, test } from '@playwright/test';
import { ADMIN, signIn } from './helpers';

/**
 * Runs after `setup-and-login.spec.ts`. Signed in as the administrator:
 *  1. creates a customer with a CC document and lands on its card;
 *  2. creating another one with the same document reports the duplicate and links to the existing customer;
 *  3. edits the customer (PATCH with If-Match);
 *  4. anonymizes it with the typed confirmation.
 */
test.describe.configure({ mode: 'serial' });

const run = Date.now().toString(36);
const NAME = `Cliente E2E ${run}`;
const DOCUMENT = String(Date.now()).slice(-9);

let page: Page;
let customerUrl: string;

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext({ locale: 'es-CO' })).newPage();
  await signIn(page, ADMIN, /\/dashboard$/);
});

test.afterAll(async () => page?.context().close());

async function openNewForm(): Promise<void> {
  await page.goto('/customers');
  await page.getByTestId('customer-new').click();
  await expect(page.getByTestId('customer-form-dialog').getByRole('dialog')).toBeVisible();
}

async function fillDocument(): Promise<void> {
  await page.getByTestId('customer-form-doctype').click();
  await page.getByRole('option', { name: 'CC', exact: true }).click();
  await page.getByTestId('customer-form-docnumber').fill(DOCUMENT);
}

test.describe('customers', () => {
  test('create a customer and open its card', async () => {
    await openNewForm();
    await page.getByTestId('customer-form-name').fill(NAME);
    await fillDocument();
    await page.getByTestId('customer-form-save').click();

    await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/, { timeout: 15_000 });
    customerUrl = page.url();
    await expect(page.getByTestId('customer-card')).toContainText(DOCUMENT);
    await expect(page.getByTestId('stat-count')).toHaveText('0', { timeout: 15_000 });
  });

  test('search finds it by document', async () => {
    await page.goto('/customers');
    await page.getByTestId('customers-search').fill(DOCUMENT);
    await expect(page.getByTestId('customers-table')).toContainText(NAME, { timeout: 15_000 });
  });

  test('a duplicate document is rejected and links to the existing customer', async () => {
    await openNewForm();
    await page.getByTestId('customer-form-name').fill(`${NAME} (duplicado)`);
    await fillDocument();
    await page.getByTestId('customer-form-save').click();

    await expect(page.getByTestId('customer-form-error')).toBeVisible({ timeout: 15_000 });
    const link = page.getByTestId('customer-duplicate-link');
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(customerUrl);
    await expect(page.getByTestId('customer-card')).toContainText(DOCUMENT);
  });

  test('edit the city (PATCH with If-Match)', async () => {
    await page.goto(customerUrl);
    await page.getByTestId('customer-edit').click();
    await page.locator('#cf-ci').fill('Medellín');
    await page.getByTestId('customer-form-save').click();
    await expect(page.getByTestId('customer-form-dialog').getByRole('dialog')).toBeHidden({
      timeout: 15_000,
    });
    await expect(page.getByTestId('customer-card')).toContainText('Medellín');
  });

  test('anonymize needs the typed confirmation', async () => {
    await page.goto(customerUrl);
    await page.getByTestId('customer-anonymize').click();
    await expect(page.getByTestId('anonymize-dialog').getByRole('dialog')).toBeVisible();
    await expect(page.getByTestId('anonymize-confirm').locator('button')).toBeDisabled();
    await page.getByTestId('anonymize-typed').fill('ANONIMIZAR');
    await expect(page.getByTestId('anonymize-confirm').locator('button')).toBeEnabled();
    await page.getByTestId('anonymize-confirm').click();
    await expect(page.getByTestId('customer-anonymized')).toBeVisible({ timeout: 15_000 });
  });
});
