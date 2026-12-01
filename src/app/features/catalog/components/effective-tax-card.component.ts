// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { TagModule } from 'primeng/tag';
import { firstValueFrom } from 'rxjs';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { EffectiveTax } from '../data/models';
import { formatRate, trimRate } from '../data/tax-format';
import { TaxesApi } from '../data/taxes.api';

/** "Impuesto efectivo" card: the profile that applies to the product, where it comes from and its rates. */
@Component({
  selector: 'app-effective-tax-card',
  imports: [TranslocoPipe, TagModule, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" data-testid="effective-tax-card">
      <h2>{{ 'catalog.effectiveTax.title' | transloco }}</h2>
      @if (data(); as t) {
        @if (t.profile_id) {
          <p>
            <strong data-testid="effective-tax-profile">{{ t.profile_name }}</strong>
            @if (t.source) {
              <p-tag
                severity="info"
                [value]="'catalog.effectiveTax.source.' + t.source | transloco"
                data-testid="effective-tax-source"
              />
            }
          </p>
          @if (t.rates.length) {
            <ul class="rates">
              @for (r of t.rates; track r.rate_id) {
                <li>
                  <span>{{ r.sequence }}. {{ r.name }}</span>
                  <span>
                    @if (r.type === 'PERCENT') {
                      {{ fmt(r) }}
                    } @else {
                      {{ plain(r.rate) | money }}
                    }
                    @if (r.is_compound) {
                      <small class="field-hint">
                        · {{ 'catalog.taxes.rates.compoundShort' | transloco }}</small
                      >
                    }
                  </span>
                </li>
              }
            </ul>
          } @else {
            <p class="field-hint">{{ 'catalog.effectiveTax.noRates' | transloco }}</p>
          }
        } @else {
          <p class="field-hint">{{ 'catalog.effectiveTax.none' | transloco }}</p>
        }
        <small class="field-hint">
          {{
            (settings.pricesIncludeTax()
              ? 'catalog.price.includesTax'
              : 'catalog.price.excludesTax'
            ) | transloco
          }}
        </small>
      } @else if (failed()) {
        <p class="field-hint">{{ 'admin.common.loadError' | transloco }}</p>
      }
    </section>
  `,
  styles: `
    h2 {
      margin: 0 0 0.5rem;
      font-size: 1.125rem;
    }
    .rates {
      list-style: none;
      margin: 0.5rem 0;
      padding: 0;
    }
    .rates li {
      display: flex;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.25rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
    }
  `,
})
export class EffectiveTaxCardComponent {
  private readonly api = inject(TaxesApi);
  protected readonly settings = inject(BusinessSettingsStore);

  readonly productId = input.required<string>();
  /** Any value change reloads the card (e.g. after saving the product's category or tax profile). */
  readonly refreshKey = input<unknown>(null);

  protected readonly data = signal<EffectiveTax | null>(null);
  protected readonly failed = signal(false);

  constructor() {
    effect(() => {
      const id = this.productId();
      this.refreshKey();
      firstValueFrom(this.api.effectiveTax(id))
        .then((t) => {
          this.data.set(t);
          this.failed.set(false);
        })
        .catch(() => this.failed.set(true));
    });
  }

  protected fmt(r: { rate: string; type: 'PERCENT' | 'FIXED_PER_UNIT' }): string {
    return formatRate(r.rate, r.type);
  }
  protected plain(rate: string): string {
    return trimRate(rate);
  }
}
