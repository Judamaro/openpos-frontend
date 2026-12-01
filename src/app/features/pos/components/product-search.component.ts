// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputTextModule } from 'primeng/inputtext';
import { TagModule } from 'primeng/tag';
import {
  EMPTY,
  catchError,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  of,
  switchMap,
  tap,
} from 'rxjs';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { CategoryTreeSelectComponent } from '@shared/ui/category-tree-select/category-tree-select.component';
import { PosCategory, PosVariant } from '../data/models';
import { PosApi } from '../data/pos.api';

/** POS-01 search: text + category filter over `GET /pos/search`; a grid of products with price and available stock. */
@Component({
  selector: 'app-product-search',
  imports: [
    FormsModule,
    TranslocoPipe,
    IconFieldModule,
    InputIconModule,
    InputTextModule,
    TagModule,
    MoneyPipe,
    QtyPipe,
    CategoryTreeSelectComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <p-iconfield class="bar__search">
        <p-inputicon class="pi pi-search" />
        <input
          #box
          pInputText
          type="search"
          autocomplete="off"
          class="w-full"
          [placeholder]="'pos.search.placeholder' | transloco"
          [attr.aria-label]="'pos.search.placeholder' | transloco"
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
          data-testid="pos-search"
        />
      </p-iconfield>
      @if (categories().length > 0) {
        <app-category-tree-select
          class="bar__cat"
          [categories]="categories()"
          [placeholder]="'pos.search.category' | transloco"
          [ngModel]="categoryId()"
          (ngModelChange)="categoryId.set($event)"
        />
      }
    </div>

    @if (loading()) {
      <p class="hint">{{ 'common.loading' | transloco }}</p>
    } @else if (results().length === 0) {
      <p class="hint" data-testid="pos-search-empty">
        {{ (searched() ? 'pos.search.none' : 'pos.search.hint') | transloco }}
      </p>
    } @else {
      <ul class="grid" data-testid="pos-results">
        @for (v of results(); track v.id) {
          <li>
            <button
              type="button"
              class="card"
              [attr.data-testid]="'pos-product-' + v.sku"
              (click)="pick.emit(v)"
            >
              <span class="card__name">{{ v.display_name }}</span>
              <span class="card__sku">{{ v.sku }}</span>
              <span class="card__row">
                <strong class="card__price">{{ v.price | money }}</strong>
                @if (v.track_stock && v.stock_available !== null) {
                  <p-tag
                    [severity]="lowStock(v) ? 'danger' : 'secondary'"
                    [value]="(v.stock_available | qty) + ' ' + v.uom"
                  />
                }
              </span>
            </button>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      min-height: 0;
    }
    .bar {
      display: flex;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .bar__search {
      flex: 1 1 14rem;
    }
    .bar__cat {
      flex: 1 1 12rem;
      max-width: 18rem;
    }
    .hint {
      color: var(--p-text-muted-color);
      text-align: center;
      padding: 2rem 1rem;
    }
    .grid {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(10.5rem, 1fr));
      gap: 0.5rem;
      overflow-y: auto;
    }
    .card {
      width: 100%;
      height: 100%;
      min-height: 5.5rem;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      text-align: left;
      padding: 0.6rem 0.7rem;
      cursor: pointer;
      border-radius: var(--p-border-radius-md, 8px);
      border: 1px solid var(--p-content-border-color);
      background: var(--p-content-background);
      color: var(--p-text-color);
    }
    .card:hover,
    .card:focus-visible {
      border-color: var(--p-primary-color);
    }
    .card:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: 2px;
    }
    .card__name {
      font-weight: 600;
      line-height: 1.2;
    }
    .card__sku {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .card__row {
      margin-top: auto;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.25rem;
    }
    .card__price {
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class ProductSearchComponent implements OnInit {
  private readonly api = inject(PosApi);
  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');

  /** Initial query (a CODE_AMBIGUOUS scan searches by that code). */
  readonly initialQuery = input('');
  readonly pick = output<PosVariant>();

  protected readonly query = signal('');
  protected readonly categoryId = signal<string | null>(null);
  protected readonly categories = signal<PosCategory[]>([]);
  protected readonly results = signal<PosVariant[]>([]);
  protected readonly loading = signal(false);
  protected readonly searched = computed(() => this.query().trim().length > 0);

  constructor() {
    combineLatest([toObservable(this.query), toObservable(this.categoryId)])
      .pipe(
        debounceTime(250),
        distinctUntilChanged(([q1, c1], [q2, c2]) => q1.trim() === q2.trim() && c1 === c2),
        switchMap(([q, c]) => {
          const term = q.trim();
          if (!term) {
            this.results.set([]);
            return EMPTY;
          }
          this.loading.set(true);
          return this.api.search(term, c).pipe(
            catchError(() => of([] as PosVariant[])),
            tap(() => this.loading.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((list) => this.results.set(list));
  }

  ngOnInit(): void {
    if (this.initialQuery()) this.query.set(this.initialQuery());
    // The category filter needs `catalog.read`; without it the POS simply has no filter.
    this.api
      .categories()
      .pipe(catchError(() => of([] as PosCategory[])))
      .subscribe((c) => this.categories.set(c.filter((x) => x.status === 'ACTIVE')));
  }

  focus(): void {
    const el = this.box().nativeElement;
    el.focus();
    el.select();
  }

  protected lowStock(v: PosVariant): boolean {
    return Number(v.stock_available ?? 1) <= 0 && !v.allow_negative_stock;
  }
}
