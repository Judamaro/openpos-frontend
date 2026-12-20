// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  model,
  signal,
  untracked,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { firstValueFrom } from 'rxjs';
import { CurrentCashSessionStore } from '@shared/cash/current-cash-session.store';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { Sale, SaleSummary } from '@shared/sales/sale.models';
import { groupModifierLines } from '@shared/sales/modifier-lines';
import { SalesApi } from '@shared/sales/sales.api';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { PosStore } from '../state/pos.store';

/** The backend keeps at most 20 parked sales per register: one page holds them all. */
const PARKED_PAGE = 50;

interface ParkedContents {
  first: string;
  others: number;
  customer: string | null;
}

function contentsOf(s: Sale): ParkedContents {
  const { parents } = groupModifierLines(s.lines);
  return {
    first: parents[0]?.name ?? '',
    others: Math.max(0, parents.length - 1),
    customer: s.customer && !s.customer.is_system ? s.customer.display_name : null,
  };
}

/**
 * POS-02: the parked sales of this register, newest first, whoever parked them. Resuming one puts it on screen; it is
 * parks the one in progress, so swapping two customers is one step. Not while a split has bills to charge: the next one
 * would come up instead.
 */
@Component({
  selector: 'app-parked-sales-dialog',
  imports: [TranslocoPipe, ButtonModule, DialogModule, MessageModule, DateTzPipe, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [(visible)]="visible"
      [modal]="true"
      [header]="'pos.parked.title' | transloco"
      [style]="{ width: '34rem' }"
      [breakpoints]="breakpoints"
      data-testid="parked-dialog"
    >
      @if (busySale() && rows().length) {
        <p-message severity="info" data-testid="parked-busy">
          {{ (blocked() ? 'pos.parked.busy' : 'pos.parked.swap') | transloco }}
        </p-message>
      }
      @if (error(); as e) {
        <p-message severity="error" data-testid="parked-error">{{ e }}</p-message>
      }
      @if (loading()) {
        <p class="muted">{{ 'common.loading' | transloco }}</p>
      } @else if (rows().length === 0) {
        <p class="muted" data-testid="parked-empty">{{ 'pos.parked.empty' | transloco }}</p>
      } @else {
        <ul class="list">
          @for (r of rows(); track r.id) {
            <li data-testid="parked-row">
              <div class="info">
                <strong>{{
                  r.parked_label || customerOf(r) || ('pos.parked.noLabel' | transloco)
                }}</strong>
                @if (contents()[r.id]; as c) {
                  <span class="contents" data-testid="parked-contents">
                    {{
                      (c.others === 0
                        ? 'pos.parked.one'
                        : c.others === 1
                          ? 'pos.parked.andOne'
                          : 'pos.parked.andMore'
                      ) | transloco: { name: c.first, count: c.others }
                    }}
                  </span>
                }
                <span class="muted">
                  @if (r.parked_label && customerOf(r)) {
                    {{ customerOf(r) }} ·
                  }
                  {{ r.parked_at | dateTz }}
                </span>
              </div>
              <span class="total">{{ r.total | money: r.currency }}</span>
              <p-button
                icon="pi pi-play"
                size="small"
                [label]="'pos.parked.resume' | transloco"
                [disabled]="blocked() || resuming() !== null"
                [loading]="resuming() === r.id"
                [attr.data-testid]="'parked-resume'"
                (onClick)="resume(r)"
              />
            </li>
          }
        </ul>
      }
    </p-dialog>
  `,
  styles: `
    .list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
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
    .muted {
      color: var(--p-text-muted-color);
      font-size: 0.85rem;
    }
    .info strong {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .total {
      font-variant-numeric: tabular-nums;
      font-weight: 600;
    }
  `,
})
export class ParkedSalesDialogComponent {
  protected readonly store = inject(PosStore);
  private readonly sales = inject(SalesApi);
  private readonly cash = inject(CurrentCashSessionStore);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly rows = signal<SaleSummary[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly resuming = signal<string | null>(null);
  protected readonly busySale = computed(() => this.store.lines().length > 0);
  protected readonly blocked = computed(() => !!this.store.sale() && this.store.splitPending());

  /** How many sales wait on this register; null until it is known. */
  readonly count = signal<number | null>(null);
  /** What tells one parked sale from another, read when the list opens (the list itself only has the totals). */
  protected readonly contents = signal<Record<string, ParkedContents>>({});

  private request = 0;
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    effect(() => {
      if (this.visible()) untracked(() => void this.load());
    });
    effect(() => {
      this.store.parkedChanges();
      if (this.cash.hasOpenSession() && this.cash.registerId()) untracked(() => void this.load());
    });
  }

  private async load(): Promise<void> {
    const registerId = this.cash.registerId();
    const req = ++this.request;
    this.loading.set(true);
    this.error.set(null);
    try {
      const page = await firstValueFrom(
        this.sales.search({ status: 'PARKED', register_id: registerId, limit: PARKED_PAGE }),
      );
      if (this.destroyed || req !== this.request) return;
      this.rows.set(page.data);
      this.count.set(page.data.length);
      if (this.visible()) void this.describe(page.data, req);
    } catch (e) {
      if (this.destroyed || req !== this.request) return;
      this.rows.set([]);
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      if (!this.destroyed && req === this.request) this.loading.set(false);
    }
  }

  /** The rows are usable meanwhile; one that cannot be read keeps its label and time. */
  private async describe(rows: SaleSummary[], req: number): Promise<void> {
    await Promise.all(
      rows.map(async (r) => {
        const sale = await firstValueFrom(this.sales.get(r.id)).catch(() => null);
        if (!sale || this.destroyed || req !== this.request) return;
        this.contents.update((all) => ({ ...all, [r.id]: contentsOf(sale) }));
      }),
    );
  }

  protected customerOf(r: SaleSummary): string | null {
    return this.contents()[r.id]?.customer ?? null;
  }

  protected async resume(r: SaleSummary): Promise<void> {
    if (this.blocked() || this.resuming()) return;
    this.resuming.set(r.id);
    try {
      const ok = await this.store.swap(r.id);
      if (this.destroyed) return;
      if (ok) this.visible.set(false);
      else await this.load(); // it may have been resumed elsewhere or discarded
    } finally {
      if (!this.destroyed) this.resuming.set(null);
    }
  }
}
