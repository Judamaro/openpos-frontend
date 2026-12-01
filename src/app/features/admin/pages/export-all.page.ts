// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { firstValueFrom } from 'rxjs';
import { ExportJobPoller } from '@shared/exports/export-job-poller';
import { ExportStatusComponent } from '@shared/exports/export-status.component';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { ExportAllApi } from '../data/export-all.api';

/** Backend validation: a password, when given, is 10 to 128 characters. */
export const EXPORT_PASSWORD_MIN = 10;
export const EXPORT_PASSWORD_MAX = 128;

/** OSS-05: full data export (ZIP of CSVs + manifest + assets), optionally encrypted with a password. */
@Component({
  selector: 'app-export-all-page',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    PasswordModule,
    ExportStatusComponent,
    PageHeaderComponent,
  ],
  providers: [ExportJobPoller],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.exportAll.title' | transloco"
      [subtitle]="'admin.exportAll.subtitle' | transloco"
    />
    <div class="panel form-stack">
      <p>{{ 'admin.exportAll.description' | transloco }}</p>
      @if (error()) {
        <p-message severity="error" data-testid="export-all-error">{{ error() }}</p-message>
      }
      <div class="form-field">
        <label for="ea-password">{{ 'admin.exportAll.password' | transloco }}</label>
        <p-password
          inputId="ea-password"
          [ngModel]="password()"
          (ngModelChange)="password.set($event ?? '')"
          [feedback]="false"
          [toggleMask]="true"
          [fluid]="true"
          autocomplete="new-password"
          data-testid="export-all-password"
        />
        <small class="field-hint">{{ 'admin.exportAll.passwordHint' | transloco }}</small>
        @if (passwordInvalid()) {
          <small class="invalid" role="alert">{{
            'admin.exportAll.passwordLength' | transloco
          }}</small>
        }
      </div>
      <div class="actions">
        <p-button
          type="button"
          icon="pi pi-download"
          [label]="'admin.exportAll.start' | transloco"
          [loading]="starting()"
          [disabled]="passwordInvalid() || running()"
          data-testid="export-all-start"
          (onClick)="start()"
        />
      </div>
      <app-export-status
        [state]="poller.state()"
        (cancelExport)="poller.cancel()"
        (retryExport)="start()"
      />
    </div>
  `,
  styles: `
    .actions {
      display: flex;
    }
    .invalid {
      color: var(--app-danger-text);
    }
  `,
})
export class ExportAllPage {
  private readonly api = inject(ExportAllApi);
  private readonly i18n = inject(TranslocoService);
  protected readonly poller = inject(ExportJobPoller);

  protected readonly password = signal('');
  protected readonly starting = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly passwordInvalid = computed(() => {
    const n = this.password().length;
    return n > 0 && (n < EXPORT_PASSWORD_MIN || n > EXPORT_PASSWORD_MAX);
  });
  protected readonly running = computed(() => {
    const p = this.poller.state().phase;
    return p === 'polling' || p === 'downloading';
  });

  protected async start(): Promise<void> {
    if (this.starting() || this.passwordInvalid() || this.running()) return;
    this.starting.set(true);
    this.error.set(null);
    this.poller.reset();
    try {
      const job = await firstValueFrom(this.api.start(this.password() || undefined));
      const stamp = new Date().toISOString().slice(0, 10);
      this.poller.start(job.job_id, `openpos-export-${stamp}.zip`);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.starting.set(false);
    }
  }
}
