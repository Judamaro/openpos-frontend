// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, OnInit, inject, output, signal } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { ConfirmService } from '@shared/ui/confirm.service';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { TaxRate } from '../data/models';
import { formatRate, trimRate } from '../data/tax-format';
import { TaxesApi } from '../data/taxes.api';
import { TaxRateDialogComponent } from './tax-rate-dialog.component';

/** "Rates" tab of /catalog/taxes. */
@Component({
  selector: 'app-tax-rates-tab',
  imports: [
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    MoneyPipe,
    EmptyStateComponent,
    StatusTagComponent,
    TaxRateDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toolbar">
      <p-button
        icon="pi pi-plus"
        [label]="'catalog.taxes.rates.create' | transloco"
        data-testid="rate-create"
        (onClick)="open(null)"
      />
    </div>
    @if (error()) {
      <p-message severity="error">{{ error() }}</p-message>
    }
    <div class="panel">
      <p-table [value]="items()" dataKey="id" styleClass="stack-table" [loading]="loading()">
        <ng-template #header>
          <tr>
            <th>{{ 'catalog.taxes.rates.name' | transloco }}</th>
            <th>{{ 'catalog.taxes.rates.type' | transloco }}</th>
            <th>{{ 'catalog.taxes.rates.rate' | transloco }}</th>
            <th>{{ 'catalog.taxes.rates.fiscalCode' | transloco }}</th>
            <th>{{ 'catalog.taxes.rates.validity' | transloco }}</th>
            <th>{{ 'admin.common.statusLabel' | transloco }}</th>
            <th></th>
          </tr>
        </ng-template>
        <ng-template #body let-r>
          <tr [attr.data-testid]="'rate-row-' + r.name">
            <td [attr.data-label]="'catalog.taxes.rates.name' | transloco">
              {{ r.name }}
              @if (r.is_compound) {
                <small class="field-hint"
                  >· {{ 'catalog.taxes.rates.compoundShort' | transloco }}</small
                >
              }
            </td>
            <td [attr.data-label]="'catalog.taxes.rates.type' | transloco">
              {{ 'catalog.taxes.rates.types.' + r.type | transloco }}
            </td>
            <td [attr.data-label]="'catalog.taxes.rates.rate' | transloco">
              @if (r.type === 'PERCENT') {
                {{ fmt(r) }}
              } @else {
                {{ plain(r.rate) | money }}
              }
            </td>
            <td [attr.data-label]="'catalog.taxes.rates.fiscalCode' | transloco">
              {{ r.fiscal_code || '—' }}
            </td>
            <td [attr.data-label]="'catalog.taxes.rates.validity' | transloco">
              {{ r.valid_from || '…' }} → {{ r.valid_to || '…' }}
            </td>
            <td [attr.data-label]="'admin.common.statusLabel' | transloco">
              <app-status-tag
                [status]="r.status === 'ACTIVE' ? 'ACTIVE' : 'DISABLED'"
                [label]="'admin.common.status.' + r.status | transloco"
              />
            </td>
            <td>
              <div class="row-actions">
                <p-button
                  icon="pi pi-pencil"
                  [text]="true"
                  severity="secondary"
                  [ariaLabel]="'common.edit' | transloco"
                  (onClick)="open(r)"
                />
                <p-button
                  icon="pi pi-trash"
                  [text]="true"
                  severity="danger"
                  [ariaLabel]="'common.delete' | transloco"
                  (onClick)="remove(r)"
                />
              </div>
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (!loading()) {
                <app-empty-state
                  icon="pi-percentage"
                  [title]="'catalog.taxes.rates.empty' | transloco"
                />
              }
            </td></tr
        ></ng-template>
      </p-table>
    </div>
    <app-tax-rate-dialog
      [(visible)]="dialogOpen"
      [rate]="editing()"
      (saved)="onSaved()"
      (stale)="reload()"
    />
  `,
})
export class TaxRatesTab implements OnInit {
  private readonly api = inject(TaxesApi);
  private readonly i18n = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(MessageService);

  /** Rates changed: sibling tabs (profiles) may need to refresh. */
  readonly changed = output<void>();

  protected readonly items = signal<TaxRate[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<TaxRate | null>(null);

  ngOnInit(): void {
    void this.reload();
  }

  protected fmt(r: TaxRate): string {
    return formatRate(r.rate, r.type);
  }
  protected plain(rate: string): string {
    return trimRate(rate);
  }

  protected open(r: TaxRate | null): void {
    this.editing.set(r);
    this.dialogOpen.set(true);
  }

  protected onSaved(): void {
    void this.reload();
    this.changed.emit();
  }

  protected async remove(r: TaxRate): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('catalog.taxes.rates.deleteConfirm', { name: r.name }),
      danger: true,
    });
    if (!ok) return;
    try {
      await firstValueFrom(this.api.deleteRate(r.id));
      this.onSaved();
    } catch (e) {
      this.toast.add({
        severity: 'error',
        summary: apiErrorMessage(this.i18n, e),
        life: 6000,
      });
    }
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    try {
      this.items.set(await firstValueFrom(this.api.rates()));
      this.error.set(null);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.loading.set(false);
    }
  }
}
