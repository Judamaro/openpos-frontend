// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { ConfirmService } from '@shared/ui/confirm.service';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { TaxProfile, TaxRate, TaxTemplateImportResult } from '../data/models';
import { formatRate } from '../data/tax-format';
import { TaxesApi } from '../data/taxes.api';
import { TaxProfileDialogComponent } from './tax-profile-dialog.component';

/** "Profiles" tab of /catalog/taxes, including the Colombia (DIAN) template import. */
@Component({
  selector: 'app-tax-profiles-tab',
  imports: [
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    TagModule,
    EmptyStateComponent,
    StatusTagComponent,
    TaxProfileDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toolbar">
      <p-button
        icon="pi pi-plus"
        [label]="'catalog.taxes.profiles.create' | transloco"
        data-testid="profile-create"
        (onClick)="open(null)"
      />
      <p-button
        icon="pi pi-download"
        severity="secondary"
        [outlined]="true"
        [label]="'catalog.taxes.profiles.importCo' | transloco"
        [loading]="importing()"
        data-testid="profile-import-co"
        (onClick)="importTemplate()"
      />
    </div>
    @if (error()) {
      <p-message severity="error">{{ error() }}</p-message>
    }
    @if (importResult(); as r) {
      <p-message severity="success" data-testid="import-result" [closable]="true">
        {{
          'catalog.taxes.profiles.importResult'
            | transloco
              : {
                  rates: r.rates_created,
                  profiles: r.profiles_created,
                  skipped: r.skipped,
                }
        }}
      </p-message>
    }
    <div class="panel">
      <p-table [value]="items()" dataKey="id" styleClass="stack-table" [loading]="loading()">
        <ng-template #header>
          <tr>
            <th>{{ 'catalog.taxes.profiles.name' | transloco }}</th>
            <th>{{ 'catalog.taxes.profiles.rates' | transloco }}</th>
            <th>{{ 'admin.common.statusLabel' | transloco }}</th>
            <th></th>
          </tr>
        </ng-template>
        <ng-template #body let-p>
          <tr [attr.data-testid]="'profile-row-' + p.name">
            <td [attr.data-label]="'catalog.taxes.profiles.name' | transloco">
              {{ p.name }}
              @if (p.is_default) {
                <p-tag severity="info" [value]="'catalog.taxes.profiles.defaultTag' | transloco" />
              }
            </td>
            <td [attr.data-label]="'catalog.taxes.profiles.rates' | transloco">
              {{ ratesText(p) }}
            </td>
            <td [attr.data-label]="'admin.common.statusLabel' | transloco">
              <app-status-tag
                [status]="p.status === 'ACTIVE' ? 'ACTIVE' : 'DISABLED'"
                [label]="'admin.common.status.' + p.status | transloco"
              />
            </td>
            <td>
              <div class="row-actions">
                <p-button
                  icon="pi pi-pencil"
                  [text]="true"
                  severity="secondary"
                  [ariaLabel]="'common.edit' | transloco"
                  (onClick)="open(p)"
                />
                <p-button
                  icon="pi pi-trash"
                  [text]="true"
                  severity="danger"
                  [ariaLabel]="'common.delete' | transloco"
                  (onClick)="remove(p)"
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
                  icon="pi-list"
                  [title]="'catalog.taxes.profiles.empty' | transloco"
                  [description]="'catalog.taxes.profiles.emptyHint' | transloco"
                />
              }
            </td></tr
        ></ng-template>
      </p-table>
    </div>
    <app-tax-profile-dialog
      [(visible)]="dialogOpen"
      [profile]="editing()"
      [rates]="rates()"
      (saved)="onSaved()"
      (stale)="reload()"
    />
  `,
})
export class TaxProfilesTab implements OnInit {
  private readonly api = inject(TaxesApi);
  private readonly i18n = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(MessageService);

  /** Rates, owned by the page (shared with the rates tab). */
  readonly rates = input<TaxRate[]>([]);
  /** The template import created rates: the page reloads them. */
  readonly ratesChanged = output<void>();

  protected readonly items = signal<TaxProfile[]>([]);
  protected readonly loading = signal(true);
  protected readonly importing = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<TaxProfile | null>(null);
  protected readonly importResult = signal<TaxTemplateImportResult | null>(null);

  ngOnInit(): void {
    void this.reload();
  }

  protected ratesText(p: TaxProfile): string {
    if (!p.rates.length) return this.i18n.translate('catalog.taxes.profiles.noRatesShort');
    return [...p.rates]
      .sort((a, b) => a.sequence - b.sequence)
      .map((r) => `${r.name} (${formatRate(r.rate, r.type)})`)
      .join(' → ');
  }

  protected open(p: TaxProfile | null): void {
    this.editing.set(p);
    this.dialogOpen.set(true);
  }

  protected onSaved(): void {
    void this.reload();
  }

  protected async importTemplate(): Promise<void> {
    this.importing.set(true);
    try {
      this.importResult.set(await firstValueFrom(this.api.importTemplate('co-dian')));
      this.error.set(null);
      await this.reload();
      this.ratesChanged.emit();
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.importing.set(false);
    }
  }

  protected async remove(p: TaxProfile): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('catalog.taxes.profiles.deleteConfirm', { name: p.name }),
      danger: true,
    });
    if (!ok) return;
    try {
      await firstValueFrom(this.api.deleteProfile(p.id));
      await this.reload();
    } catch (e) {
      if (isApiError(e) && e.code === 'TAX_PROFILE_IN_USE' && p.status === 'ACTIVE') {
        const deactivate = await this.confirm.ask({
          message: this.i18n.translate('catalog.taxes.profiles.inUseDeactivate', { name: p.name }),
          acceptLabel: this.i18n.translate('catalog.taxes.profiles.deactivate'),
        });
        if (deactivate) await this.deactivate(p);
        return;
      }
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
    }
  }

  private async deactivate(p: TaxProfile): Promise<void> {
    try {
      await firstValueFrom(this.api.updateProfile(p.id, { status: 'INACTIVE' }, p.version));
      await this.reload();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
    }
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    try {
      this.items.set(await firstValueFrom(this.api.profiles()));
      this.error.set(null);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.loading.set(false);
    }
  }
}
