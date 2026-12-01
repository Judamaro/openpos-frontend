// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { ChartModule } from 'primeng/chart';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { SkeletonModule } from 'primeng/skeleton';
import { Subscription } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { ThemeService } from '@core/theme/theme.service';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { ChartPalette, readPalette } from '../data/chart-theme';
import { hasSales, hourSeries, mixSeries, netSalesChange } from '../data/dashboard-math';
import { DASHBOARD_PERIODS, DashboardData, DashboardPeriod } from '../data/dashboard.models';
import { DashboardApi } from '../data/dashboard.api';

/** REP-03: today / 7d / 30d / month-to-date KPIs with comparison, charts and operational alerts. */
@Component({
  selector: 'app-dashboard-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    ChartModule,
    MessageModule,
    SelectModule,
    SkeletonModule,
    DateTzPipe,
    EmptyStateComponent,
    MoneyPipe,
    PageHeaderComponent,
    QtyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header [title]="'dashboard.title' | transloco" [subtitle]="subtitle()">
      <div class="periods" role="group" [attr.aria-label]="'dashboard.period.label' | transloco">
        @for (p of periods; track p) {
          <p-button
            type="button"
            size="small"
            [outlined]="period() !== p"
            [label]="'dashboard.period.' + p | transloco"
            [attr.data-testid]="'dash-period-' + p"
            [attr.aria-pressed]="period() === p"
            (onClick)="period.set(p)"
          />
        }
      </div>
      @if (scope.canChoose()) {
        <p-select
          [options]="branchOptions()"
          optionLabel="label"
          optionValue="value"
          [ngModel]="branch()"
          (ngModelChange)="branch.set($event)"
          [ariaLabel]="'dashboard.branch' | transloco"
          appendTo="body"
          data-testid="dash-branch"
        />
      }
      <p-button
        type="button"
        icon="pi pi-refresh"
        severity="secondary"
        [outlined]="true"
        size="small"
        [loading]="loading()"
        [label]="'dashboard.refresh' | transloco"
        data-testid="dash-refresh"
        (onClick)="load()"
      />
    </app-page-header>

    @if (!allowed()) {
      <app-empty-state icon="pi-lock" [title]="'dashboard.noAccess' | transloco" />
    } @else {
      @if (error()) {
        <p-message severity="error" data-testid="dash-error">{{ error() }}</p-message>
      }

      @if (data(); as d) {
        @if (d.backup_overdue) {
          <p-message severity="warn" class="block" data-testid="dash-backup-warning">
            {{ 'dashboard.backupOverdue' | transloco }}
            @if (d.last_backup_at) {
              ({{ 'dashboard.lastBackup' | transloco }}: {{ d.last_backup_at | dateTz }})
            }
            @if (canBackups()) {
              <a routerLink="/admin/backups" class="link">{{
                'dashboard.goBackups' | transloco
              }}</a>
            }
          </p-message>
        }

        <section class="kpis" data-testid="dash-kpis">
          <article class="panel kpi" data-testid="kpi-net-sales">
            <span class="kpi__label">{{ 'dashboard.kpi.netSales' | transloco }}</span>
            <strong class="kpi__value" data-testid="kpi-net-sales-value">{{
              d.kpis.net_sales | money: d.currency : minorUnits()
            }}</strong>
            <span class="kpi__cmp" [class]="'trend-' + change().trend" data-testid="kpi-comparison">
              @switch (change().trend) {
                @case ('none') {
                  {{ 'dashboard.noComparison' | transloco }}
                }
                @default {
                  <i [class]="trendIcon()" aria-hidden="true"></i>
                  {{ change().trend === 'down' ? '-' : change().trend === 'up' ? '+' : ''
                  }}{{ change().pct }}%
                  {{ 'dashboard.vsPrevious' | transloco }}
                }
              }
            </span>
            <small class="field-hint"
              >{{ 'dashboard.prevWindow' | transloco }}:
              {{ d.comparison.net_sales | money: d.currency : minorUnits() }}</small
            >
          </article>
          <article class="panel kpi" data-testid="kpi-sales-count">
            <span class="kpi__label">{{ 'dashboard.kpi.salesCount' | transloco }}</span>
            <strong class="kpi__value">{{ d.kpis.sales_count }}</strong>
          </article>
          <article class="panel kpi" data-testid="kpi-avg-ticket">
            <span class="kpi__label">{{ 'dashboard.kpi.avgTicket' | transloco }}</span>
            <strong class="kpi__value">{{
              d.kpis.avg_ticket | money: d.currency : minorUnits()
            }}</strong>
          </article>
          <article class="panel kpi" data-testid="kpi-units">
            <span class="kpi__label">{{ 'dashboard.kpi.units' | transloco }}</span>
            <strong class="kpi__value">{{ d.kpis.units | qty }}</strong>
          </article>
          @if (d.margin; as m) {
            <article class="panel kpi" data-testid="kpi-margin">
              <span class="kpi__label">{{ 'dashboard.kpi.margin' | transloco }}</span>
              <strong class="kpi__value">{{
                m.gross_margin | money: d.currency : minorUnits()
              }}</strong>
              @if (m.margin_pct) {
                <small class="field-hint">{{ m.margin_pct }}%</small>
              }
            </article>
          }
        </section>

        <section class="grid2">
          <article class="panel">
            <h2>{{ 'dashboard.salesByHour' | transloco }}</h2>
            <p class="field-hint">{{ 'dashboard.salesByHourHint' | transloco }}</p>
            @if (hasData()) {
              <p-chart
                type="bar"
                [data]="hourChart()"
                [options]="barOptions()"
                height="260px"
                [ariaLabel]="'dashboard.salesByHour' | transloco"
                data-testid="chart-hours"
              />
            } @else {
              <app-empty-state icon="pi-chart-bar" [title]="'dashboard.noSales' | transloco" />
            }
          </article>
          <article class="panel">
            <h2>{{ 'dashboard.paymentMix' | transloco }}</h2>
            @if (d.payment_mix.length) {
              <p-chart
                type="doughnut"
                [data]="mixChart()"
                [options]="doughnutOptions()"
                height="200px"
                [ariaLabel]="'dashboard.paymentMix' | transloco"
                data-testid="chart-mix"
              />
              <ul class="mix" data-testid="payment-mix">
                @for (p of d.payment_mix; track p.method_id) {
                  <li>
                    <span>{{ p.method }}</span>
                    <span
                      >{{ p.amount | money: d.currency : minorUnits() }} · {{ p.share_pct }}%</span
                    >
                  </li>
                }
              </ul>
              @if (canPayments()) {
                <a routerLink="/reports/payments" class="link">{{
                  'dashboard.viewPayments' | transloco
                }}</a>
              }
            } @else {
              <app-empty-state icon="pi-credit-card" [title]="'dashboard.noSales' | transloco" />
            }
          </article>
        </section>

        <section class="grid2">
          <article class="panel">
            <h2>{{ 'dashboard.topProducts' | transloco }}</h2>
            @if (d.top_products.length) {
              <ol class="list" data-testid="top-products">
                @for (p of d.top_products; track p.variant_id) {
                  <li>
                    <span>{{ p.name ?? '—' }}</span>
                    <span
                      >{{ p.units | qty }} ·
                      {{ p.net_sales | money: d.currency : minorUnits() }}</span
                    >
                  </li>
                }
              </ol>
              @if (canSales()) {
                <a routerLink="/reports/sales" class="link">{{
                  'dashboard.viewSales' | transloco
                }}</a>
              }
            } @else {
              <app-empty-state icon="pi-tags" [title]="'dashboard.noSales' | transloco" />
            }
          </article>
          <article class="panel" data-testid="open-registers">
            <h2>{{ 'dashboard.openRegisters' | transloco }} ({{ d.open_registers.count }})</h2>
            @if (d.open_registers.items.length) {
              <ul class="list">
                @for (r of d.open_registers.items; track r.register_id) {
                  <li>
                    <span>{{ r.register_name }} · {{ r.cashier_name }}</span>
                    <span>{{ r.opened_at | dateTz }}</span>
                  </li>
                }
              </ul>
            } @else {
              <p class="field-hint">{{ 'dashboard.noOpenRegisters' | transloco }}</p>
            }
            @if (canCash()) {
              <a routerLink="/cash" class="link">{{ 'dashboard.goCash' | transloco }}</a>
            }
          </article>
        </section>

        <section class="grid2">
          <article class="panel" data-testid="stock-alerts">
            <h2>{{ 'dashboard.stockAlerts' | transloco }}</h2>
            <strong class="kpi__value">{{ d.active_stock_alerts }}</strong>
            @if (canInventory()) {
              <a routerLink="/inventory/alerts" class="link">{{
                'dashboard.viewAlerts' | transloco
              }}</a>
            }
          </article>
          <article class="panel" data-testid="cash-differences">
            <h2>{{ 'dashboard.cashDifferences' | transloco }}</h2>
            <p class="field-hint">
              {{ 'dashboard.sinceWeek' | transloco }} {{ d.cash_differences_week.from }}
            </p>
            <ul class="list">
              <li>
                <span>{{ 'dashboard.surplus' | transloco }}</span><span>{{
                  d.cash_differences_week.surplus_total | money: d.currency : minorUnits()
                }}</span>
              </li>
              <li>
                <span>{{ 'dashboard.shortage' | transloco }}</span><span>{{
                  d.cash_differences_week.shortage_total | money: d.currency : minorUnits()
                }}</span>
              </li>
              <li>
                <span>{{ 'dashboard.net' | transloco }}</span><span>{{
                  d.cash_differences_week.net | money: d.currency : minorUnits()
                }}</span>
              </li>
              <li>
                <span>{{ 'dashboard.outOfTolerance' | transloco }}</span><span
                  >{{ d.cash_differences_week.out_of_tolerance_sessions }} /
                  {{ d.cash_differences_week.sessions }}</span
                >
              </li>
            </ul>
            @if (canCashReport()) {
              <a routerLink="/reports/cash-differences" class="link">{{
                'dashboard.viewDifferences' | transloco
              }}</a>
            }
          </article>
        </section>
      } @else if (loading()) {
        <section class="kpis" data-testid="dash-skeleton">
          @for (n of [1, 2, 3, 4]; track n) {
            <p-skeleton height="7rem" />
          }
        </section>
        <p-skeleton height="16rem" />
      }
    }
  `,
  styles: `
    .periods {
      display: flex;
      gap: 0.25rem;
      flex-wrap: wrap;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .kpi {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .kpi__label {
      color: var(--p-text-muted-color);
    }
    .kpi__value {
      font-size: 1.5rem;
      font-variant-numeric: tabular-nums;
    }
    .trend-up {
      color: var(--app-success-text);
    }
    .trend-down {
      color: var(--app-danger-text);
    }
    .grid2 {
      display: grid;
      grid-template-columns: 1fr;
      gap: 0.75rem;
      margin-bottom: 1rem;
      @media (min-width: 992px) {
        grid-template-columns: 1fr 1fr;
      }
    }
    h2 {
      margin: 0 0 0.5rem;
      font-size: 1.05rem;
    }
    .list,
    .mix {
      list-style: none;
      margin: 0 0 0.5rem;
      padding: 0;
    }
    .list li,
    .mix li {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.35rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
      font-variant-numeric: tabular-nums;
    }
    .link {
      color: var(--p-primary-color);
    }
    .block {
      display: block;
      margin-bottom: 1rem;
    }
  `,
})
export class DashboardPage implements OnDestroy {
  private readonly api = inject(DashboardApi);
  private readonly auth = inject(AuthStore);
  private readonly settings = inject(BusinessSettingsStore);
  private readonly theme = inject(ThemeService);
  private readonly i18n = inject(TranslocoService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly scope = inject(BranchScope);

  protected readonly periods = DASHBOARD_PERIODS;
  protected readonly period = signal<DashboardPeriod>('today');
  protected readonly branch = signal<string | null>(null);
  protected readonly data = signal<DashboardData | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly minorUnits = this.settings.minorUnits;
  private readonly palette = signal<ChartPalette | null>(null);
  private sub?: Subscription;

  protected readonly allowed = computed(() => this.auth.hasPermission('reports.dashboard.read'));
  protected readonly canSales = computed(() => this.auth.hasPermission('reports.sales.read'));
  protected readonly canPayments = this.canSales;
  protected readonly canCashReport = computed(() => this.auth.hasPermission('reports.cash.read'));
  protected readonly canCash = computed(() => this.auth.hasPermission('cash.session.read_own'));
  protected readonly canInventory = computed(() => this.auth.hasPermission('inventory.read'));
  protected readonly canBackups = computed(() => this.auth.hasPermission('system.backups.manage'));

  protected readonly branchOptions = computed(() => [
    { value: null as string | null, label: this.i18n.translate('dashboard.allBranches') },
    ...this.scope.branches().map((b) => ({ value: b.id as string | null, label: b.name })),
  ]);
  protected readonly subtitle = computed(() => {
    const d = this.data();
    return d ? `${d.from} → ${d.to}` : '';
  });
  protected readonly change = computed(() => {
    const d = this.data();
    return d ? netSalesChange(d) : { trend: 'none' as const, pct: null };
  });
  protected readonly trendIcon = computed(() =>
    this.change().trend === 'up'
      ? 'pi pi-arrow-up'
      : this.change().trend === 'down'
        ? 'pi pi-arrow-down'
        : 'pi pi-minus',
  );
  protected readonly hasData = computed(() => {
    const d = this.data();
    return !!d && hasSales(d);
  });

  protected readonly hourChart = computed(() => {
    const d = this.data();
    const p = this.palette();
    if (!d || !p) return { labels: [], datasets: [] };
    const s = hourSeries(d.sales_by_hour);
    return {
      labels: s.labels,
      datasets: [
        {
          label: this.i18n.translate('dashboard.kpi.netSales'),
          data: s.net,
          backgroundColor: p.series[0],
          borderRadius: 3,
        },
      ],
    };
  });
  protected readonly mixChart = computed(() => {
    const d = this.data();
    const p = this.palette();
    if (!d || !p) return { labels: [], datasets: [] };
    const s = mixSeries(d.payment_mix);
    return {
      labels: s.labels,
      datasets: [
        {
          data: s.amounts,
          backgroundColor: s.labels.map((_, i) => p.series[i % p.series.length]),
          borderColor: 'transparent',
        },
      ],
    };
  });
  protected readonly barOptions = computed(() => {
    const p = this.palette();
    const money = this.moneyFormatter();
    return {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: { label: (c: { parsed: { y: number | null } }) => money(c.parsed.y ?? 0) },
        },
      },
      scales: {
        x: { ticks: { color: p?.muted }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { color: p?.muted }, grid: { color: p?.border } },
      },
    };
  });
  protected readonly doughnutOptions = computed(() => {
    const p = this.palette();
    const money = this.moneyFormatter();
    return {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom' as const, labels: { color: p?.text } },
        tooltip: { callbacks: { label: (c: { parsed: number }) => money(c.parsed) } },
      },
    };
  });

  constructor() {
    this.scope.ensureLoaded();
    // Re-read the theme variables once the theme class is applied (microtask after the toggle).
    effect(() => {
      this.theme.isDark();
      untracked(() => queueMicrotask(() => this.palette.set(readPalette(this.host.nativeElement))));
    });
    effect(() => {
      this.period();
      this.branch();
      if (untracked(this.allowed)) untracked(() => this.load());
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
  }

  protected load(): void {
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.sub = this.api.get(this.period(), this.branch()).subscribe({
      next: (d) => {
        this.loading.set(false);
        this.data.set(d);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.error.set(apiErrorMessage(this.i18n, e));
      },
    });
  }

  /** Chart tooltips: a plain number formatted as currency (plot-only; the money shown in the page comes from strings). */
  private moneyFormatter(): (n: number) => string {
    const fmt = new Intl.NumberFormat(this.settings.locale(), {
      style: 'currency',
      currency: this.data()?.currency ?? this.settings.currency(),
      minimumFractionDigits: this.settings.minorUnits(),
      maximumFractionDigits: this.settings.minorUnits(),
    });
    return (n) => fmt.format(n);
  }
}
