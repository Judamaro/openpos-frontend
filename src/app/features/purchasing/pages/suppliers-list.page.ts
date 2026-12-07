// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { debounceTime, filter, map } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { CursorList } from '@shared/state/cursor-list';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { SupplierDialogComponent } from '../components/supplier-dialog.component';
import { Supplier, SupplierStatus } from '../data/models';
import { SuppliersApi } from '../data/suppliers.api';

/** COM-01: suppliers by name (`GET /suppliers`), searched by name, tax id or code and filtered by status. */
@Component({
  selector: 'app-suppliers-list-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    TableModule,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
    SupplierDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'purchasing.suppliers.title' | transloco"
      [subtitle]="'purchasing.suppliers.subtitle' | transloco"
    >
      @if (canManage()) {
        <p-button
          icon="pi pi-plus"
          [label]="'purchasing.suppliers.new' | transloco"
          data-testid="supplier-new"
          (onClick)="formVisible.set(true)"
        />
      }
    </app-page-header>

    <div class="toolbar">
      <input
        pInputText
        type="search"
        class="search"
        autocomplete="off"
        [placeholder]="'purchasing.suppliers.searchPlaceholder' | transloco"
        [attr.aria-label]="'purchasing.suppliers.searchPlaceholder' | transloco"
        [ngModel]="query()"
        (ngModelChange)="query.set($event)"
        data-testid="suppliers-search"
      />
      <p-select
        [options]="statusOptions()"
        optionLabel="label"
        optionValue="value"
        [ngModel]="status()"
        (ngModelChange)="onStatus($event)"
        [ariaLabel]="'purchasing.suppliers.status' | transloco"
        data-testid="suppliers-status"
      />
    </div>

    @if (list.error()) {
      <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
    }
    <div class="panel">
      <p-table
        [value]="list.items()"
        dataKey="id"
        styleClass="stack-table"
        [loading]="list.loading()"
        data-testid="suppliers-table"
      >
        <ng-template #header>
          <tr>
            <th>{{ 'purchasing.suppliers.name' | transloco }}</th>
            <th>{{ 'purchasing.suppliers.code' | transloco }}</th>
            <th>{{ 'purchasing.suppliers.taxId' | transloco }}</th>
            <th>{{ 'purchasing.suppliers.contact' | transloco }}</th>
            <th>{{ 'purchasing.suppliers.paymentTerms' | transloco }}</th>
            <th>{{ 'purchasing.suppliers.status' | transloco }}</th>
          </tr>
        </ng-template>
        <ng-template #body let-s>
          <tr [attr.data-testid]="'supplier-row-' + s.id">
            <td [attr.data-label]="'purchasing.suppliers.name' | transloco">
              <a [routerLink]="['/purchasing/suppliers', s.id]">{{ s.name }}</a>
            </td>
            <td [attr.data-label]="'purchasing.suppliers.code' | transloco">{{ s.code ?? '' }}</td>
            <td [attr.data-label]="'purchasing.suppliers.taxId' | transloco">
              {{ s.tax_id ?? '' }}
            </td>
            <td [attr.data-label]="'purchasing.suppliers.contact' | transloco">
              {{ s.email ?? s.phone ?? '' }}
            </td>
            <td [attr.data-label]="'purchasing.suppliers.paymentTerms' | transloco">
              {{ 'purchasing.suppliers.daysN' | transloco: { n: s.payment_terms_days } }}
            </td>
            <td [attr.data-label]="'purchasing.suppliers.status' | transloco">
              <app-status-tag
                [status]="s.status"
                [label]="'purchasing.suppliers.statuses.' + s.status | transloco"
              />
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (!list.loading()) {
                <app-empty-state
                  icon="pi-truck"
                  [title]="
                    (applied().q || applied().status
                      ? 'purchasing.suppliers.none'
                      : 'purchasing.suppliers.empty'
                    ) | transloco
                  "
                />
              }
            </td></tr
        ></ng-template>
      </p-table>
      @if (list.hasMore()) {
        <div class="more">
          <p-button
            [label]="'common.loadMore' | transloco"
            severity="secondary"
            [outlined]="true"
            [loading]="list.loading()"
            (onClick)="list.loadMore()"
            data-testid="suppliers-load-more"
          />
        </div>
      }
    </div>

    <app-supplier-dialog [(visible)]="formVisible" (saved)="onCreated($event)" />
  `,
  styles: `
    .toolbar {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .search {
      flex: 1;
      min-width: 12rem;
      max-width: 28rem;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 0.75rem;
    }
  `,
})
export class SuppliersListPage {
  private readonly api = inject(SuppliersApi);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);

  protected readonly query = signal('');
  /** Active suppliers by default: the ones purchase orders can use. */
  protected readonly status = signal<SupplierStatus | null>('ACTIVE');
  protected readonly formVisible = signal(false);
  protected readonly canManage = computed(() =>
    this.auth.hasPermission('purchasing.suppliers.manage'),
  );
  private readonly lang = toSignal(this.i18n.langChanges$, {
    initialValue: this.i18n.getActiveLang(),
  });
  protected readonly statusOptions = computed(() => {
    this.lang();
    return [
      { value: 'ACTIVE', label: this.i18n.translate('purchasing.suppliers.statuses.ACTIVE') },
      { value: 'INACTIVE', label: this.i18n.translate('purchasing.suppliers.statuses.INACTIVE') },
      { value: null, label: this.i18n.translate('purchasing.suppliers.allStatuses') },
    ];
  });

  /** The filter in force (debounced search, trimmed): list pages and cursors always belong to it. */
  protected readonly applied = signal<{ q: string; status: SupplierStatus | null }>({
    q: '',
    status: 'ACTIVE',
  });
  protected readonly list = new CursorList<Supplier>((cursor) =>
    this.api.list({ ...this.applied(), cursor }),
  );

  constructor() {
    this.list.reset();
    toObservable(this.query)
      .pipe(
        debounceTime(250),
        map((q) => q.trim()),
        filter((q) => q !== this.applied().q),
        takeUntilDestroyed(),
      )
      .subscribe((q) => this.apply({ ...this.applied(), q }));
  }

  protected onStatus(status: SupplierStatus | null): void {
    this.status.set(status);
    this.apply({ ...this.applied(), status });
  }

  private apply(f: { q: string; status: SupplierStatus | null }): void {
    this.applied.set(f);
    this.list.reset();
  }

  protected onCreated(s: Supplier): void {
    void this.router.navigate(['/purchasing/suppliers', s.id]);
  }
}
