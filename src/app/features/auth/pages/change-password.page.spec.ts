// SPDX-License-Identifier: AGPL-3.0-or-later
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { Observable, of, throwError } from 'rxjs';
import { AuthStore, SessionChangedError } from '@core/auth/auth.store';
import { SessionService } from '@core/auth/session.service';
import { ChangePasswordPage } from './change-password.page';

interface View {
  form: { setValue: (v: { current: string; next: string; confirm: string }) => void };
  submit: () => Promise<void>;
}

function setup(
  refresh: () => Observable<unknown>,
  refreshToken: ReturnType<typeof signal<string | null>>,
) {
  const clearSession = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
      MessageService,
      {
        provide: AuthStore,
        useValue: {
          refresh,
          refreshToken,
          clearSession,
          user: () => null,
          mustChangePassword: () => false,
        },
      },
      {
        provide: SessionService,
        useValue: { changePassword: () => of(undefined), loginUrl: () => '/auth/login' },
      },
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  const page = TestBed.createComponent(ChangePasswordPage).componentInstance as unknown as View;
  page.form.setValue({ current: 'old-pass-1', next: 'new-pass-12', confirm: 'new-pass-12' });
  return { page, clearSession, navigate };
}

describe('ChangePasswordPage', () => {
  it('leaves a session that replaced this one alone when its refresh is discarded', async () => {
    const token = signal<string | null>('r1');
    const { page, clearSession, navigate } = setup(() => {
      token.set('r9'); // another operator signed in meanwhile
      return throwError(() => new SessionChangedError());
    }, token);
    await page.submit();
    expect(clearSession).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('signs out when the refresh of its own session is rejected', async () => {
    const token = signal<string | null>('r1');
    const { page, clearSession, navigate } = setup(
      () => throwError(() => new Error('rejected')),
      token,
    );
    await page.submit();
    expect(clearSession).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/auth/login');
  });
});
