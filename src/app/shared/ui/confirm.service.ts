// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { ConfirmationService } from 'primeng/api';

export interface ConfirmOptions {
  /** Already translated body. */
  message: string;
  /** Already translated header; defaults to `common.confirm`. */
  header?: string;
  /** Style the accept button as destructive. */
  danger?: boolean;
  acceptLabel?: string;
  /** Already translated; defaults to `common.cancel`. */
  rejectLabel?: string;
  /** Opens with the focus on the button that changes nothing: a stray Enter does no harm. */
  focusReject?: boolean;
}

/**
 * Promise-based wrapper over PrimeNG's `ConfirmationService`; the single `<p-confirmdialog>` lives in the app root.
 *
 * @example if (await this.confirm.ask({ message: t('x'), danger: true })) { ... }
 */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  private readonly confirmation = inject(ConfirmationService);
  private readonly i18n = inject(TranslocoService);

  ask(o: ConfirmOptions): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      this.confirmation.confirm({
        header: o.header ?? this.i18n.translate('common.confirm'),
        message: o.message,
        icon: o.danger ? 'pi pi-exclamation-triangle' : 'pi pi-question-circle',
        acceptLabel: o.acceptLabel ?? this.i18n.translate('common.accept'),
        rejectLabel: o.rejectLabel ?? this.i18n.translate('common.cancel'),
        defaultFocus: o.focusReject ? 'reject' : 'accept',
        acceptButtonProps: { severity: o.danger ? 'danger' : 'primary' },
        rejectButtonProps: { severity: 'secondary', outlined: true },
        accept: () => resolve(true),
        reject: () => resolve(false),
      });
    });
  }
}
