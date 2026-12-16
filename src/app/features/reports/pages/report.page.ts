// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { MultiSelectModule } from 'primeng/multiselect';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { Subscription } from 'rxjs';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { CollapsiblePanelComponent } from '@shared/ui/collapsible-panel/collapsible-panel.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { ReportExportBarComponent } from '../components/report-export-bar.component';
import { dimensionLabel } from '../data/report-format';
import {
  DEFAULT_DIMENSIONS,
  DEFAULT_METRICS,
  DIMENSIONS,
  MAX_DIMENSIONS,
  METRICS,
  ReportBasis,
  ReportFilters,
  ReportKind,
  ReportResult,
  metricKind,
} from '../data/report-models';
import {
  ExportChoice,
  ReportFilterError,
  buildReportParams,
  defaultRange,
  validateReportFilters,
} from '../data/report-query';
import { ReportsApi } from '../data/reports.api';

/** REP-01 (sales) and REP-02 (payments): filters, grouped table with totals, CSV/PDF export. */
@Component({
  selector: 'app-report-page',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    InputTextModule,
    MessageModule,
    MultiSelectModule,
    SelectModule,
    TableModule,
    EmptyStateComponent,
    MoneyPipe,
    CollapsiblePanelComponent,
    PageHeaderComponent,
    QtyPipe,
    ReportExportBarComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'reports.' + kind + '.title' | transloco"
      [subtitle]="'reports.' + kind + '.subtitle' | transloco"
    />

    <app-collapsible-panel
      [title]="'reports.filters.title' | transloco"
      icon="pi-filter"
      [summary]="filtersSummary()"
      testId="report-filters"
      [(open)]="filtersOpen"
    >
      <form
        class="filters"
        [formGroup]="form"
        (ngSubmit)="submit()"
        novalidate
        data-testid="report-filters"
      >
        <div class="form-field">
          <label for="rp-from">{{ 'reports.filters.from' | transloco }}</label>
          <input
            id="rp-from"
            type="date"
            pInputText
            formControlName="from"
            data-testid="report-from"
          />
        </div>
        <div class="form-field">
          <label for="rp-to">{{ 'reports.filters.to' | transloco }}</label>
          <input id="rp-to" type="date" pInputText formControlName="to" data-testid="report-to" />
        </div>
        <div class="form-field">
          <label for="rp-group">{{ 'reports.filters.groupBy' | transloco }}</label>
          <p-multiselect
            inputId="rp-group"
            formControlName="groupBy"
            [options]="dimensionOptions()"
            optionLabel="label"
            optionValue="value"
            [selectionLimit]="maxDimensions"
            [showToggleAll]="false"
            display="comma"
            appendTo="body"
            data-testid="report-group-by"
          />
          <small class="field-hint">{{ 'reports.filters.groupByHint' | transloco }}</small>
        </div>
        <div class="form-field">
          <label for="rp-metrics">{{ 'reports.filters.metrics' | transloco }}</label>
          <p-multiselect
            inputId="rp-metrics"
            formControlName="metrics"
            [options]="metricOptions()"
            optionLabel="label"
            optionValue="value"
            display="comma"
            appendTo="body"
            data-testid="report-metrics"
          />
        </div>
        <div class="form-field">
          <label for="rp-basis">{{ 'reports.filters.basis' | transloco }}</label>
          <p-select
            inputId="rp-basis"
            formControlName="basis"
            [options]="basisOptions()"
            optionLabel="label"
            optionValue="value"
            appendTo="body"
            data-testid="report-basis"
          />
        </div>
        @if (scope.canChoose()) {
          <div class="form-field">
            <label for="rp-branch">{{ 'reports.filters.branch' | transloco }}</label>
            <p-select
              inputId="rp-branch"
              formControlName="branchId"
              [options]="branchOptions()"
              optionLabel="label"
              optionValue="value"
              appendTo="body"
              data-testid="report-branch"
            />
          </div>
        }
        <div class="actions">
          <p-button
            type="submit"
            icon="pi pi-search"
            [label]="'reports.filters.run' | transloco"
            [loading]="loading()"
            [disabled]="!!formError()"
            data-testid="report-run"
          />
        </div>
        @if (formError(); as key) {
          <small class="err wide" role="alert" data-testid="report-form-error">{{
            'reports.errors.' + key | transloco
          }}</small>
        }
      </form>
    </app-collapsible-panel>

    @if (error()) {
      <p-message severity="error" data-testid="report-error">{{ error() }}</p-message>
    }

    @if (result(); as r) {
      <div class="panel result" data-testid="report-result">
        <div class="result__head">
          <span class="field-hint">{{ r.from }} → {{ r.to }} · {{ r.currency }}</span>
          <app-report-export-bar
            [path]="'/reports/' + kind"
            [filters]="exportParams()"
            [stem]="kind + '_' + r.from + '_' + r.to"
          />
        </div>
        <p-table [value]="r.data" styleClass="stack-table" data-testid="report-table">
          <ng-template #header>
            <tr>
              @for (c of columns(); track c.id) {
                <th [class.num]="c.kind !== 'dimension'">{{ c.label }}</th>
              }
            </tr>
          </ng-template>
          <ng-template #body let-row>
            <tr data-testid="report-row">
              @for (c of columns(); track c.id) {
                <td [class.num]="c.kind !== 'dimension'" [attr.data-label]="c.label">
                  @switch (c.kind) {
                    @case ('money') {
                      {{ str(row[c.id]) | money: r.currency : minorUnits() }}
                    }
                    @case ('quantity') {
                      {{ str(row[c.id]) | qty }}
                    }
                    @case ('count') {
                      {{ row[c.id] }}
                    }
                    @default {
                      {{ dim(c.id, row) }}
                    }
                  }
                </td>
              }
            </tr>
          </ng-template>
          <ng-template #footer>
            <tr class="totals" data-testid="report-totals">
              @for (c of columns(); track c.id; let i = $index) {
                <td [class.num]="c.kind !== 'dimension'" [attr.data-label]="c.label">
                  @switch (c.kind) {
                    @case ('money') {
                      {{ str(r.totals[c.id]) | money: r.currency : minorUnits() }}
                    }
                    @case ('quantity') {
                      {{ str(r.totals[c.id]) | qty }}
                    }
                    @case ('count') {
                      {{ r.totals[c.id] }}
                    }
                    @default {
                      @if (i === 0) {
                        {{ 'reports.totals' | transloco }}
                      }
                    }
                  }
                </td>
              }
            </tr>
          </ng-template>
          <ng-template #emptymessage
            ><tr>
              <td colspan="100" class="table-empty">
                <app-empty-state icon="pi-chart-bar" [title]="'reports.empty' | transloco" />
              </td></tr
          ></ng-template>
        </p-table>
      </div>
    }
  `,
  styles: `
    .filters {
      display: grid;
      grid-template-columns: 1fr;
      gap: 0.75rem 1rem;
      @media (min-width: 768px) {
        grid-template-columns: repeat(3, 1fr);
      }
    }
    .actions {
      display: flex;
      align-items: flex-end;
    }
    .wide {
      grid-column: 1 / -1;
    }
    .err {
      color: var(--app-danger-text);
    }
    .result__head {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 0.75rem;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .totals td {
      font-weight: 600;
    }
  `,
})
export class ReportPage implements OnInit, OnDestroy {
  private readonly api = inject(ReportsApi);
  private readonly settings = inject(BusinessSettingsStore);
  private readonly i18n = inject(TranslocoService);
  protected readonly scope = inject(BranchScope);

  protected readonly kind = inject(ActivatedRoute).snapshot.data['kind'] as ReportKind;
  protected readonly maxDimensions = MAX_DIMENSIONS;
  protected readonly minorUnits = this.settings.minorUnits;

  protected readonly form = new FormGroup({
    from: new FormControl('', { nonNullable: true }),
    to: new FormControl('', { nonNullable: true }),
    groupBy: new FormControl<string[]>([...DEFAULT_DIMENSIONS[this.kind]], { nonNullable: true }),
    metrics: new FormControl<string[]>([...DEFAULT_METRICS[this.kind]], { nonNullable: true }),
    basis: new FormControl<ReportBasis>('sale_date', { nonNullable: true }),
    branchId: new FormControl<string | null>(null),
  });

  protected readonly loading = signal(false);
  protected readonly result = signal<ReportResult | null>(null);
  protected readonly error = signal<string | null>(null);
  private readonly applied = signal<ReportFilters | null>(null);
  private readonly formValue = signal<ReportFilters>(this.read());
  private sub?: Subscription;

  /** The key of the first client-side validation error (mirrors the backend), or null. */
  protected readonly formError = computed<ReportFilterError | null>(() =>
    validateReportFilters(this.kind, this.formValue()),
  );

  protected readonly dimensionOptions = computed(() =>
    DIMENSIONS[this.kind].map((value) => ({
      value,
      label: this.i18n.translate(`reports.dimension.${value}`),
    })),
  );
  protected readonly metricOptions = computed(() =>
    METRICS[this.kind].map((value) => ({
      value,
      label: this.i18n.translate(`reports.metric.${value}`),
    })),
  );
  protected readonly basisOptions = computed(() =>
    (['sale_date', 'accounting_date'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`reports.basis.${value}`),
    })),
  );
  protected readonly branchOptions = computed(() => [
    { value: null as string | null, label: this.i18n.translate('reports.filters.allBranches') },
    ...this.scope.branches().map((b) => ({ value: b.id as string | null, label: b.name })),
  ]);

  protected readonly columns = computed(() => {
    const r = this.result();
    if (!r) return [];
    return [
      ...r.group_by.map((id) => ({
        id,
        kind: 'dimension' as const,
        label: this.i18n.translate(`reports.dimension.${id}`),
      })),
      ...r.metrics.map((id) => ({
        id,
        kind: metricKind(id),
        label: this.i18n.translate(`reports.metric.${id}`),
      })),
    ];
  });

  /** Builds the export query from the filters of the last executed report (not from unsaved form edits). */
  protected readonly exportParams = computed(() => {
    const f = this.applied();
    return f ? (e: ExportChoice) => buildReportParams(f, e) : null;
  });

  constructor() {
    const { from, to } = defaultRange(this.settings.timezone());
    this.form.patchValue({ from, to });
    this.formValue.set(this.read());
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.formValue.set(this.read()));
  }

  ngOnInit(): void {
    this.scope.ensureLoaded();
    this.run();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  /** Filters start collapsed (they take most of a phone screen); running them collapses them again. */
  protected readonly filtersOpen = signal(false);
  protected readonly filtersSummary = computed(() => {
    const a = this.applied();
    return a ? `${a.from} → ${a.to}` : '';
  });

  protected submit(): void {
    this.run();
    if (this.loading()) this.filtersOpen.set(false);
  }

  protected run(): void {
    const filters = this.read();
    if (validateReportFilters(this.kind, filters)) return;
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.sub = this.api.report(this.kind, buildReportParams(filters)).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.result.set(r);
        this.applied.set(filters);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.error.set(apiErrorMessage(this.i18n, e));
      },
    });
  }

  protected str(v: string | number | null | undefined): string {
    return v === null || v === undefined ? '' : String(v);
  }

  protected dim(id: string, row: Record<string, string | number | null>): string {
    return dimensionLabel(id, row, this.settings.locale());
  }

  private read(): ReportFilters {
    const v = this.form.getRawValue();
    return { ...v, branchId: v.branchId ?? null };
  }
}
