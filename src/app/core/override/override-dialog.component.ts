// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { isApiError } from '@core/api/problem';
import { overrideActionKey } from './override-actions';
import { OverrideService } from './override.service';

/** Modal asking a supervisor for username + PIN. Mounted once in the app root. */
@Component({
  selector: 'app-override-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    DialogModule,
    ButtonModule,
    InputTextModule,
    MessageModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [visible]="open()"
      (visibleChange)="!$event && cancel()"
      [modal]="true"
      [closable]="!busy()"
      [draggable]="false"
      [header]="'override.title' | transloco"
      [style]="{ width: 'min(94vw, 26rem)' }"
    >
      <form [formGroup]="form" (ngSubmit)="submit()" class="ov">
        <div class="ov__intro">
          <p>{{ 'override.intro' | transloco }}</p>
          <strong data-testid="override-action">{{ action() | transloco }}</strong>
          @if (service.prompt()?.detail; as detail) {
            <p class="ov__detail" data-testid="override-detail">{{ detail }}</p>
          }
        </div>
        <label class="ov__field">
          <span>{{ 'override.supervisor' | transloco }}</span>
          <input
            pInputText
            formControlName="username"
            autocomplete="off"
            autocapitalize="none"
            data-testid="override-username"
          />
        </label>
        <label class="ov__field">
          <span>{{ 'override.pin' | transloco }}</span>
          <input
            pInputText
            type="password"
            inputmode="numeric"
            maxlength="6"
            formControlName="pin"
            autocomplete="off"
            data-testid="override-pin"
          />
        </label>
        @if (error()) {
          <p-message severity="error" data-testid="override-error">{{ error()! }}</p-message>
        }
        <div class="ov__actions">
          <p-button
            type="button"
            [label]="'common.cancel' | transloco"
            severity="secondary"
            [text]="true"
            [disabled]="busy()"
            (onClick)="cancel()"
          />
          <p-button
            type="submit"
            [label]="'override.authorize' | transloco"
            [loading]="busy()"
            [disabled]="form.invalid"
            data-testid="override-submit"
          />
        </div>
      </form>
    </p-dialog>
  `,
  styles: `
    .ov {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }
    .ov__intro {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .ov__intro p {
      margin: 0;
      color: var(--p-text-muted-color);
    }
    .ov__intro .ov__detail {
      color: var(--p-text-color);
    }
    .ov__field {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }
    .ov__actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class OverrideDialogComponent {
  protected readonly service = inject(OverrideService);
  private readonly i18n = inject(TranslocoService);

  /** The action in words; the code of a permission says nothing to whoever is at the till. */
  protected readonly action = computed(() => overrideActionKey(this.service.prompt()?.permission));
  protected readonly open = computed(() => this.service.prompt() !== null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = new FormGroup({
    username: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    pin: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^\d{4,6}$/)],
    }),
  });

  protected submit(): void {
    if (this.form.invalid || this.busy()) return;
    if (this.service.dropInactive()) {
      this.reset();
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    const { username, pin } = this.form.getRawValue();
    this.service.authorize(username, pin).subscribe({
      next: (token) => {
        this.reset();
        this.service.complete(token);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.form.controls.pin.reset('');
        const code = isApiError(e) ? e.code : undefined;
        this.error.set(
          code === 'OVERRIDE_INVALID'
            ? this.i18n.translate('override.invalid')
            : code === 'PIN_LOCKED_ON_TERMINAL'
              ? this.i18n.translate('override.locked')
              : ((isApiError(e) ? e.problem.detail : undefined) ??
                this.i18n.translate('errors.generic.title')),
        );
      },
    });
  }

  protected cancel(): void {
    if (this.busy()) return;
    this.reset();
    this.service.complete(null);
  }

  private reset(): void {
    this.busy.set(false);
    this.error.set(null);
    this.form.reset();
  }
}
