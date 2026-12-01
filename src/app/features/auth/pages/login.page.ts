// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { isApiError } from '@core/api/problem';
import { SessionService } from '@core/auth/session.service';
import { TerminalStore } from '@core/terminal/terminal.store';
import { FieldErrorComponent } from '@shared/forms/field-error.component';

/** Username + password sign-in (CFG-03). On a paired terminal it links to the PIN screen. */
@Component({
  selector: 'app-login-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    PasswordModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="auth-title">{{ 'auth.login.title' | transloco }}</h1>
    <p-fluid>
      <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
        <div class="form-field">
          <label for="username">{{ 'auth.fields.username' | transloco }}</label>
          <input
            pInputText
            id="username"
            formControlName="username"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
          />
          <app-field-error [control]="form.controls.username" />
        </div>
        <div class="form-field">
          <label for="password">{{ 'auth.fields.password' | transloco }}</label>
          <p-password
            inputId="password"
            formControlName="password"
            [feedback]="false"
            [toggleMask]="true"
            autocomplete="current-password"
          />
          <app-field-error [control]="form.controls.password" />
        </div>
        @if (error()) {
          <p-message severity="error" data-testid="login-error">{{ error()! }}</p-message>
        }
        <p-button
          type="submit"
          [label]="'auth.login.submit' | transloco"
          [loading]="busy()"
          data-testid="login-submit"
        />
      </form>
    </p-fluid>
    <nav class="auth-links">
      @if (terminal.isPaired()) {
        <a routerLink="/auth/pin" [queryParams]="returnQuery()" data-testid="to-pin">{{
          'auth.login.usePin' | transloco
        }}</a>
      } @else {
        <a routerLink="/auth/pair" data-testid="to-pair">{{ 'auth.login.pair' | transloco }}</a>
      }
    </nav>
  `,
})
export class LoginPage {
  private readonly session = inject(SessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly i18n = inject(TranslocoService);
  protected readonly terminal = inject(TerminalStore);

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = new FormGroup({
    username: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  protected returnQuery() {
    const r = this.route.snapshot.queryParamMap.get('returnUrl');
    return r ? { returnUrl: r } : {};
  }

  protected submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    const { username, password } = this.form.getRawValue();
    this.session.login(username, password).subscribe({
      next: (t) =>
        void this.session.navigateAfterLogin(t, this.route.snapshot.queryParamMap.get('returnUrl')),
      error: (e: unknown) => {
        this.busy.set(false);
        this.form.controls.password.reset('');
        this.error.set(this.message(e));
      },
    });
  }

  private message(e: unknown): string {
    if (!isApiError(e)) return this.i18n.translate('errors.generic.title');
    // Same generic message for wrong credentials and locked accounts: do not reveal which usernames exist.
    if (e.code === 'INVALID_CREDENTIALS' || e.code === 'ACCOUNT_LOCKED' || e.status === 401)
      return this.i18n.translate('auth.errors.invalidCredentials');
    if (e.status === 0) return this.i18n.translate('errors.network.detail');
    return e.problem.detail ?? e.problem.title ?? this.i18n.translate('errors.generic.title');
  }
}
