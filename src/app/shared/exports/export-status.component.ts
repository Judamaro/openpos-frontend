// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { ProgressBarModule } from 'primeng/progressbar';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { ExportState } from './export-job-poller';

/**
 * Progress/result of an asynchronous export (`ExportJobPoller.state`). Renders nothing while idle.
 * Emits `cancelExport` (stop following the job) and `retryExport` (ask for the export again after a failure/expiry).
 */
@Component({
  selector: 'app-export-status',
  imports: [TranslocoPipe, ButtonModule, MessageModule, ProgressBarModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (state().phase) {
      @case ('polling') {
        <div class="export-status" role="status" data-testid="export-status">
          <span>{{ 'exports.generating' | transloco }}{{ rows() }}</span>
          <p-progressbar mode="indeterminate" styleClass="export-bar" />
          <p-button
            type="button"
            severity="secondary"
            [text]="true"
            size="small"
            [label]="'common.cancel' | transloco"
            data-testid="export-cancel"
            (onClick)="cancelExport.emit()"
          />
        </div>
      }
      @case ('downloading') {
        <p-message severity="info" data-testid="export-status">{{
          'exports.downloading' | transloco
        }}</p-message>
      }
      @case ('done') {
        <p-message severity="success" data-testid="export-status">{{
          'exports.done' | transloco
        }}</p-message>
      }
      @case ('cancelled') {
        <p-message severity="secondary" data-testid="export-status">{{
          'exports.cancelled' | transloco
        }}</p-message>
      }
      @case ('expired') {
        <p-message severity="warn" data-testid="export-status">
          {{ 'exports.expired' | transloco }}
          <p-button
            type="button"
            severity="secondary"
            [text]="true"
            size="small"
            [label]="'exports.retry' | transloco"
            data-testid="export-retry"
            (onClick)="retryExport.emit()"
          />
        </p-message>
      }
      @case ('failed') {
        <p-message severity="error" data-testid="export-status">
          {{ 'exports.failed' | transloco }} {{ detail() }}
          <p-button
            type="button"
            severity="secondary"
            [text]="true"
            size="small"
            [label]="'exports.retry' | transloco"
            data-testid="export-retry"
            (onClick)="retryExport.emit()"
          />
        </p-message>
      }
      @case ('error') {
        <p-message severity="error" data-testid="export-status">{{ detail() }}</p-message>
      }
    }
  `,
  styles: `
    .export-status {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.75rem;
    }
    .export-status :where(p-progressbar) {
      flex: 1 1 8rem;
      min-width: 6rem;
    }
  `,
})
export class ExportStatusComponent {
  private readonly i18n = inject(TranslocoService);

  readonly state = input.required<ExportState>();
  readonly cancelExport = output();
  readonly retryExport = output();

  protected readonly rows = computed(() => {
    const n = this.state().job?.row_count;
    return n ? ` (${n})` : '';
  });
  protected readonly detail = computed(() => {
    const { phase, error } = this.state();
    if (phase === 'failed') return typeof error === 'string' ? error : '';
    return error ? apiErrorMessage(this.i18n, error) : '';
  });
}
