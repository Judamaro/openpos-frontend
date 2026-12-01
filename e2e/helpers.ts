// SPDX-License-Identifier: AGPL-3.0-or-later
import { APIRequestContext, APIResponse, Page, expect } from '@playwright/test';

/** Shared e2e helpers (admin credentials, API calls, terminal + users + product + cash session, sales through the API). */
export const ADMIN = { username: 'admin', password: 'Str0ng-Passw0rd-2026!' };
export const ROLE_CASHIER = '01990000-0000-7000-8000-000000000003';
export const ROLE_SUPERVISOR = '01990000-0000-7000-8000-000000000002';

/** Minimal UUID v7 (the API requires v7 for client-generated ids). */
export function uuid7(): string {
  const hex = (n: number, len: number) => n.toString(16).padStart(len, '0');
  const ts = hex(Date.now(), 12);
  const rnd = () => Math.floor(Math.random() * 0x10000);
  return `${ts.slice(0, 8)}-${ts.slice(8)}-7${hex(rnd() & 0xfff, 3)}-${hex(0x8000 | (rnd() & 0x3fff), 4)}-${hex(rnd(), 4)}${hex(rnd(), 4)}${hex(rnd(), 4)}`;
}

export interface Device {
  device_token: string;
  terminal_id: string;
  register_id: string;
  branch_id: string;
}

/** Calls the API and asserts a 2xx. */
export async function api<T>(
  request: APIRequestContext,
  method: 'get' | 'post' | 'patch',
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

/** Same call but returns the raw response (to assert an error). */
export function rawApi(
  request: APIRequestContext,
  path: string,
  token: string,
  data: unknown,
  extra: Record<string, string>,
): Promise<APIResponse> {
  return request.post(`/api/v1${path}`, {
    data,
    headers: { Authorization: `Bearer ${token}`, ...extra },
  });
}

export async function adminToken(request: APIRequestContext): Promise<string> {
  const r = await api<{ access_token: string }>(request, 'post', '/auth/login', null, ADMIN);
  return r.access_token;
}

/** Pairs a new terminal on the first register. */
export async function pairTerminal(
  request: APIRequestContext,
  token: string,
  name: string,
): Promise<Device> {
  const registers = await api<{ data: { id: string; branch_id: string }[] }>(
    request,
    'get',
    '/registers',
    token,
  );
  const register = registers.data[0];
  const code = await api<{ code: string }>(
    request,
    'post',
    `/registers/${register.id}/pairing-codes`,
    token,
  );
  const paired = await api<{ terminal_id: string; device_token: string }>(
    request,
    'post',
    '/terminals/pair',
    null,
    { code: code.code, name, platform: 'web' },
  );
  return {
    device_token: paired.device_token,
    terminal_id: paired.terminal_id,
    register_id: register.id,
    branch_id: register.branch_id,
  };
}

export async function createUser(
  request: APIRequestContext,
  token: string,
  u: { username: string; password: string; pin: string; role: string },
): Promise<void> {
  await api(request, 'post', '/users', token, {
    username: u.username,
    full_name: u.username,
    password: u.password,
    pin: u.pin,
    must_change_password: false,
    roles: [{ role_id: u.role, branch_id: null }],
  });
}

export async function createProduct(
  request: APIRequestContext,
  token: string,
  name: string,
  sku: string,
  price: number,
): Promise<void> {
  await api(request, 'post', '/products', token, {
    id: uuid7(),
    name,
    track_stock: false,
    sell_by: 'UNIT',
    uom: 'unit',
    allow_zero_price: false,
    allow_negative_stock: false,
    no_discount: false,
    variant: { sku, price: `${price}.0000` },
  });
}

/** Logs the cashier in on the paired terminal and makes sure the register's cash session is open. */
export async function cashierSession(
  request: APIRequestContext,
  device: Device,
  cashier: { username: string; password: string },
): Promise<string> {
  const login = await api<{ access_token: string }>(
    request,
    'post',
    '/auth/login',
    null,
    { username: cashier.username, password: cashier.password },
    { 'X-Device-Token': device.device_token },
  );
  const token = login.access_token;
  const current = await request.get(`/api/v1/registers/${device.register_id}/current-session`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const open = current.ok() && (await current.json()).status === 'OPEN';
  if (!open) {
    await api(
      request,
      'post',
      '/cash-sessions',
      token,
      { id: uuid7(), register_id: device.register_id, opening_float: '100000.0000' },
      { 'Idempotency-Key': uuid7(), 'X-Device-Token': device.device_token },
    );
  }
  return token;
}

export interface CompletedSale {
  id: string;
  ticket_number: string;
  total: string;
}

/** Sells one unit of `sku` for cash through the API (draft, line by code, complete with exact cash). */
export async function completeSale(
  request: APIRequestContext,
  token: string,
  device: Device,
  sku: string,
): Promise<CompletedSale> {
  const h = { 'X-Device-Token': device.device_token };
  const methods = await api<{ data: { id: string; kind: string }[] }>(
    request,
    'get',
    `/payment-methods?active=true&branch_id=${device.branch_id}`,
    token,
    undefined,
    h,
  );
  const cash = methods.data.find((m) => m.kind === 'CASH');
  expect(cash, 'a CASH payment method').toBeTruthy();

  let sale = await api<{ id: string; version: number; total: string }>(
    request,
    'post',
    '/sales',
    token,
    { id: uuid7() },
    { ...h, 'Idempotency-Key': uuid7() },
  );
  sale = await api(
    request,
    'post',
    `/sales/${sale.id}/lines`,
    token,
    { code: sku, quantity: '1.000' },
    { ...h, 'If-Match': `"${sale.version}"` },
  );
  const done = await api<{ id: string; ticket_number: string; total: string }>(
    request,
    'post',
    `/sales/${sale.id}/complete`,
    token,
    {
      payments: [
        { id: uuid7(), method_id: cash!.id, amount: sale.total, tendered_amount: sale.total },
      ],
    },
    { ...h, 'If-Match': `"${sale.version}"`, 'Idempotency-Key': uuid7() },
  );
  return { id: done.id, ticket_number: done.ticket_number, total: done.total };
}

/** Signs in with username + password on /auth/login and waits for the landing page. */
export async function signIn(
  page: Page,
  user: { username: string; password: string },
  landing: RegExp,
): Promise<void> {
  await page.goto('/auth/login');
  await page.locator('#username').fill(user.username);
  await page.locator('#password').fill(user.password);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(landing, { timeout: 30_000 });
}
