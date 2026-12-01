// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { copyText } from '@shared/util/clipboard';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';

/**
 * Shows the API key secret exactly once. The secret is an input owned by the page (`SecretOnce`); closing the dialog
 * emits `dismissed` and the page wipes it, so it can never be shown again. Not closable by mask click or Escape
 * so it is not lost by accident: the user must press the explicit button.
 */
@Component({
  selector: 'app-api-key-secret-dialog',
  imports: [TranslocoPipe, ButtonModule, DialogModule, MessageModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [visible]="secret() !== null"
      [modal]="true"
      [closable]="false"
      [closeOnEscape]="false"
      [dismissableMask]="false"
      [header]="'admin.apiKeys.secret.title' | transloco"
      [style]="{ width: '40rem' }"
      [breakpoints]="breakpoints"
      data-testid="api-key-secret-dialog"
    >
      <div class="form-stack">
        <p-message severity="warn">{{ 'admin.apiKeys.secret.warning' | transloco }}</p-message>
        <div class="secret">
          <code data-testid="api-key-secret" tabindex="0">{{ secret() }}</code>
          <p-button
            type="button"
            icon="pi pi-copy"
            severity="secondary"
            [outlined]="true"
            [label]="(copied() ? 'common.copied' : 'common.copy') | transloco"
            [ariaLabel]="'admin.apiKeys.secret.copy' | transloco"
            data-testid="api-key-copy"
            (onClick)="copy()"
          />
        </div>
        <div class="actions">
          <p-button
            type="button"
            [label]="'admin.apiKeys.secret.done' | transloco"
            data-testid="api-key-secret-close"
            (onClick)="dismissed.emit()"
          />
        </div>
      </div>
    </p-dialog>
  `,
  styles: `
    .secret {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }
    .secret code {
      flex: 1 1 14rem;
      padding: 0.6rem 0.75rem;
      background: var(--p-content-hover-background);
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      overflow-wrap: anywhere;
      user-select: all;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
    }
  `,
})
export class ApiKeySecretDialogComponent {
  /** The secret, or null while the dialog is closed. */
  readonly secret = input<string | null>(null);
  readonly dismissed = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly copied = signal(false);

  protected async copy(): Promise<void> {
    const s = this.secret();
    if (s && (await copyText(s))) {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    }
  }
}
