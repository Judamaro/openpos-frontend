// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { Category, buildCategoryTree, flattenCategoryTree } from '@shared/catalog/category-tree';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { CategoryTreeSelectComponent } from '@shared/ui/category-tree-select/category-tree-select.component';
import { ConfirmService } from '@shared/ui/confirm.service';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { CursorList } from '@shared/state/cursor-list';
import { ListSort } from '@shared/state/list-sort';
import { saveResponse } from '@shared/util/download';
import { CategoriesApi } from '../data/categories.api';
import { Product, ProductListQuery } from '../data/models';
import { ProductsApi } from '../data/products.api';

type StatusFilter = ProductListQuery['status'];

/** CAT-01: product list with search, status and category filters; CSV export. */
@Component({
  selector: 'app-products-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    IconFieldModule,
    InputIconModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    TableModule,
    MoneyPipe,
    CategoryTreeSelectComponent,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'catalog.products.title' | transloco"
      [subtitle]="'catalog.products.subtitle' | transloco"
    >
      @if (canExport()) {
        <p-button
          icon="pi pi-download"
          severity="secondary"
          [outlined]="true"
          [label]="'catalog.products.export' | transloco"
          [loading]="exporting()"
          data-testid="product-export"
          (onClick)="exportCsv()"
        />
      }
      @if (canCreate()) {
        <p-button
          icon="pi pi-plus"
          [label]="'catalog.products.create' | transloco"
          routerLink="/catalog/products/new"
          data-testid="product-create"
        />
      }
    </app-page-header>

    <div class="toolbar filters">
      <p-iconfield class="filters__search">
        <p-inputicon class="pi pi-search" />
        <input
          pInputText
          type="search"
          [ngModel]="q()"
          (ngModelChange)="onSearch($event)"
          [placeholder]="'catalog.products.search' | transloco"
          [attr.aria-label]="'catalog.products.search' | transloco"
          data-testid="product-search"
        />
      </p-iconfield>
      <p-select
        [options]="statusOptions()"
        optionLabel="label"
        optionValue="value"
        [ngModel]="status()"
        (ngModelChange)="onStatus($event)"
        [ariaLabel]="'catalog.products.status' | transloco"
        appendTo="body"
      />
      <app-category-tree-select
        class="filters__category"
        [categories]="categories()"
        [ngModel]="category()"
        (ngModelChange)="onCategory($event)"
        [placeholder]="'catalog.products.allCategories' | transloco"
      />
    </div>

    @if (list.error()) {
      <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
    }
    <div class="panel">
      <p-table
        [value]="list.items()"
        [lazy]="true"
        [lazyLoadOnInit]="false"
        (onLazyLoad)="sort.apply($event)"
        dataKey="id"
        styleClass="stack-table"
        [loading]="list.loading()"
      >
        <ng-template #header>
          <tr>
            <th pSortableColumn="sku">
              {{ 'catalog.products.sku' | transloco }} <p-sort-icon field="sku" />
            </th>
            <th pSortableColumn="name">
              {{ 'catalog.products.name' | transloco }} <p-sort-icon field="name" />
            </th>
            <th>{{ 'catalog.products.category' | transloco }}</th>
            <th class="num" pSortableColumn="price">
              {{ 'catalog.products.price' | transloco }} <p-sort-icon field="price" />
            </th>
            <th>{{ 'admin.common.statusLabel' | transloco }}</th>
            <th></th>
          </tr>
        </ng-template>
        <ng-template #body let-p>
          <tr [attr.data-testid]="'product-row-' + p.variant.sku">
            <td [attr.data-label]="'catalog.products.sku' | transloco">
              <code>{{ p.variant.sku }}</code>
            </td>
            <td [attr.data-label]="'catalog.products.name' | transloco">
              <a [routerLink]="['/catalog/products', p.id]">{{ p.name }}</a>
              @if (p.variant.name_suffix) {
                <small class="field-hint"> {{ p.variant.name_suffix }}</small>
              }
            </td>
            <td [attr.data-label]="'catalog.products.category' | transloco">
              {{ categoryPath(p.category_id) || '—' }}
            </td>
            <td class="num" [attr.data-label]="'catalog.products.price' | transloco">
              {{ p.variant.price | money }}
            </td>
            <td [attr.data-label]="'admin.common.statusLabel' | transloco">
              <app-status-tag
                [status]="p.status"
                [label]="'catalog.status.' + p.status | transloco"
              />
            </td>
            <td>
              <div class="row-actions">
                <p-button
                  icon="pi pi-pencil"
                  [text]="true"
                  severity="secondary"
                  [ariaLabel]="'common.edit' | transloco"
                  (onClick)="edit(p)"
                />
                @if (canUpdate()) {
                  <p-button
                    [icon]="p.status === 'ACTIVE' ? 'pi pi-inbox' : 'pi pi-replay'"
                    [text]="true"
                    severity="secondary"
                    [ariaLabel]="
                      (p.status === 'ACTIVE'
                        ? 'catalog.products.archive'
                        : 'catalog.products.restore'
                      ) | transloco
                    "
                    (onClick)="toggleArchive(p)"
                  />
                  <p-button
                    icon="pi pi-trash"
                    [text]="true"
                    severity="danger"
                    [ariaLabel]="'common.delete' | transloco"
                    (onClick)="remove(p)"
                  />
                }
              </div>
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (list.empty()) {
                <app-empty-state
                  icon="pi-tags"
                  [title]="'catalog.products.empty' | transloco"
                  [description]="'catalog.products.emptyHint' | transloco"
                />
              }
            </td></tr
        ></ng-template>
      </p-table>
      @if (list.hasMore()) {
        <div class="more">
          <p-button
            severity="secondary"
            [outlined]="true"
            [label]="'common.loadMore' | transloco"
            [loading]="list.loading()"
            (onClick)="list.loadMore()"
          />
        </div>
      }
    </div>
  `,
  styles: `
    .filters {
      align-items: center;
      margin-bottom: 1rem;
    }
    .filters__search {
      flex: 1 1 14rem;
    }
    .filters__category {
      flex: 1 1 14rem;
      max-width: 22rem;
    }
    .num {
      text-align: right;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 1rem;
    }
  `,
})
export class ProductsPage implements OnInit {
  private readonly api = inject(ProductsApi);
  private readonly categoriesApi = inject(CategoriesApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(MessageService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly q = signal('');
  protected readonly status = signal<StatusFilter>('');
  protected readonly category = signal<string | null>(null);
  protected readonly categories = signal<Category[]>([]);
  protected readonly exporting = signal(false);

  protected readonly canCreate = computed(() => this.auth.hasPermission('catalog.products.create'));
  protected readonly canUpdate = computed(() => this.auth.hasPermission('catalog.products.update'));
  protected readonly canExport = computed(() => this.auth.hasPermission('catalog.export'));

  protected readonly statusOptions = computed(() =>
    (['', 'active', 'archived'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`catalog.products.statusFilter.${value || 'all'}`),
    })),
  );

  protected readonly list = new CursorList<Product>((cursor) =>
    this.api.list({
      q: this.q(),
      status: this.status(),
      category: this.category(),
      cursor,
      sort: this.sort.param(),
    }),
  );
  protected readonly sort = new ListSort(['name', 'sku', 'price'], () => this.list.reset());

  private readonly paths = computed(() => {
    const map = new Map<string, string>();
    for (const n of flattenCategoryTree(buildCategoryTree(this.categories())))
      map.set(n.data.id, n.path);
    return map;
  });

  private debounce: ReturnType<typeof setTimeout> | undefined;

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => clearTimeout(this.debounce));
    this.list.reset();
    firstValueFrom(this.categoriesApi.list())
      .then((c) => this.categories.set(c))
      .catch(() => undefined);
  }

  protected categoryPath(id: string | null): string {
    return id ? (this.paths().get(id) ?? '') : '';
  }

  protected onSearch(value: string): void {
    this.q.set(value);
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.list.reset(), 300);
  }
  protected onStatus(value: StatusFilter): void {
    this.status.set(value);
    this.list.reset();
  }
  protected onCategory(value: string | null): void {
    this.category.set(value);
    this.list.reset();
  }

  protected edit(p: Product): void {
    void this.router.navigate(['/catalog/products', p.id]);
  }

  protected async toggleArchive(p: Product): Promise<void> {
    const archive = p.status === 'ACTIVE';
    try {
      const updated = await firstValueFrom(
        archive ? this.api.archive(p.id) : this.api.restore(p.id),
      );
      // The status filter may now exclude it; keep the list consistent.
      if (this.status()) this.list.remove((x) => x.id === p.id);
      else this.list.replace((x) => x.id === p.id, updated);
    } catch (e) {
      this.fail(e);
    }
  }

  protected async remove(p: Product): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('catalog.products.deleteConfirm', { name: p.name }),
      danger: true,
    });
    if (!ok) return;
    try {
      await firstValueFrom(this.api.delete(p.id));
      this.list.remove((x) => x.id === p.id);
    } catch (e) {
      this.fail(e);
    }
  }

  protected async exportCsv(): Promise<void> {
    this.exporting.set(true);
    try {
      const resp = await firstValueFrom(
        this.api.exportCsv({ status: this.status(), category: this.category() }),
      );
      saveResponse(resp, 'products.csv');
    } catch (e) {
      this.fail(e);
    } finally {
      this.exporting.set(false);
    }
  }

  private fail(e: unknown): void {
    this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
  }
}
