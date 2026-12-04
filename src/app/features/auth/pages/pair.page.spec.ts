// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { of } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { SessionService } from '@core/auth/session.service';
import { TerminalStore } from '@core/terminal/terminal.store';
import { PairPage } from './pair.page';

describe('PairPage', () => {
  it('signs out the session opened before the pairing, then opens the PIN screen', async () => {
    const calls: string[] = [];
    const paired = {
      device_token: 'dev-token',
      terminal_id: 't1',
      register_id: 'r1',
      branch_id: 'b1',
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        { provide: ApiClient, useValue: { post: () => of(paired) } },
        {
          provide: TerminalStore,
          useValue: { set: () => calls.push('terminal.set') },
        },
        {
          provide: SessionService,
          useValue: { logout: () => (calls.push('logout'), Promise.resolve()) },
        },
      ],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockImplementation((url) => {
      calls.push(`navigate ${String(url)}`);
      return Promise.resolve(true);
    });

    const fixture = TestBed.createComponent(PairPage);
    await fixture.whenStable();
    const page = fixture.componentInstance as unknown as {
      form: { setValue: (v: { code: string; name: string }) => void };
      submit: () => void;
    };
    page.form.setValue({ code: 'ABCD1234', name: 'Caja demo' });
    page.submit();
    await fixture.whenStable();

    expect(calls).toEqual(['terminal.set', 'logout', 'navigate /auth/pin']);
  });
});
