// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { AuthStore } from '@core/auth/auth.store';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { ConfirmService } from '@shared/ui/confirm.service';
import { CurrentCashSessionStore } from './current-cash-session.store';

/**
 * "Liberar caja" (frees the OPEN session of the register from its cashier, without closing it) or "Tomar caja" (takes a
 * released one). Releasing needs `cash.session.release`, an admin's by default: whoever lacks it is asked for an admin PIN.
 */
@Component({
  selector: 'app-session-holder-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, TranslocoPipe],
  template: `
    @if (action() === 'release') {
      <p-button
        icon="pi pi-unlock"
        severity="warn"
        [outlined]="outlined()"
        [label]="'cash.release.cta' | transloco"
        [loading]="busy()"
        (onClick)="release()"
        data-testid="cash-release"
      />
    } @else if (canClaim()) {
      <p-button
        icon="pi pi-sign-in"
        [label]="'cash.released.claim' | transloco"
        [loading]="busy()"
        (onClick)="claim()"
        data-testid="cash-claim"
      />
    }
  `,
})
export class SessionHolderActionsComponent {
  private readonly store = inject(CurrentCashSessionStore);
  private readonly auth = inject(AuthStore);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly action = input.required<'release' | 'claim'>();
  readonly outlined = input(false);
  /** The session changed hands (released or taken). */
  readonly changed = output<void>();

  protected readonly busy = signal(false);
  protected readonly canClaim = computed(() => this.auth.hasPermission('cash.session.open'));

  protected async release(): Promise<void> {
    const name = this.store.holderName();
    const ok = await this.confirm.ask({
      header: this.i18n.translate('cash.release.title'),
      message: this.i18n.translate(name ? 'cash.release.confirm' : 'cash.release.confirmAnon', {
        name,
      }),
      acceptLabel: this.i18n.translate('cash.release.cta'),
      danger: true,
      focusReject: true,
    });
    if (!ok) return;
    await this.run(() => this.store.release(), 'cash.release.done');
  }

  protected claim(): Promise<void> {
    return this.run(() => this.store.claim(), 'cash.released.claimed');
  }

  private async run(fn: () => Promise<void>, done: string): Promise<void> {
    this.busy.set(true);
    try {
      await fn();
      this.toast.add({ severity: 'success', summary: this.i18n.translate(done), life: 3000 });
      this.changed.emit();
    } catch (e) {
      // A conflict means someone else got there first: show where the session stands now.
      if (isApiError(e) && e.status === 409) void this.store.refresh();
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
    } finally {
      this.busy.set(false);
    }
  }
}
