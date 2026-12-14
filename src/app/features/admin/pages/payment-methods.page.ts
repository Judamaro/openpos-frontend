// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { catchError, firstValueFrom, of } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { LayawaySettingsComponent } from '../components/layaway-settings.component';
import { PaymentMethodDialogComponent } from '../components/payment-method-dialog.component';
import { BranchesApi } from '../data/branches.api';
import { Branch, PaymentMethod } from '../data/models';
import { PaymentMethodsApi } from '../data/payment-methods.api';

/** PAG-01: payment methods catalog; PAG-03: the layaway rules below it. */
@Component({
  selector: 'app-payment-methods-page',
  imports: [
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
    PaymentMethodDialogComponent,
    LayawaySettingsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.payments.title' | transloco"
      [subtitle]="'admin.payments.subtitle' | transloco"
    >
      <p-button
        icon="pi pi-plus"
        [label]="'admin.payments.create' | transloco"
        data-testid="pm-create"
        (onClick)="open(null)"
      />
    </app-page-header>
    @if (error()) {
      <p-message severity="error">{{ error() }}</p-message>
    }
    <div class="panel">
      <p-table [value]="items()" dataKey="id" styleClass="stack-table" [loading]="loading()">
        <ng-template #header>
          <tr>
            <th>{{ 'admin.payments.sortOrder' | transloco }}</th>
            <th>{{ 'admin.payments.code' | transloco }}</th>
            <th>{{ 'admin.payments.name' | transloco }}</th>
            <th>{{ 'admin.payments.kind' | transloco }}</th>
            <th>{{ 'admin.payments.flags' | transloco }}</th>
            <th>{{ 'admin.common.statusLabel' | transloco }}</th>
            <th></th>
          </tr>
        </ng-template>
        <ng-template #body let-m>
          <tr>
            <td [attr.data-label]="'admin.payments.sortOrder' | transloco">{{ m.sort_order }}</td>
            <td [attr.data-label]="'admin.payments.code' | transloco">
              <code>{{ m.code }}</code>
            </td>
            <td [attr.data-label]="'admin.payments.name' | transloco">{{ m.name }}</td>
            <td [attr.data-label]="'admin.payments.kind' | transloco">
              {{ 'admin.payments.kinds.' + m.kind | transloco }}
            </td>
            <td [attr.data-label]="'admin.payments.flags' | transloco">
              {{ flags(m) }}
            </td>
            <td [attr.data-label]="'admin.common.statusLabel' | transloco">
              <app-status-tag
                [status]="m.status === 'ACTIVE' ? 'ACTIVE' : 'DISABLED'"
                [label]="'admin.common.status.' + m.status | transloco"
              />
            </td>
            <td>
              <div class="row-actions">
                <p-button
                  icon="pi pi-pencil"
                  [text]="true"
                  severity="secondary"
                  [ariaLabel]="'common.edit' | transloco"
                  (onClick)="open(m)"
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
                  icon="pi-credit-card"
                  [title]="'admin.payments.empty' | transloco"
                />
              }
            </td></tr
        ></ng-template>
      </p-table>
    </div>
    <app-layaway-settings />
    <app-payment-method-dialog
      [(visible)]="dialogOpen"
      [method]="editing()"
      [branches]="branches()"
      (saved)="reload()"
      (deleted)="reload()"
    />
  `,
})
export class PaymentMethodsPage implements OnInit {
  private readonly api = inject(PaymentMethodsApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly i18n = inject(TranslocoService);

  protected readonly items = signal<PaymentMethod[]>([]);
  protected readonly branches = signal<Branch[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<PaymentMethod | null>(null);

  ngOnInit(): void {
    void this.reload();
    void firstValueFrom(
      this.branchesApi.branches().pipe(catchError(() => of([] as Branch[]))),
    ).then((b) => this.branches.set(b));
  }

  protected open(m: PaymentMethod | null): void {
    this.editing.set(m);
    this.dialogOpen.set(true);
  }

  protected flags(m: PaymentMethod): string {
    const f: string[] = [];
    if (m.requires_reference) f.push(this.i18n.translate('admin.payments.requiresReferenceShort'));
    if (m.opens_drawer) f.push(this.i18n.translate('admin.payments.opensDrawerShort'));
    return f.join(' · ') || '—';
  }

  protected async reload(): Promise<void> {
    this.loading.set(true);
    try {
      const list = await firstValueFrom(this.api.list());
      this.items.set(
        [...list].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)),
      );
      this.error.set(null);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.loading.set(false);
    }
  }
}
