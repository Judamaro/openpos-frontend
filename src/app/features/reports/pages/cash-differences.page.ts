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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { Subscription } from 'rxjs';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { CollapsiblePanelComponent } from '@shared/ui/collapsible-panel/collapsible-panel.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { compareDecimals } from '@shared/util/decimal';
import { ReportExportBarComponent } from '../components/report-export-bar.component';
import {
  CashDifferencesByCashierReport,
  CashDifferencesReport,
  CashReportFilters,
} from '../data/report-models';
import {
  ExportChoice,
  RangeError,
  buildCashReportParams,
  defaultRange,
  validateRange,
} from '../data/report-query';
import { ReportsApi } from '../data/reports.api';

type View = 'sessions' | 'cashier';

/** CAJ-03: closed sessions with their cash differences (and the per-cashier aggregate), CSV/PDF export. */
@Component({
  selector: 'app-cash-differences-page',
  imports: [
    FormsModule,
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    CheckboxModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    SelectButtonModule,
    TableModule,
    DateTzPipe,
    EmptyStateComponent,
    MoneyPipe,
    CollapsiblePanelComponent,
    PageHeaderComponent,
    ReportExportBarComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'reports.cashDifferences.title' | transloco"
      [subtitle]="'reports.cashDifferences.subtitle' | transloco"
    />

    <app-collapsible-panel
      [title]="'reports.filters.title' | transloco"
      icon="pi-filter"
      [summary]="filtersSummary()"
      testId="cash-filters"
      [(open)]="filtersOpen"
    >
      <form
        class="filters"
        [formGroup]="form"
        (ngSubmit)="submit()"
        novalidate
        data-testid="cash-filters"
      >
        <div class="form-field">
          <label for="cd-from">{{ 'reports.filters.from' | transloco }}</label>
          <input
            id="cd-from"
            type="date"
            pInputText
            formControlName="from"
            data-testid="report-from"
          />
        </div>
        <div class="form-field">
          <label for="cd-to">{{ 'reports.filters.to' | transloco }}</label>
          <input id="cd-to" type="date" pInputText formControlName="to" data-testid="report-to" />
        </div>
        @if (scope.canChoose()) {
          <div class="form-field">
            <label for="cd-branch">{{ 'reports.filters.branch' | transloco }}</label>
            <p-select
              inputId="cd-branch"
              formControlName="branchId"
              [options]="branchOptions()"
              optionLabel="label"
              optionValue="value"
              appendTo="body"
              data-testid="report-branch"
            />
          </div>
        }
        <div class="form-field check">
          <p-checkbox
            inputId="cd-only"
            formControlName="onlyOutOfTolerance"
            [binary]="true"
            data-testid="cash-only-out"
          />
          <label for="cd-only">{{ 'reports.cashDifferences.onlyOut' | transloco }}</label>
        </div>
        <div class="actions">
          <p-button
            type="submit"
            icon="pi pi-search"
            [label]="'reports.filters.run' | transloco"
            [loading]="loading()"
            [disabled]="!!rangeError()"
            data-testid="report-run"
          />
        </div>
        @if (rangeError(); as key) {
          <small class="err wide" role="alert" data-testid="report-form-error">{{
            'reports.errors.' + key | transloco
          }}</small>
        }
      </form>
    </app-collapsible-panel>

    <p-selectbutton
      class="views"
      [options]="viewOptions()"
      optionLabel="label"
      optionValue="value"
      [allowEmpty]="false"
      [ngModel]="view()"
      (ngModelChange)="setView($event)"
      data-testid="cash-view"
    />

    @if (error()) {
      <p-message severity="error" data-testid="report-error">{{ error() }}</p-message>
    }

    @if (loaded()) {
      <div class="panel" data-testid="report-result">
        <div class="result__head">
          <span class="field-hint">{{ applied()?.from }} → {{ applied()?.to }}</span>
          <app-report-export-bar
            [path]="
              view() === 'sessions'
                ? '/reports/cash-differences'
                : '/reports/cash-differences/by-cashier'
            "
            [filters]="exportParams()"
            [stem]="'cash-differences'"
          />
        </div>

        @if (view() === 'sessions' && sessions(); as r) {
          <p-table [value]="r.data" styleClass="stack-table" data-testid="cash-table">
            <ng-template #header>
              <tr>
                <th>#</th>
                <th>{{ 'reports.cashDifferences.cols.register' | transloco }}</th>
                <th>{{ 'reports.cashDifferences.cols.cashier' | transloco }}</th>
                <th>{{ 'reports.cashDifferences.cols.closedAt' | transloco }}</th>
                <th class="num">{{ 'reports.cashDifferences.cols.expected' | transloco }}</th>
                <th class="num">{{ 'reports.cashDifferences.cols.counted' | transloco }}</th>
                <th class="num">{{ 'reports.cashDifferences.cols.difference' | transloco }}</th>
                <th>{{ 'reports.cashDifferences.cols.status' | transloco }}</th>
                <th>{{ 'reports.cashDifferences.cols.approvedBy' | transloco }}</th>
              </tr>
            </ng-template>
            <ng-template #body let-s>
              <tr data-testid="cash-row">
                <td data-label="#">{{ s.number }}</td>
                <td [attr.data-label]="'reports.cashDifferences.cols.register' | transloco">
                  {{ s.register_name }}
                  @if (s.branch_name) {
                    <small class="field-hint">· {{ s.branch_name }}</small>
                  }
                </td>
                <td [attr.data-label]="'reports.cashDifferences.cols.cashier' | transloco">
                  {{ s.opened_by_name }}
                </td>
                <td [attr.data-label]="'reports.cashDifferences.cols.closedAt' | transloco">
                  {{ s.closed_at | dateTz }}
                </td>
                <td
                  class="num"
                  [attr.data-label]="'reports.cashDifferences.cols.expected' | transloco"
                >
                  {{ s.expected_cash | money: r.currency : minorUnits() }}
                </td>
                <td
                  class="num"
                  [attr.data-label]="'reports.cashDifferences.cols.counted' | transloco"
                >
                  {{ s.counted_cash | money: r.currency : minorUnits() }}
                </td>
                <td
                  class="num"
                  [class]="tone(s.cash_difference)"
                  [attr.data-label]="'reports.cashDifferences.cols.difference' | transloco"
                >
                  {{ s.cash_difference | money: r.currency : minorUnits() }}
                </td>
                <td [attr.data-label]="'reports.cashDifferences.cols.status' | transloco">
                  <app-status-tag
                    [status]="s.out_of_tolerance ? 'FAILED' : 'COMPLETED'"
                    [label]="
                      (s.out_of_tolerance
                        ? 'reports.cashDifferences.outOfTolerance'
                        : 'reports.cashDifferences.withinTolerance'
                      ) | transloco
                    "
                  />
                </td>
                <td [attr.data-label]="'reports.cashDifferences.cols.approvedBy' | transloco">
                  {{ s.approved_by_name }}
                </td>
              </tr>
            </ng-template>
            <ng-template #footer>
              <tr class="totals" data-testid="report-totals">
                <td colspan="9" class="summary">
                  <span>{{ 'reports.totals' | transloco }}: {{ r.summary.sessions }}</span>
                  <span
                    >{{ 'reports.cashDifferences.surplus' | transloco }}:
                    {{ r.summary.surplus_total | money: r.currency : minorUnits() }}</span
                  >
                  <span
                    >{{ 'reports.cashDifferences.shortage' | transloco }}:
                    {{ r.summary.shortage_total | money: r.currency : minorUnits() }}</span
                  >
                  <span [class]="tone(r.summary.net)"
                    >{{ 'reports.cashDifferences.net' | transloco }}:
                    {{ r.summary.net | money: r.currency : minorUnits() }}</span
                  >
                  <span
                    >{{ 'reports.cashDifferences.outCount' | transloco }}:
                    {{ r.summary.out_of_tolerance_sessions }}</span
                  >
                </td>
              </tr>
            </ng-template>
            <ng-template #emptymessage
              ><tr>
                <td colspan="100" class="table-empty">
                  <app-empty-state icon="pi-wallet" [title]="'reports.empty' | transloco" />
                </td></tr
            ></ng-template>
          </p-table>
        }

        @if (view() === 'cashier' && byCashier(); as r) {
          <p-table [value]="r.data" styleClass="stack-table" data-testid="cash-cashier-table">
            <ng-template #header>
              <tr>
                <th>{{ 'reports.cashDifferences.cols.cashier' | transloco }}</th>
                <th class="num">{{ 'reports.cashDifferences.cols.sessions' | transloco }}</th>
                <th class="num">{{ 'reports.cashDifferences.surplus' | transloco }}</th>
                <th class="num">{{ 'reports.cashDifferences.shortage' | transloco }}</th>
                <th class="num">{{ 'reports.cashDifferences.net' | transloco }}</th>
                <th class="num">{{ 'reports.cashDifferences.outCount' | transloco }}</th>
                <th class="num">{{ 'reports.cashDifferences.cols.voids' | transloco }}</th>
              </tr>
            </ng-template>
            <ng-template #body let-c>
              <tr data-testid="cash-cashier-row">
                <td [attr.data-label]="'reports.cashDifferences.cols.cashier' | transloco">
                  {{ c.name }}
                </td>
                <td
                  class="num"
                  [attr.data-label]="'reports.cashDifferences.cols.sessions' | transloco"
                >
                  {{ c.sessions }}
                </td>
                <td class="num" [attr.data-label]="'reports.cashDifferences.surplus' | transloco">
                  {{ c.surplus_total | money: r.currency : minorUnits() }}
                </td>
                <td class="num" [attr.data-label]="'reports.cashDifferences.shortage' | transloco">
                  {{ c.shortage_total | money: r.currency : minorUnits() }}
                </td>
                <td
                  class="num"
                  [class]="tone(c.net)"
                  [attr.data-label]="'reports.cashDifferences.net' | transloco"
                >
                  {{ c.net | money: r.currency : minorUnits() }}
                </td>
                <td class="num" [attr.data-label]="'reports.cashDifferences.outCount' | transloco">
                  {{ c.out_of_tolerance_sessions }}
                </td>
                <td
                  class="num"
                  [attr.data-label]="'reports.cashDifferences.cols.voids' | transloco"
                >
                  {{ c.authorized_voids }}
                </td>
              </tr>
            </ng-template>
            <ng-template #emptymessage
              ><tr>
                <td colspan="100" class="table-empty">
                  <app-empty-state icon="pi-wallet" [title]="'reports.empty' | transloco" />
                </td></tr
            ></ng-template>
          </p-table>
        }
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
    .check {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .wide {
      grid-column: 1 / -1;
    }
    .views {
      display: block;
      margin-bottom: 1rem;
    }
    .err,
    .neg {
      color: var(--app-danger-text);
    }
    .pos {
      color: var(--app-info-text);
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
    .summary {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1.5rem;
      justify-content: flex-start;
      text-align: left;
    }
  `,
})
export class CashDifferencesPage implements OnInit, OnDestroy {
  private readonly api = inject(ReportsApi);
  private readonly settings = inject(BusinessSettingsStore);
  private readonly i18n = inject(TranslocoService);
  protected readonly scope = inject(BranchScope);
  protected readonly minorUnits = this.settings.minorUnits;

  protected readonly form = new FormGroup({
    from: new FormControl('', { nonNullable: true }),
    to: new FormControl('', { nonNullable: true }),
    branchId: new FormControl<string | null>(null),
    onlyOutOfTolerance: new FormControl(false, { nonNullable: true }),
  });
  private readonly value = signal<CashReportFilters>(this.read());

  protected readonly view = signal<View>('sessions');
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly sessions = signal<CashDifferencesReport | null>(null);
  protected readonly byCashier = signal<CashDifferencesByCashierReport | null>(null);
  protected readonly applied = signal<CashReportFilters | null>(null);
  private sub?: Subscription;

  protected readonly rangeError = computed<RangeError | null>(() =>
    validateRange(this.value().from, this.value().to),
  );
  protected readonly loaded = computed(
    () => (this.view() === 'sessions' ? this.sessions() : this.byCashier()) !== null,
  );
  protected readonly viewOptions = computed(() =>
    (['sessions', 'cashier'] as const).map((v) => ({
      value: v,
      label: this.i18n.translate(`reports.cashDifferences.views.${v}`),
    })),
  );
  protected readonly branchOptions = computed(() => [
    { value: null as string | null, label: this.i18n.translate('reports.filters.allBranches') },
    ...this.scope.branches().map((b) => ({ value: b.id as string | null, label: b.name })),
  ]);
  protected readonly exportParams = computed(() => {
    const f = this.applied();
    return f ? (e: ExportChoice) => buildCashReportParams(f, e) : null;
  });

  constructor() {
    const { from, to } = defaultRange(this.settings.timezone());
    this.form.patchValue({ from, to });
    this.value.set(this.read());
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.value.set(this.read()));
  }

  ngOnInit(): void {
    this.scope.ensureLoaded();
    this.run();
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  protected setView(v: View): void {
    this.view.set(v);
    const a = this.applied();
    const have = v === 'sessions' ? this.sessions() : this.byCashier();
    if (a && !have) this.load(a);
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
    const f = this.read();
    if (validateRange(f.from, f.to)) return;
    this.sessions.set(null);
    this.byCashier.set(null);
    this.load(f);
  }

  /** Red for a shortage (negative difference), blue for a surplus. */
  protected tone(amount: string): string {
    const c = compareDecimals(amount, '0');
    return c < 0 ? 'neg' : c > 0 ? 'pos' : '';
  }

  private load(f: CashReportFilters): void {
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    const params = buildCashReportParams(f);
    const done = {
      error: (e: unknown) => {
        this.loading.set(false);
        this.error.set(apiErrorMessage(this.i18n, e));
      },
    };
    if (this.view() === 'sessions') {
      this.sub = this.api.cashDifferences(params).subscribe({
        next: (r) => {
          this.loading.set(false);
          this.sessions.set(r);
          this.applied.set(f);
        },
        ...done,
      });
    } else {
      this.sub = this.api.cashDifferencesByCashier(params).subscribe({
        next: (r) => {
          this.loading.set(false);
          this.byCashier.set(r);
          this.applied.set(f);
        },
        ...done,
      });
    }
  }

  private read(): CashReportFilters {
    const v = this.form.getRawValue();
    return { ...v, branchId: v.branchId ?? null };
  }
}
