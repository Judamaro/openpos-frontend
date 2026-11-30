// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { mulDecimals } from '@shared/util/decimal';
import { DenominationCounts, countTotal, normalizeCount } from '../data/cash-math';
import { Denomination } from '../data/models';

/**
 * Count of bills and coins: one integer field per denomination with a live total (big.js, never floats).
 * Two-way `counts` (keyed by the denomination value string); `testId` prefixes each field (`<testId>-<value>`).
 */
@Component({
  selector: 'app-denomination-counter',
  imports: [TranslocoPipe, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="counter" [attr.data-testid]="testId()">
      @for (d of denominations(); track d.value) {
        <div class="row">
          <label [for]="testId() + '-' + key(d)" class="denom">
            <i
              [class]="d.kind === 'BILL' ? 'pi pi-money-bill' : 'pi pi-circle'"
              aria-hidden="true"
            ></i>
            {{ d.value | money }}
          </label>
          <input
            class="p-inputtext count"
            type="number"
            inputmode="numeric"
            min="0"
            step="1"
            [id]="testId() + '-' + key(d)"
            [attr.data-testid]="testId() + '-' + key(d)"
            [value]="counts()[d.value] || ''"
            placeholder="0"
            (input)="set(d.value, $any($event.target).value)"
          />
          <span class="sub">{{ subtotal(d) | money }}</span>
        </div>
      }
      <div class="total">
        <span>{{ 'cash.count.total' | transloco }}</span>
        <strong [attr.data-testid]="testId() + '-total'">{{ total() | money }}</strong>
      </div>
    </div>
  `,
  styles: `
    .counter {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    .row {
      display: grid;
      grid-template-columns: 1fr 5.5rem 6.5rem;
      gap: 0.5rem;
      align-items: center;
    }
    .denom {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      font-variant-numeric: tabular-nums;
    }
    .count {
      width: 100%;
      text-align: right;
    }
    .sub {
      text-align: right;
      color: var(--p-text-muted-color);
      font-variant-numeric: tabular-nums;
    }
    .total {
      display: flex;
      justify-content: space-between;
      padding-top: 0.5rem;
      border-top: 1px solid var(--p-content-border-color);
      font-size: 1.1rem;
    }
    @media (max-width: 400px) {
      .row {
        grid-template-columns: 1fr 4.5rem 5.5rem;
      }
    }
  `,
})
export class DenominationCounterComponent {
  readonly denominations = input.required<readonly Denomination[]>();
  readonly counts = model<DenominationCounts>({});
  readonly testId = input('denom');

  protected readonly total = computed(() => countTotal(this.counts()));

  protected key(d: Denomination): string {
    return String(Number(d.value));
  }

  protected subtotal(d: Denomination): string {
    return mulDecimals(d.value, String(normalizeCount(this.counts()[d.value])));
  }

  protected set(value: string, raw: string): void {
    this.counts.update((c) => ({ ...c, [value]: normalizeCount(raw) }));
  }
}
