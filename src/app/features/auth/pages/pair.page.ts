// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { ApiClient } from '@core/api/api-client';
import { isApiError } from '@core/api/problem';
import { SessionService } from '@core/auth/session.service';
import { TerminalStore } from '@core/terminal/terminal.store';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';

interface PairedTerminal {
  terminal_id: string;
  device_token: string;
  register_id: string;
  branch_id: string;
}

/** Pairs this browser as a terminal with an 8-character code issued by an administrator (CFG-04). */
@Component({
  selector: 'app-pair-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="auth-title">{{ 'auth.pair.title' | transloco }}</h1>
    <p class="hint">{{ 'auth.pair.intro' | transloco }}</p>
    <p-fluid>
      <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
        <div class="form-field">
          <label for="code">{{ 'auth.pair.code' | transloco }}</label>
          <input
            pInputText
            id="code"
            formControlName="code"
            maxlength="8"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            class="code"
            data-testid="pair-code"
            (input)="upper()"
          />
          <app-field-error [control]="form.controls.code" />
        </div>
        <div class="form-field">
          <label for="name">{{ 'auth.pair.name' | transloco }}</label>
          <input pInputText id="name" formControlName="name" maxlength="80" />
          <app-field-error [control]="form.controls.name" />
        </div>
        @if (error()) {
          <p-message severity="error" data-testid="pair-error">{{ error()! }}</p-message>
        }
        <p-button type="submit" [label]="'auth.pair.submit' | transloco" [loading]="busy()" />
      </form>
    </p-fluid>
    <nav class="auth-links">
      <a routerLink="/auth/login">{{ 'auth.pair.back' | transloco }}</a>
    </nav>
  `,
  styles: `
    .hint {
      color: var(--p-text-muted-color);
    }
    .code {
      font-family: ui-monospace, monospace;
      letter-spacing: 0.3em;
      text-transform: uppercase;
      font-size: 1.25rem;
      text-align: center;
    }
  `,
})
export class PairPage {
  private readonly api = inject(ApiClient);
  private readonly terminal = inject(TerminalStore);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = new FormGroup({
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^[A-Za-z0-9]{8}$/)],
    }),
    name: new FormControl(defaultName(), {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(80)],
    }),
  });

  protected upper(): void {
    const c = this.form.controls.code;
    const v = c.value.toUpperCase().replace(/\s/g, '');
    if (v !== c.value) c.setValue(v);
  }

  protected submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    const { code, name } = this.form.getRawValue();
    this.api
      .post<PairedTerminal>(
        '/terminals/pair',
        { code: code.toUpperCase(), name: name.trim(), platform: 'web' },
        { skipAuth: true, skipErrorToast: true },
      )
      .subscribe({
        next: async (t) => {
          this.terminal.set({
            device_token: t.device_token,
            terminal_id: t.terminal_id,
            register_id: t.register_id,
            branch_id: t.branch_id,
          });
          // A session opened before the pairing is not bound to the terminal (the backend reads the terminal of
          // a sale from the session), and the PIN screen only admits guests: sign it out so the next sign-in is.
          await this.session.logout();
          void this.router.navigateByUrl('/auth/pin');
        },
        error: (e: unknown) => {
          this.busy.set(false);
          if (isApiError(e)) {
            const { unmapped } = applyApiErrors(this.form, e);
            if (unmapped.length || !e.fieldErrors.length)
              this.error.set(
                e.problem.detail ?? e.problem.title ?? this.i18n.translate('errors.generic.title'),
              );
          } else this.error.set(this.i18n.translate('errors.generic.title'));
        },
      });
  }
}

function defaultName(): string {
  return typeof navigator !== 'undefined' && navigator.platform
    ? `Web ${navigator.platform}`.slice(0, 80)
    : 'Web';
}
