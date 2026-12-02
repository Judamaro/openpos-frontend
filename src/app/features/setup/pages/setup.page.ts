// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { SelectModule } from 'primeng/select';
import { StepperModule } from 'primeng/stepper';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import { FieldError, isApiError } from '@core/api/problem';
import { SessionService } from '@core/auth/session.service';
import { SetupStatusService } from '@core/setup/setup-status.service';
import { TerminalStore } from '@core/terminal/terminal.store';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors, firstServerErrorKey } from '@shared/forms/form-error-mapper';
import {
  linkMatch,
  matchValidator,
  nonTrivialPinValidator,
  passwordNamesValidator,
  revalidateOn,
  taxIdValidator,
  usernameValidator,
} from '@shared/forms/validators';
import { Currency, RoundingMode, SetupRequest } from '../data/models';
import {
  CODE_FIELD,
  COUNTRY_CODES,
  COUNTRY_DEFAULTS,
  LOCALES,
  timeZones,
} from '@shared/util/geo-options';
import { SetupApi } from '../data/setup.api';

export const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 128;
const STEP_OF: Record<string, number> = { business: 1, admin: 2, branch: 3, register: 3 };

const req = { nonNullable: true as const, validators: [Validators.required] };

/** First-run wizard (CFG-01): business, administrator, branch/register, summary. */
@Component({
  selector: 'app-setup-page',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    PasswordModule,
    SelectModule,
    StepperModule,
    ToggleSwitchModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './setup.page.html',
  styleUrl: './setup.page.scss',
})
export class SetupPage implements OnInit {
  private readonly api = inject(SetupApi);
  private readonly session = inject(SessionService);
  private readonly terminal = inject(TerminalStore);
  private readonly status = inject(SetupStatusService);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly lang = toSignal(this.i18n.langChanges$, {
    initialValue: this.i18n.getActiveLang(),
  });

  protected readonly min = MIN_PASSWORD_LENGTH;
  protected readonly step = signal(1);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly currencies = signal<Currency[]>([]);
  protected readonly zones = timeZones();
  protected readonly locales = LOCALES.map((l) => ({ label: l, value: l }));
  protected readonly roundingModes: { value: RoundingMode; key: string }[] = [
    { value: 'HALF_UP', key: 'setup.rounding.HALF_UP' },
    { value: 'HALF_EVEN', key: 'setup.rounding.HALF_EVEN' },
  ];

  protected readonly countries = computed(() => {
    const names = new Intl.DisplayNames([this.lang()], { type: 'region' });
    return COUNTRY_CODES.map((code) => ({ code, label: `${names.of(code) ?? code} (${code})` }));
  });
  protected readonly currencyOptions = computed(() =>
    this.currencies().map((c) => ({ code: c.code, label: `${c.code} - ${c.name}` })),
  );

  protected readonly form = new FormGroup({
    business: new FormGroup({
      legal_name: new FormControl('', {
        ...req,
        validators: [Validators.required, Validators.maxLength(200)],
      }),
      trade_name: new FormControl('', { nonNullable: true }),
      tax_id: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(30), taxIdValidator('country_code')],
      }),
      address: new FormControl('', { nonNullable: true }),
      city: new FormControl('', { nonNullable: true }),
      country_code: new FormControl('CO', req),
      base_currency: new FormControl('COP', req),
      timezone: new FormControl('America/Bogota', req),
      locale: new FormControl('es-CO', req),
      prices_include_tax: new FormControl(true, { nonNullable: true }),
      rounding_mode: new FormControl<RoundingMode>('HALF_UP', req),
      cash_rounding_increment: new FormControl<number | null>(null, [Validators.min(0)]),
    }),
    admin: new FormGroup({
      username: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, usernameValidator],
      }),
      full_name: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(200)],
      }),
      email: new FormControl('', { nonNullable: true, validators: [Validators.email] }),
      password: new FormControl('', {
        nonNullable: true,
        validators: [
          Validators.required,
          Validators.minLength(MIN_PASSWORD_LENGTH),
          Validators.maxLength(MAX_PASSWORD_LENGTH),
          passwordNamesValidator('admin.username', ['business.legal_name', 'business.trade_name']),
        ],
      }),
      confirm: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, matchValidator('password')],
      }),
      pin: new FormControl('', {
        nonNullable: true,
        validators: [Validators.pattern(/^\d{4,6}$/), nonTrivialPinValidator],
      }),
    }),
    branch: new FormGroup({
      name: new FormControl('', { nonNullable: true }),
      address: new FormControl('', { nonNullable: true }),
      phone: new FormControl('', { nonNullable: true }),
    }),
    register: new FormGroup({
      name: new FormControl('', { nonNullable: true }),
      ticket_prefix: new FormControl('', {
        nonNullable: true,
        validators: [Validators.maxLength(10), Validators.pattern(/^[A-Za-z0-9-]*$/)],
      }),
    }),
  });

  constructor() {
    const { admin, business } = this.form.controls;
    linkMatch(admin.controls.password, admin.controls.confirm);
    // Cross-field rules, mirrored from the backend so errors show on blur instead of after submit.
    revalidateOn(business.controls.tax_id, business.controls.country_code);
    revalidateOn(
      admin.controls.password,
      admin.controls.username,
      business.controls.legal_name,
      business.controls.trade_name,
    );
    // Usernames are case-insensitive: keep them lowercase.
    admin.controls.username.valueChanges.subscribe((v) => {
      const lower = v.toLowerCase().replace(/\s/g, '');
      if (lower !== v) admin.controls.username.setValue(lower, { emitEvent: false });
    });
    business.controls.country_code.valueChanges.subscribe((cc) => this.applyCountryDefaults(cc));
  }

  ngOnInit(): void {
    this.api.currencies().subscribe({
      next: (list) => this.currencies.set(list),
      error: () => this.error.set(this.i18n.translate('setup.errors.currencies')),
    });
  }

  protected next(group: 'business' | 'admin'): void {
    const g = this.form.controls[group];
    g.markAllAsTouched();
    if (g.invalid) return;
    this.step.update((s) => s + 1);
  }

  /** A field turns red once the user leaves it (or tries to continue) with an invalid value. */
  protected showError(c: AbstractControl): boolean {
    return c.invalid && c.touched;
  }

  protected back(): void {
    this.step.update((s) => Math.max(1, s - 1));
  }

  protected goToSummary(): void {
    const { branch, register } = this.form.controls;
    branch.markAllAsTouched();
    register.markAllAsTouched();
    if (branch.invalid || register.invalid) return;
    this.step.set(4);
  }

  protected countryLabel(code: string): string {
    return this.countries().find((c) => c.code === code)?.label ?? code;
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    const body = this.toRequest();
    try {
      const res = await firstValueFrom(this.api.submit(body));
      this.terminal.set({
        device_token: res.terminal.device_token,
        terminal_id: res.terminal.terminal_id,
        register_id: res.register_id,
        branch_id: res.branch_id,
      });
      this.status.markCompleted();
      await this.signInAsAdmin(body.admin.username, body.admin.password);
    } catch (e) {
      this.busy.set(false);
      this.onError(e);
    }
  }

  private async signInAsAdmin(username: string, password: string): Promise<void> {
    try {
      // The device token is attached by the interceptor, so this is a terminal session.
      const tokens = await firstValueFrom(this.session.login(username, password));
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('setup.done.title'),
        detail: this.i18n.translate('setup.done.terminalNotice'),
        life: 12000,
      });
      await this.session.navigateAfterLogin(tokens);
    } catch {
      this.toast.add({
        severity: 'warn',
        summary: this.i18n.translate('setup.done.title'),
        detail: this.i18n.translate('setup.done.loginFailed'),
        life: 10000,
      });
      await this.router.navigateByUrl('/auth/login');
    }
  }

  private onError(e: unknown): void {
    if (!isApiError(e)) {
      this.error.set(this.i18n.translate('errors.generic.title'));
      return;
    }
    if (e.code === 'SETUP_ALREADY_COMPLETED') {
      this.status.markCompleted();
      this.toast.add({
        severity: 'info',
        summary: this.i18n.translate('setup.errors.alreadyCompleted'),
        life: 8000,
      });
      void this.router.navigateByUrl('/auth/login');
      return;
    }
    let fieldErrors: FieldError[] = e.fieldErrors;
    if (!fieldErrors.length && e.code && CODE_FIELD[e.code]) {
      fieldErrors = [
        { field: CODE_FIELD[e.code], code: e.code, message: e.problem.detail ?? e.code },
      ];
    }
    if (fieldErrors.length) {
      const { unmapped } = applyApiErrors(this.form, fieldErrors);
      const key = firstServerErrorKey(this.form);
      if (key) this.step.set(STEP_OF[key] ?? 1);
      if (unmapped.length) this.error.set(unmapped.map((u) => u.message).join(' '));
      return;
    }
    this.error.set(
      e.status === 0
        ? this.i18n.translate('errors.network.detail')
        : (e.problem.detail ?? e.problem.title ?? this.i18n.translate('errors.generic.title')),
    );
  }

  private applyCountryDefaults(cc: string): void {
    const d = COUNTRY_DEFAULTS[cc];
    const b = this.form.controls.business.controls;
    if (!d) return;
    if (!b.base_currency.dirty && this.currencies().some((c) => c.code === d.currency))
      b.base_currency.setValue(d.currency);
    if (!b.timezone.dirty) b.timezone.setValue(d.timezone);
    if (!b.locale.dirty) b.locale.setValue(d.locale);
  }

  private toRequest(): SetupRequest {
    const v = this.form.getRawValue();
    const opt = (s: string) => (s.trim() ? s.trim() : undefined);
    const prune = <T extends object>(o: T): T | undefined => {
      const entries = Object.entries(o).filter(([, x]) => x !== undefined);
      return entries.length ? (Object.fromEntries(entries) as T) : undefined;
    };
    const b = v.business;
    return {
      business: {
        legal_name: b.legal_name.trim(),
        trade_name: opt(b.trade_name),
        tax_id: b.tax_id.trim(),
        address: opt(b.address),
        city: opt(b.city),
        country_code: b.country_code,
        base_currency: b.base_currency,
        timezone: b.timezone,
        locale: b.locale,
        prices_include_tax: b.prices_include_tax,
        rounding_mode: b.rounding_mode,
        // JSON number (the only monetary-like value that is not a string).
        cash_rounding_increment: b.cash_rounding_increment ?? undefined,
      },
      admin: {
        username: v.admin.username.trim().toLowerCase(),
        full_name: v.admin.full_name.trim(),
        email: opt(v.admin.email),
        password: v.admin.password,
        pin: opt(v.admin.pin),
      },
      branch: prune({
        name: opt(v.branch.name),
        address: opt(v.branch.address),
        phone: opt(v.branch.phone),
      }),
      register: prune({ name: opt(v.register.name), ticket_prefix: opt(v.register.ticket_prefix) }),
    };
  }
}
