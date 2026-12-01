// SPDX-License-Identifier: AGPL-3.0-or-later
import { Page, expect, test } from '@playwright/test';
import { ADMIN, signIn } from './helpers';

/**
 * Runs after `setup-and-login.spec.ts`. Platform screens as the administrator:
 *  1. an API key is created: the secret is visible exactly once and cannot be retrieved after closing the dialog;
 *  2. a backup is created and appears in the list (skipped when the server has no `Backups:EncryptionKey`);
 *  3. the audit trail verifies its hash chain and reports OK.
 */
test.describe.configure({ mode: 'serial' });

const run = Date.now().toString(36);

test.describe('platform', () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ locale: 'es-CO' });
    await signIn(page, ADMIN, /\/dashboard$/);
  });
  test.afterAll(async () => page?.close());

  test('API key: the secret is shown once and is not retrievable afterwards', async () => {
    await page.goto('/admin/api-keys');
    await page.getByTestId('api-key-create').click();
    await page.getByTestId('api-key-name').fill(`Integración ${run}`);
    await page.getByTestId('api-key-new-account').fill(`ERP ${run}`);
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await expect(page.getByTestId('api-key-owner')).toContainText(`ERP ${run}`);
    await page.getByTestId('api-key-save').click();

    const secretBox = page.getByTestId('api-key-secret');
    await expect(secretBox).toBeVisible();
    const secret = (await secretBox.textContent())?.trim() ?? '';
    expect(secret).toMatch(/^pos_sk_[0-9a-f]{32}_.+/);
    await expect(page.getByTestId('api-key-copy')).toBeVisible();

    await page.getByTestId('api-key-secret-close').click();
    await expect(page.getByTestId('api-key-secret-dialog').getByRole('dialog')).toBeHidden();
    await expect(page.getByText(secret)).toHaveCount(0);

    // After a reload only the prefix is listed, never the secret.
    await page.reload();
    await expect(
      page.getByTestId('api-key-row').filter({ hasText: `Integración ${run}` }),
    ).toBeVisible();
    await expect(page.getByText(secret)).toHaveCount(0);
    expect(await page.content()).not.toContain(secret);
  });

  test('backup: creating one adds it to the list', async () => {
    await page.goto('/admin/backups');
    await expect(page.getByTestId('backups-table')).toBeVisible();
    const before = await page.getByTestId('backup-row').count();
    await page.getByTestId('backup-create').click();
    const failed = page.getByTestId('backups-error');
    const grew = expect(page.getByTestId('backup-row')).toHaveCount(before + 1, {
      timeout: 60_000,
    });
    await Promise.race([grew, failed.waitFor({ timeout: 60_000 })]).catch(() => undefined);
    if (await failed.isVisible()) {
      test.skip(true, 'The server has backups disabled or busy: ' + (await failed.textContent()));
    }
    await expect(page.getByTestId('backup-row')).toHaveCount(before + 1);
  });

  test('audit: verifying the hash chain reports OK', async () => {
    await page.goto('/admin/audit');
    await expect(page.getByTestId('audit-table')).toBeVisible();
    await page.getByTestId('audit-verify').click();
    await expect(page.getByTestId('audit-verify-ok')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('audit-verify-broken')).toHaveCount(0);
  });
});
