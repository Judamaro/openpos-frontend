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
import { catchError, debounceTime, distinctUntilChanged, of, switchMap, tap } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { Customer, CustomerSearchResult } from '@shared/customers/customer.models';
import { CustomersApi } from '@shared/customers/customers.api';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { CustomerFormDialogComponent } from '../components/customer-form-dialog.component';

const MIN_CHARS = 2;

/** CLI-01: there is no customer list endpoint: customers are found by name, document, phone or e-mail. */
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

    @if (failed()) {
      <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
    }
    <div class="panel">
      @if (!enough()) {
        <app-empty-state
          icon="pi-users"
          [title]="'customers.hintTitle' | transloco"
          [description]="'customers.hint' | transloco"
        />
      } @else {
        <p-table
          [value]="results()"
          dataKey="id"
          styleClass="stack-table"
          [loading]="loading()"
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
                @if (!loading()) {
                  <app-empty-state icon="pi-users" [title]="'customers.none' | transloco" />
                }
              </td></tr
          ></ng-template>
        </p-table>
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
  `,
})
export class CustomersListPage {
  private readonly api = inject(CustomersApi);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);

  protected readonly query = signal('');
  protected readonly results = signal<CustomerSearchResult[]>([]);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  protected readonly formVisible = signal(false);
  protected readonly canCreate = computed(() => this.auth.hasPermission('customers.create'));
  protected readonly enough = computed(() => this.query().trim().length >= MIN_CHARS);

  constructor() {
    toObservable(this.query)
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        switchMap((q) => {
          const term = q.trim();
          if (term.length < MIN_CHARS) {
            this.results.set([]);
            this.loading.set(false);
            return of(null);
          }
          this.loading.set(true);
          this.failed.set(false);
          return this.api.search(term, 50).pipe(
            catchError(() => {
              this.failed.set(true);
              return of([] as CustomerSearchResult[]);
            }),
            tap(() => this.loading.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((list) => {
        if (list) this.results.set(list);
      });
  }

  protected onCreated(c: Customer): void {
    void this.router.navigate(['/customers', c.id]);
  }
}
