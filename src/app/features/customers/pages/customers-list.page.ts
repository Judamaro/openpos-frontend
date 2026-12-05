// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { debounceTime, filter, map } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { Customer, CustomerListItem } from '@shared/customers/customer.models';
import { CustomersApi } from '@shared/customers/customers.api';
import { CursorList } from '@shared/state/cursor-list';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { CustomerFormDialogComponent } from '../components/customer-form-dialog.component';

/** CLI-01: the customer list, by name and paginated (`GET /customers`), filtered by name, document, phone or e-mail. */
@Component({
  selector: 'app-customers-list-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    InputTextModule,
    MessageModule,
    TableModule,
    CustomerFormDialogComponent,
    EmptyStateComponent,
    PageHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'customers.title' | transloco"
      [subtitle]="'customers.subtitle' | transloco"
    >
      @if (canCreate()) {
        <p-button
          icon="pi pi-user-plus"
          [label]="'customers.new' | transloco"
          data-testid="customer-new"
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
        [placeholder]="'customers.searchPlaceholder' | transloco"
        [attr.aria-label]="'customers.searchPlaceholder' | transloco"
        [ngModel]="query()"
        (ngModelChange)="query.set($event)"
        data-testid="customers-search"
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
        data-testid="customers-table"
      >
        <ng-template #header>
          <tr>
            <th>{{ 'customers.cols.name' | transloco }}</th>
            <th>{{ 'customers.cols.document' | transloco }}</th>
            <th>{{ 'customers.cols.phone' | transloco }}</th>
            <th>{{ 'customers.cols.email' | transloco }}</th>
          </tr>
        </ng-template>
        <ng-template #body let-c>
          <tr [attr.data-testid]="'customer-row-' + c.id">
            <td [attr.data-label]="'customers.cols.name' | transloco">
              <a [routerLink]="['/customers', c.id]" data-testid="customer-link">{{
                c.full_name
              }}</a>
            </td>
            <td [attr.data-label]="'customers.cols.document' | transloco">
              {{ c.document_type ? c.document_type + ' ' + (c.document_number ?? '') : '' }}
            </td>
            <td [attr.data-label]="'customers.cols.phone' | transloco">
              {{ c.phone_e164 ?? '' }}
            </td>
            <td [attr.data-label]="'customers.cols.email' | transloco">{{ c.email ?? '' }}</td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (!list.loading()) {
                <app-empty-state
                  icon="pi-users"
                  [title]="(query().trim() ? 'customers.none' : 'customers.empty') | transloco"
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
            data-testid="customers-load-more"
          />
        </div>
      }
    </div>

    <app-customer-form-dialog
      [(visible)]="formVisible"
      [initialName]="query().trim()"
      (saved)="onCreated($event)"
    />
  `,
  styles: `
    .search {
      width: 100%;
      max-width: 28rem;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 0.75rem;
    }
  `,
})
export class CustomersListPage {
  private readonly api = inject(CustomersApi);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);

  protected readonly query = signal('');
  protected readonly formVisible = signal(false);
  protected readonly canCreate = computed(() => this.auth.hasPermission('customers.create'));

  /** The filter in force (debounced, trimmed): list pages and cursors always belong to it. */
  private readonly applied = signal('');
  protected readonly list = new CursorList<CustomerListItem>((cursor) =>
    this.api.list(this.applied(), cursor),
  );

  constructor() {
    this.list.reset();
    toObservable(this.query)
      .pipe(
        debounceTime(250),
        map((q) => q.trim()),
        // Compared with the filter in force, not with the previous emission: the first debounced value can
        // already be a typed filter, and it must not be dropped.
        filter((term) => term !== this.applied()),
        takeUntilDestroyed(),
      )
      .subscribe((term) => {
        this.applied.set(term);
        this.list.reset();
      });
  }

  protected onCreated(c: Customer): void {
    void this.router.navigate(['/customers', c.id]);
  }
}
