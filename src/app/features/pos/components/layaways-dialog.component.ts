// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TagModule } from 'primeng/tag';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { CustomersApi } from '@shared/customers/customers.api';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { Sale, SaleSummary } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';

/** One page of layaways; a branch rarely holds more at once (the list says when there are more). */
const LAYAWAY_PAGE = 50;

/** What the cashier wants to do with a layaway, with the sale read just now (its version goes in If-Match). */
export interface LayawayAction {
  kind: 'pay' | 'cancel';
  sale: Sale;
}

/**
 * PAG-03: the layaways in progress (PARTIALLY_PAID) of this branch, whoever started them, with what was paid, the
 * balance and the expiry (an expired one is flagged, never cancelled by itself). A payment can be taken at any register
 * of the branch; cancelling refunds what was paid. The sale is read again before acting, so its version is current.
 */
@Component({
  selector: 'app-layaways-dialog',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    TagModule,
    DateTzPipe,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="'pos.layaways.title' | transloco"
      [style]="{ width: '44rem' }"
      [breakpoints]="breakpoints"
      data-testid="layaways-dialog"
    >
      <div class="filter">
        <input
          pInputText
          type="search"
          autocomplete="off"
          [placeholder]="'pos.layaways.filter' | transloco"
          [ariaLabel]="'pos.layaways.filter' | transloco"
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
          data-testid="layaways-filter"
        />
      </div>
      @if (error(); as e) {
        <p-message severity="error" data-testid="layaways-error">{{ e }}</p-message>
      }
      @if (loading()) {
        <p class="muted">{{ 'common.loading' | transloco }}</p>
      } @else if (shown().length === 0) {
        <p class="muted" data-testid="layaways-empty">{{ 'pos.layaways.empty' | transloco }}</p>
      } @else {
        <ul class="list">
          @for (r of shown(); track r.id) {
            <li data-testid="layaway-row">
              <div class="info">
                <strong>{{ names()[r.id] ?? '…' }}</strong>
                <span class="muted">
                  {{ 'pos.layaways.expires' | transloco }} {{ r.expires_at | dateTz: 'date' }}
                  @if (r.expired) {
                    <p-tag
                      severity="warn"
                      [value]="'pos.layaways.expired' | transloco"
                      data-testid="layaway-expired"
                    />
                  }
                </span>
              </div>
              <div class="figures">
                <span class="muted"
                  >{{ 'pos.layaway.total' | transloco }} {{ r.total | money: r.currency }}</span
                >
                <strong data-testid="layaway-balance"
                  >{{ 'pos.layaway.balance' | transloco }}
                  {{ r.balance | money: r.currency }}</strong
                >
              </div>
              <div class="actions">
                <p-button
                  icon="pi pi-wallet"
                  size="small"
                  [label]="'pos.layaways.pay' | transloco"
                  [disabled]="acting() !== null"
                  [loading]="acting() === r.id + ':pay'"
                  data-testid="layaway-pay"
                  (onClick)="act(r, 'pay')"
                />
                <p-button
                  icon="pi pi-times"
                  size="small"
                  severity="danger"
                  [text]="true"
                  [ariaLabel]="'pos.layaways.cancel' | transloco"
                  [disabled]="acting() !== null"
                  [loading]="acting() === r.id + ':cancel'"
                  data-testid="layaway-cancel"
                  (onClick)="act(r, 'cancel')"
                />
              </div>
            </li>
          }
        </ul>
        @if (more()) {
          <p class="muted" data-testid="layaways-more">{{ 'pos.layaways.more' | transloco }}</p>
        }
      }
    </p-dialog>
  `,
  styles: `
    .filter {
      margin-bottom: 0.5rem;
    }
    .filter input {
      width: 100%;
    }
    .list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
    }
    li {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.5rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .info {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .info strong {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .info .muted {
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    .figures {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      font-variant-numeric: tabular-nums;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 0.25rem;
    }
    .muted {
      color: var(--p-text-muted-color);
    }
  `,
})
export class LayawaysDialogComponent {
  private readonly sales = inject(SalesApi);
  private readonly customers = inject(CustomersApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  /** The cashier picked a layaway to pay or cancel; the dialog closes. */
  readonly action = output<LayawayAction>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly rows = signal<SaleSummary[]>([]);
  /** Customer name per sale id, resolved after the list loads. */
  protected readonly names = signal<Record<string, string>>({});
  protected readonly more = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly acting = signal<string | null>(null);
  protected readonly query = signal('');
  protected readonly shown = computed(() => {
    const q = this.query().trim().toLocaleLowerCase();
    if (!q) return this.rows();
    const names = this.names();
    return this.rows().filter((r) => (names[r.id] ?? '').toLocaleLowerCase().includes(q));
  });

  private request = 0;
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    effect(() => {
      if (this.visible()) untracked(() => void this.load());
    });
  }

  private stale(req: number): boolean {
    return this.destroyed || req !== this.request;
  }

  private async load(): Promise<void> {
    const req = ++this.request;
    this.loading.set(true);
    this.error.set(null);
    this.query.set('');
    this.names.set({});
    try {
      const page = await firstValueFrom(
        this.sales.search({
          status: 'PARTIALLY_PAID',
          branch_id: this.auth.branchId(),
          limit: LAYAWAY_PAGE,
        }),
      );
      if (this.stale(req)) return;
      this.rows.set(page.data);
      this.more.set(!!page.next_cursor);
      void this.resolveNames(page.data, req);
    } catch (e) {
      if (this.stale(req)) return;
      this.rows.set([]);
      this.more.set(false);
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      if (!this.stale(req)) this.loading.set(false);
    }
  }

  /**
   * The search rows carry the customer id only: names come from `GET /customers/{id}` (once per customer) when the
   * cashier can read customers, otherwise from the sale itself.
   */
  private async resolveNames(rows: SaleSummary[], req: number): Promise<void> {
    const byCustomer = this.auth.hasPermission('customers.read');
    const cache = new Map<string, Promise<string>>();
    const nameOf = (r: SaleSummary): Promise<string> => {
      if (!byCustomer) {
        return firstValueFrom(this.sales.get(r.id)).then((s) => s.customer?.display_name ?? '—');
      }
      let p = cache.get(r.customer_id);
      if (!p) {
        p = firstValueFrom(this.customers.get(r.customer_id)).then((c) => c.full_name);
        cache.set(r.customer_id, p);
      }
      return p;
    };
    await Promise.all(
      rows.map(async (r) => {
        const name = await nameOf(r).catch(() => '—');
        if (!this.stale(req)) this.names.update((n) => ({ ...n, [r.id]: name }));
      }),
    );
  }

  protected async act(r: SaleSummary, kind: LayawayAction['kind']): Promise<void> {
    if (this.acting()) return;
    this.acting.set(`${r.id}:${kind}`);
    this.error.set(null);
    try {
      const sale = await firstValueFrom(this.sales.get(r.id));
      if (this.destroyed) return;
      if (sale.status !== 'PARTIALLY_PAID') {
        // Paid off or cancelled at another register meanwhile.
        this.error.set(this.i18n.translate('pos.layaways.gone'));
        await this.load();
        return;
      }
      this.visible.set(false);
      this.action.emit({ kind, sale });
    } catch (e) {
      if (!this.destroyed) this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      if (!this.destroyed) this.acting.set(null);
    }
  }
}
