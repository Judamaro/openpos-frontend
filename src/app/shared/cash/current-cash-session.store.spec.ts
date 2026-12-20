// SPDX-License-Identifier: AGPL-3.0-or-later
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { ApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { TerminalStore } from '@core/terminal/terminal.store';
import { CurrentCashSessionStore } from './current-cash-session.store';

describe('CurrentCashSessionStore', () => {
  const api = { get: vi.fn() };
  const terminal = { registerId: signal<string | null>('r1') };
  const auth = {
    registerId: signal<string | null>(null),
    user: signal<{ id: string } | null>({ id: 'u1' }),
    hasPermission: vi.fn(() => true),
  };
  let store: CurrentCashSessionStore;

  beforeEach(() => {
    api.get.mockReset();
    terminal.registerId.set('r1');
    auth.registerId.set(null);
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: api },
        { provide: TerminalStore, useValue: terminal },
        { provide: AuthStore, useValue: auth },
      ],
    });
    store = TestBed.inject(CurrentCashSessionStore);
  });

  it('loads the OPEN session of the terminal register and exposes hasOpenSession', async () => {
    api.get.mockReturnValue(of({ id: 's1', status: 'OPEN' }));
    await store.refresh();
    expect(api.get.mock.calls[0][0]).toBe('/registers/r1/current-session');
    expect(store.hasOpenSession()).toBe(true);
    expect(store.fromTerminal()).toBe(true);
  });

  it('a CLOSING session does not allow selling', async () => {
    api.get.mockReturnValue(of({ id: 's1', status: 'CLOSING' }));
    await store.refresh();
    expect(store.hasOpenSession()).toBe(false);
    expect(store.status()).toBe('CLOSING');
  });

  it('404 means no session and keeps the suggested float', async () => {
    api.get.mockReturnValue(
      throwError(
        () => new ApiError({ status: 404, code: 'NOT_FOUND', suggested_float: '50000.0000' }),
      ),
    );
    await store.refresh();
    expect(store.session()).toBeNull();
    expect(store.suggestedFloat()).toBe('50000.0000');
    expect(store.error()).toBeNull();
    expect(store.loaded()).toBe(true);
  });

  it('other errors are exposed, not swallowed', async () => {
    api.get.mockReturnValue(throwError(() => new ApiError({ status: 500 })));
    await store.refresh();
    expect(store.error()).toBeInstanceOf(ApiError);
    expect(store.takenByOther()).toBe(false);
  });

  it('403 means another cashier holds the session, and drops a session kept from before', async () => {
    api.get.mockReturnValue(of({ id: 's1', status: 'OPEN' }));
    await store.refresh();
    expect(store.hasOpenSession()).toBe(true);

    api.get.mockReturnValue(throwError(() => new ApiError({ status: 403, code: 'FORBIDDEN' })));
    await store.refresh();
    expect(store.takenByOther()).toBe(true);
    expect(store.session()).toBeNull();
    expect(store.hasOpenSession()).toBe(false);

    api.get.mockReturnValue(of({ id: 's1', status: 'OPEN' }));
    await store.refresh();
    expect(store.takenByOther()).toBe(false);
  });

  it('a supervisor sees the session of another user but only sells in it when it is shared', async () => {
    const session = { id: 's1', status: 'OPEN', opened_by: 'u2', allow_shared: false };
    const load = (s: object) => {
      api.get.mockReturnValue(of(s));
      return store.refresh();
    };
    await load(session);
    expect(store.hasOpenSession()).toBe(true);
    expect(store.openedByOther()).toBe(true);
    expect(store.canSell()).toBe(false);

    await load({ ...session, allow_shared: true });
    expect(store.canSell()).toBe(true);
    auth.hasPermission.mockReturnValueOnce(false);
    await load({ ...session, allow_shared: true });
    expect(store.canSell()).toBe(false);

    await load({ ...session, opened_by: 'u1' });
    expect(store.canSell()).toBe(true);
  });

  it('a 403 asking for a password change is not a session of another cashier', async () => {
    api.get.mockReturnValue(
      throwError(
        () => new ApiError({ status: 403, code: 'FORBIDDEN', detail: 'PASSWORD_CHANGE_REQUIRED' }),
      ),
    );
    await store.refresh();
    expect(store.takenByOther()).toBe(false);
  });

  it('the latest answer wins when two loads overlap', async () => {
    const denied = new Subject<never>();
    const opened = new Subject<{ id: string; status: string }>();
    api.get.mockReturnValueOnce(denied).mockReturnValueOnce(opened);
    const first = store.refresh();
    const second = store.refresh();
    denied.error(new ApiError({ status: 403, code: 'FORBIDDEN' }));
    opened.next({ id: 's1', status: 'OPEN' });
    opened.complete();
    await Promise.all([first, second]);
    expect(store.hasOpenSession()).toBe(true);
    expect(store.takenByOther()).toBe(false);
  });

  it('without terminal or login register an admin can choose one', async () => {
    terminal.registerId.set(null);
    expect(store.registerId()).toBeNull();
    await store.refresh();
    expect(api.get).not.toHaveBeenCalled();
    store.choose('r9');
    api.get.mockReturnValue(of({ id: 's9', status: 'OPEN' }));
    await store.refresh();
    expect(api.get.mock.calls[0][0]).toBe('/registers/r9/current-session');
    expect(store.fromTerminal()).toBe(false);
  });
});
