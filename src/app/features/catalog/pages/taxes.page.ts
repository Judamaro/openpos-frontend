// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { TabsModule } from 'primeng/tabs';
import { firstValueFrom } from 'rxjs';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { TaxProfilesTab } from '../components/tax-profiles.tab';
import { TaxRatesTab } from '../components/tax-rates.tab';
import { TaxRate } from '../data/models';
import { TaxesApi } from '../data/taxes.api';

/** CFG-05: tax rates and tax profiles. */
@Component({
  selector: 'app-taxes-page',
  imports: [TranslocoPipe, TabsModule, PageHeaderComponent, TaxRatesTab, TaxProfilesTab],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'catalog.taxes.title' | transloco"
      [subtitle]="'catalog.taxes.subtitle' | transloco"
    />
    <p-tabs value="profiles">
      <p-tablist>
        <p-tab value="profiles" data-testid="tab-profiles">
          {{ 'catalog.taxes.tabs.profiles' | transloco }}
        </p-tab>
        <p-tab value="rates" data-testid="tab-rates">
          {{ 'catalog.taxes.tabs.rates' | transloco }}
        </p-tab>
      </p-tablist>
      <p-tabpanels>
        <p-tabpanel value="profiles">
          <app-tax-profiles-tab [rates]="rates()" (ratesChanged)="onTemplateImported()" />
        </p-tabpanel>
        <p-tabpanel value="rates">
          <app-tax-rates-tab #ratesTab (changed)="loadRates()" />
        </p-tabpanel>
      </p-tabpanels>
    </p-tabs>
  `,
})
export class TaxesPage implements OnInit {
  private readonly api = inject(TaxesApi);
  protected readonly rates = signal<TaxRate[]>([]);
  private readonly ratesTab = viewChild(TaxRatesTab);

  ngOnInit(): void {
    void this.loadRates();
  }

  protected onTemplateImported(): void {
    void this.loadRates();
    void this.ratesTab()?.reload();
  }

  protected async loadRates(): Promise<void> {
    try {
      this.rates.set(await firstValueFrom(this.api.rates()));
    } catch {
      /* the rates tab shows its own error */
    }
  }
}
