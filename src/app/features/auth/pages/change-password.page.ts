// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { AuthStore, SessionChangedError } from '@core/auth/auth.store';
import { landingUrl } from '@core/auth/landing';
import { SessionService } from '@core/auth/session.service';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { linkMatch, matchValidator } from '@shared/forms/validators';

export const MIN_PASSWORD_LENGTH = 10;

/** Password change; mandatory after a reset (`must_change_password`) (SEG-03). */
@Component({
  selector: 'app-change-password-page',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    MessageModule,
    PasswordModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="auth-title">{{ 'auth.changePassword.title' | transloco }}</h1>
    @if (auth.mustChangePassword()) {
      <p-message severity="info">{{ 'auth.changePassword.required' | transloco }}</p-message>
    }
    <p-fluid>
      <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
        <div class="form-field">
          <label for="current">{{ 'auth.changePassword.current' | transloco }}</label>
          <p-password
            inputId="current"
            formControlName="current"
            [feedback]="false"
            [toggleMask]="true"
            autocomplete="current-password"
          />
          <app-field-error [control]="form.controls.current" />
        </div>
        <div class="form-field">
          <label for="next">{{ 'auth.changePassword.new' | transloco }}</label>
          <p-password
            inputId="next"
            formControlName="next"
            [feedback]="false"
            [toggleMask]="true"
            autocomplete="new-password"
          />
          <small class="hint">{{ 'auth.password.hint' | transloco: { n: min } }}</small>
          <app-field-error [control]="form.controls.next" />
        </div>
        <div class="form-field">
          <label for="confirm">{{ 'auth.changePassword.confirm' | transloco }}</label>
          <p-password
            inputId="confirm"
            formControlName="confirm"
            [feedback]="false"
            [toggleMask]="true"
            autocomplete="new-password"
          />
          <app-field-error [control]="form.controls.confirm" />
        </div>
        @if (error()) {
          <p-message severity="error">{{ error()! }}</p-message>
        }
        <p-button
          type="submit"
          [label]="'auth.changePassword.submit' | transloco"
          [loading]="busy()"
        />
        <p-button
          type="button"
          [label]="'common.logout' | transloco"
          severity="secondary"
          [text]="true"
          (onClick)="logout()"
        />
      </form>
    </p-fluid>
  `,
  styles: `
    .hint {
      color: var(--p-text-muted-color);
    }
  `,
})
export class ChangePasswordPage {
  protected readonly auth = inject(AuthStore);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  protected readonly min = MIN_PASSWORD_LENGTH;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = new FormGroup({
    current: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    next: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)],
    }),
    confirm: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, matchValidator('next')],
    }),
  });

  constructor() {
    linkMatch(this.form.controls.next, this.form.controls.confirm);
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    const { current, next } = this.form.getRawValue();
    try {
      await firstValueFrom(this.session.changePassword(current, next));
    } catch (e) {
      this.busy.set(false);
      if (isApiError(e)) {
        const { unmapped } = applyApiErrors(this.form, e, { new: 'next' });
        if (e.code === 'INVALID_CREDENTIALS')
          this.error.set(this.i18n.translate('auth.changePassword.wrongCurrent'));
        else if (unmapped.length || !e.fieldErrors.length)
          this.error.set(e.problem.detail ?? this.i18n.translate('errors.generic.title'));
      } else this.error.set(this.i18n.translate('errors.generic.title'));
      return;
    }
    this.toast.add({
      severity: 'success',
      summary: this.i18n.translate('auth.changePassword.done'),
      life: 4000,
    });
    // The server may have revoked other sessions: refresh to pick up must_change_password=false, else sign in again.
    const session = this.auth.refreshToken();
    try {
      await firstValueFrom(this.auth.refresh());
    } catch (e) {
      // Another session replaced this one meanwhile: it is not this page's to clear.
      if (e instanceof SessionChangedError || this.auth.refreshToken() !== session) return;
      this.auth.clearSession();
      await this.router.navigateByUrl(this.session.loginUrl());
      return;
    }
    const ret = this.route.snapshot.queryParamMap.get('returnUrl');
    await this.router.navigateByUrl(
      ret && /^\/(?!\/|auth)/.test(ret) ? ret : landingUrl(this.auth),
    );
  }

  protected logout(): void {
    void this.session.signOut();
  }
}
