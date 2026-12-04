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
import {
  EMPTY,
  Observable,
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  skip,
  switchMap,
  tap,
  throwError,
} from 'rxjs';
import { isApiError } from '@core/api/problem';
import { CursorPage } from '@core/api/pagination';
import { AuthStore } from '@core/auth/auth.store';
import {
  Customer,
  CustomerListItem,
  CustomerSearchResult,
} from '@shared/customers/customer.models';
import { CustomersApi } from '@shared/customers/customers.api';
import { CursorList } from '@shared/state/cursor-list';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { CustomerFormDialogComponent } from '../components/customer-form-dialog.component';

const MIN_CHARS = 2;

type Row = CustomerListItem | CustomerSearchResult;

/**
 * CLI-01: the customer list, by name and paginated (`GET /customers`), filtered by name, document, phone or e-mail.
 * On a backend without the list endpoint (404/405) the page falls back to search only (`GET /customers/search`).
 */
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
      @if (!listSupported() && !enough()) {
        <app-empty-state
          icon="pi-users"
          [title]="'customers.hintTitle' | transloco"
          [description]="'customers.hint' | transloco"
        />
      } @else {
        <p-table
          [value]="rows()"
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
                  <app-empty-state
                    icon="pi-users"
                    [title]="(query().trim() ? 'customers.none' : 'customers.empty') | transloco"
                  />
                }
              </td></tr
          ></ng-template>
        </p-table>
        @if (listSupported() && list.hasMore()) {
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
  protected readonly enough = computed(() => this.query().trim().length >= MIN_CHARS);

  /** False once the backend answered the list with 404/405: the page then works as a search. */
  protected readonly listSupported = signal(true);
  protected readonly list = new CursorList<CustomerListItem>((cursor) => this.fetchPage(cursor));

  // Search-only fallback.
  private readonly results = signal<CustomerSearchResult[]>([]);
  private readonly searching = signal(false);
  private readonly searchFailed = signal(false);

  protected readonly rows = computed<Row[]>(() =>
    this.listSupported() ? this.list.items() : this.results(),
  );
  protected readonly loading = computed(() =>
    this.listSupported() ? this.list.loading() : this.searching(),
  );
  protected readonly failed = computed(() =>
    this.listSupported() ? this.list.error() : this.searchFailed(),
  );

  constructor() {
    this.list.reset();
    const query$ = toObservable(this.query).pipe(
      debounceTime(250),
      map((q) => q.trim()),
      distinctUntilChanged(),
    );
    // The list reloads from its first page when the filter changes (the first value is the reset above).
    query$.pipe(skip(1), takeUntilDestroyed()).subscribe(() => {
      if (this.listSupported()) this.list.reset();
    });
    query$
      .pipe(
        switchMap((term) => {
          if (this.listSupported()) return EMPTY;
          if (term.length < MIN_CHARS) {
            this.results.set([]);
            this.searching.set(false);
            return of(null);
          }
          this.searching.set(true);
          this.searchFailed.set(false);
          return this.api.search(term, 50).pipe(
            catchError(() => {
              this.searchFailed.set(true);
              return of([] as CustomerSearchResult[]);
            }),
            tap(() => this.searching.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((list) => {
        if (list) this.results.set(list);
      });
  }

  private fetchPage(cursor: string | null): Observable<CursorPage<CustomerListItem>> {
    return this.api.list(this.query(), cursor).pipe(
      catchError((e: unknown) => {
        if (isApiError(e) && (e.status === 404 || e.status === 405)) {
          this.listSupported.set(false);
          this.searchFallback();
          return of({ data: [], next_cursor: null });
        }
        return throwError(() => e);
      }),
    );
  }

  /** Runs the current filter as a search once the page switched to the fallback. */
  private searchFallback(): void {
    const term = this.query().trim();
    if (term.length < MIN_CHARS) return;
    this.searching.set(true);
    this.api
      .search(term, 50)
      .pipe(catchError(() => (this.searchFailed.set(true), of([] as CustomerSearchResult[]))))
      .subscribe((list) => {
        this.results.set(list);
        this.searching.set(false);
      });
  }

  protected onCreated(c: Customer): void {
    void this.router.navigate(['/customers', c.id]);
  }
}
