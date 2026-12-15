// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TagModule } from 'primeng/tag';

type Severity = 'success' | 'info' | 'warn' | 'danger' | 'secondary' | 'contrast';

const SEVERITY: Record<string, Severity> = {
  ACTIVE: 'success',
  OPEN: 'success',
  COMPLETED: 'success',
  POSTED: 'success',
  PRINTED: 'success',
  VALIDATED: 'info',
  SUBMITTED: 'info',
  DRAFT: 'secondary',
  PENDING: 'secondary',
  UPLOADED: 'secondary',
  PROCESSING: 'info',
  VALIDATING: 'info',
  APPLYING: 'info',
  CLOSING: 'warn',
  PENDING_APPROVAL: 'warn',
  ARCHIVED: 'secondary',
  INACTIVE: 'secondary',
  DISABLED: 'secondary',
  VOIDED: 'danger',
  REVERSED: 'danger',
  FAILED: 'danger',
  CANCELLED: 'danger',
  EXPIRED: 'warn',
  LOCKED: 'danger',
  VALID: 'success',
  ERROR: 'danger',
  WARNING: 'warn',
};

/** Colored tag for a backend status code. `label` defaults to the raw status (callers normally pass a translated label). */
@Component({
  selector: 'app-status-tag',
  imports: [TagModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p-tag [value]="label() ?? status()" [severity]="severity()" />`,
})
export class StatusTagComponent {
  readonly status = input.required<string>();
  readonly label = input<string>();
  readonly severity = computed<Severity>(
    () => SEVERITY[this.status().toUpperCase()] ?? 'secondary',
  );
}
