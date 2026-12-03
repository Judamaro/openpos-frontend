// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { FluidModule } from 'primeng/fluid';
import { MessageModule } from 'primeng/message';
import { ProgressBarModule } from 'primeng/progressbar';
import { SelectModule } from 'primeng/select';
import { Subscription, firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { saveResponse } from '@shared/util/download';
import { ImportRowsComponent } from '../components/import-rows.component';
import { IMPORT_MAX_BYTES, ImportsApi, validateImportFile } from '../data/imports.api';
import { canApply, hasErrorReport, pollImport, stepOf } from '../data/import-flow';
import { ImportJob, ImportMode } from '../data/models';

/** CAT-03: two-phase product CSV import (upload + validation, then apply). */
@Component({
  selector: 'app-import-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    CheckboxModule,
    FluidModule,
    MessageModule,
    ProgressBarModule,
    SelectModule,
    PageHeaderComponent,
    StatusTagComponent,
    ImportRowsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'catalog.import.title' | transloco"
      [subtitle]="'catalog.import.subtitle' | transloco"
    >
      <p-button
        icon="pi pi-file"
        severity="secondary"
        [outlined]="true"
        [label]="'catalog.import.template' | transloco"
        data-testid="import-template"
        (onClick)="downloadTemplate()"
      />
    </app-page-header>

    @if (error()) {
      <p-message severity="error" data-testid="import-error">{{ error() }}</p-message>
    }

    @switch (step()) {
      @case ('upload') {
        <section class="panel form-stack" data-testid="import-step-upload">
          <h2>{{ 'catalog.import.step1' | transloco }}</h2>
          <div class="form-field">
            <label for="imp-file">{{ 'catalog.import.file' | transloco }}</label>
            <input
              id="imp-file"
              type="file"
              accept=".csv,text/csv"
              data-testid="import-file"
              (change)="onFile($event)"
            />
            <small class="field-hint">{{
              'catalog.import.fileHint' | transloco: { mb: maxMb }
            }}</small>
          </div>
          <p-fluid>
            <div class="form-grid">
              <div class="form-field">
                <label for="imp-mode">{{ 'catalog.import.mode' | transloco }}</label>
                <p-select
                  inputId="imp-mode"
                  [options]="modeOptions()"
                  optionLabel="label"
                  optionValue="value"
                  [(ngModel)]="mode"
                  appendTo="body"
                />
              </div>
              <div class="form-field">
                <label for="imp-delim">{{ 'catalog.import.delimiter' | transloco }}</label>
                <p-select
                  inputId="imp-delim"
                  [options]="delimiterOptions()"
                  optionLabel="label"
                  optionValue="value"
                  [(ngModel)]="delimiter"
                  appendTo="body"
                />
              </div>
            </div>
          </p-fluid>
          <div class="check">
            <p-checkbox [(ngModel)]="skipInvalid" [binary]="true" inputId="imp-skip" />
            <label for="imp-skip">{{ 'catalog.import.skipInvalid' | transloco }}</label>
          </div>
          <div class="check">
            <p-checkbox [(ngModel)]="createCategories" [binary]="true" inputId="imp-cats" />
            <label for="imp-cats">{{ 'catalog.import.createCategories' | transloco }}</label>
          </div>
          <div>
            <p-button
              icon="pi pi-upload"
              [label]="'catalog.import.upload' | transloco"
              [disabled]="!file()"
              [loading]="busy()"
              data-testid="import-upload"
              (onClick)="upload()"
            />
          </div>
        </section>
      }
      @default {
        @if (job(); as j) {
          <section class="panel form-stack" data-testid="import-step-job">
            <div class="head">
              <h2>{{ 'catalog.import.step2' | transloco }}</h2>
              <app-status-tag
                [status]="j.status"
                [label]="'catalog.import.status.' + j.status | transloco"
              />
            </div>
            @if (step() === 'validating' || step() === 'applying') {
              <p-progressbar mode="indeterminate" [style]="{ height: '6px' }" />
              <small class="field-hint">{{
                (step() === 'validating' ? 'catalog.import.validating' : 'catalog.import.applying')
                  | transloco
              }}</small>
            }
            @if (step() === 'failed' && j.failure_reason) {
              <p-message severity="error">{{ j.failure_reason }}</p-message>
            }
            <dl class="counters" data-testid="import-counters">
              <div>
                <dt>{{ 'catalog.import.total' | transloco }}</dt>
                <dd>{{ j.total_rows }}</dd>
              </div>
              <div>
                <dt>{{ 'catalog.import.valid' | transloco }}</dt>
                <dd>{{ j.valid_rows }}</dd>
              </div>
              <div>
                <dt>{{ 'catalog.import.errors' | transloco }}</dt>
                <dd>{{ j.error_rows }}</dd>
              </div>
              <div>
                <dt>{{ 'catalog.import.warnings' | transloco }}</dt>
                <dd>{{ j.warning_rows }}</dd>
              </div>
            </dl>
            @if (step() === 'completed' || (step() === 'failed' && j.finished_at)) {
              <dl class="counters" data-testid="import-result">
                <div>
                  <dt>{{ 'catalog.import.created' | transloco }}</dt>
                  <dd>{{ j.created_rows }}</dd>
                </div>
                <div>
                  <dt>{{ 'catalog.import.updated' | transloco }}</dt>
                  <dd>{{ j.updated_rows }}</dd>
                </div>
                <div>
                  <dt>{{ 'catalog.import.unchanged' | transloco }}</dt>
                  <dd>{{ j.unchanged_rows }}</dd>
                </div>
              </dl>
            }
            @if (step() === 'validated' && j.error_rows > 0 && !j.options.skip_invalid) {
              <p-message severity="warn">{{
                'catalog.import.blockedByErrors' | transloco
              }}</p-message>
            }
            @if (step() === 'validated' && j.error_rows > 0 && j.options.skip_invalid) {
              <p-message severity="info">{{
                'catalog.import.willSkip' | transloco: { n: j.error_rows }
              }}</p-message>
            }
            @if (step() === 'validated') {
              <app-import-rows
                [jobId]="j.id"
                [initialStatus]="
                  j.error_rows > 0 ? 'ERROR' : j.warning_rows > 0 ? 'WARNING' : 'ALL'
                "
              />
            }
            <div class="toolbar">
              @if (reportAvailable()) {
                <p-button
                  icon="pi pi-download"
                  severity="secondary"
                  [outlined]="true"
                  [label]="'catalog.import.errorsCsv' | transloco"
                  data-testid="import-errors-csv"
                  (onClick)="downloadErrors()"
                />
              }
              @if (step() === 'validated') {
                <p-button
                  icon="pi pi-check"
                  [label]="'catalog.import.apply' | transloco"
                  [disabled]="!applicable()"
                  [loading]="busy()"
                  data-testid="import-apply"
                  (onClick)="apply()"
                />
              }
              @if (step() === 'completed') {
                <p-button
                  icon="pi pi-tags"
                  [label]="'catalog.import.viewProducts' | transloco"
                  routerLink="/catalog/products"
                />
              }
              @if (step() !== 'validating' && step() !== 'applying') {
                <p-button
                  icon="pi pi-refresh"
                  severity="secondary"
                  [text]="true"
                  [label]="'catalog.import.another' | transloco"
                  data-testid="import-reset"
                  (onClick)="reset()"
                />
              }
            </div>
          </section>
        }
      }
    }
  `,
  styles: `
    h2 {
      margin: 0;
      font-size: 1.125rem;
    }
    .head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
    }
    .check {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .counters {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.75rem;
      margin: 0;
    }
    @media (min-width: 768px) {
      .counters {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }
    }
    .counters > div {
      padding: 0.75rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
    }
    .counters dt {
      color: var(--p-text-muted-color);
    }
    .counters dd {
      margin: 0;
      font-size: 1.5rem;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class ImportPage {
  private readonly api = inject(ImportsApi);
  private readonly i18n = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly maxMb = IMPORT_MAX_BYTES / 1024 / 1024;
  protected readonly file = signal<File | null>(null);
  protected readonly job = signal<ImportJob | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected mode: ImportMode = 'UPSERT';
  protected delimiter: ',' | ';' = ',';
  protected skipInvalid = false;
  protected createCategories = false;

  protected readonly step = computed(() => stepOf(this.job()));
  protected readonly applicable = computed(() => canApply(this.job()));
  protected readonly reportAvailable = computed(() => hasErrorReport(this.job()));

  protected readonly modeOptions = computed(() =>
    (['CREATE_ONLY', 'UPDATE_ONLY', 'UPSERT'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`catalog.import.modes.${value}`),
    })),
  );
  protected readonly delimiterOptions = computed(() => [
    { value: ',', label: this.i18n.translate('catalog.import.delimiters.comma') },
    { value: ';', label: this.i18n.translate('catalog.import.delimiters.semicolon') },
  ]);

  private polling?: Subscription;

  constructor() {
    this.destroyRef.onDestroy(() => this.polling?.unsubscribe());
  }

  protected onFile(ev: Event): void {
    const f = (ev.target as HTMLInputElement).files?.[0] ?? null;
    this.error.set(null);
    if (f && validateImportFile(f)) {
      this.file.set(null);
      this.error.set(this.i18n.translate('apiErrors.FILE_TOO_LARGE'));
      (ev.target as HTMLInputElement).value = '';
      return;
    }
    this.file.set(f);
  }

  protected async upload(): Promise<void> {
    const f = this.file();
    if (!f || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const job = await firstValueFrom(
        this.api.upload(f, {
          mode: this.mode,
          delimiter: this.delimiter,
          skipInvalid: this.skipInvalid,
          createMissingCategories: this.createCategories,
        }),
      );
      this.job.set(job);
      this.track(job, 'validate');
    } catch (e) {
      // FILE_TOO_LARGE / INVALID_ENCODING / MISSING_HEADER are rejected synchronously at upload.
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }

  protected async apply(): Promise<void> {
    const j = this.job();
    if (!j || !canApply(j) || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const applying = await firstValueFrom(this.api.apply(j.id));
      this.job.set(applying);
      this.track(applying, 'apply');
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e)); // e.g. JOB_ALREADY_APPLIED
    } finally {
      this.busy.set(false);
    }
  }

  private track(job: ImportJob, phase: 'validate' | 'apply'): void {
    this.polling?.unsubscribe();
    this.polling = pollImport(() => this.api.get(job.id), phase)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (j) => this.job.set(j),
        error: (e) => this.error.set(apiErrorMessage(this.i18n, e)),
      });
  }

  protected reset(): void {
    this.polling?.unsubscribe();
    this.job.set(null);
    this.file.set(null);
    this.error.set(null);
  }

  protected async downloadErrors(): Promise<void> {
    const j = this.job();
    if (!j) return;
    try {
      saveResponse(await firstValueFrom(this.api.errorsCsv(j.id)), `import-${j.id}-errors.csv`);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }

  protected async downloadTemplate(): Promise<void> {
    try {
      saveResponse(await firstValueFrom(this.api.template()), 'products-template.csv');
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }
}
