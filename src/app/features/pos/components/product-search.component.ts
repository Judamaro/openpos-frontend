// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  linkedSignal,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputTextModule } from 'primeng/inputtext';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import {
  EMPTY,
  Subscription,
  catchError,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  of,
  switchMap,
  tap,
} from 'rxjs';
import { isApiError } from '@core/api/problem';
import { UomPipe } from '@shared/pipes/uom.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { CategoryTreeSelectComponent } from '@shared/ui/category-tree-select/category-tree-select.component';
import { browseCatalog } from '../data/catalog-browse';
import { arrowTarget, hasFinePointer } from './list-keys';
import { PosCategory, PosVariant } from '../data/models';
import { PosApi } from '../data/pos.api';

/** Cards rendered per step while browsing the catalog. */
const BROWSE_PAGE = 60;

/**
 * POS-01 search: text + category filter over `GET /pos/search`; a grid of products with price and available stock.
 * With an empty search box it lists the whole sellable catalog (`GET /pos/catalog-snapshot`), by name and in pages.
 */
@Component({
  selector: 'app-product-search',
  imports: [
    UomPipe,
    FormsModule,
    TranslocoPipe,
    IconFieldModule,
    InputIconModule,
    InputTextModule,
    ButtonModule,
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
          [placeholder]="('pos.search.placeholder' | transloco) + (keyboard ? ' (F2)' : '')"
          [attr.aria-label]="'pos.search.placeholder' | transloco"
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
          (keydown.enter)="onEnter($event)"
          (keydown.arrowdown)="$event.preventDefault(); focusCard(active())"
          data-testid="pos-search"
        />
      </p-iconfield>
      @if (categories().length > 0) {
        <app-category-tree-select
          class="bar__cat"
          [categories]="categories()"
          [placeholder]="'pos.search.category' | transloco"
          [ngModel]="categoryId()"
          (ngModelChange)="onCategory($event)"
        />
      }
    </div>

    @if (busy()) {
      <p class="hint">{{ 'common.loading' | transloco }}</p>
    } @else if (failed(); as key) {
      <div class="hint" role="alert" data-testid="pos-search-failed">
        <p>{{ key | transloco }}</p>
        <p-button
          type="button"
          icon="pi pi-refresh"
          severity="secondary"
          [outlined]="true"
          [label]="'pos.search.retry' | transloco"
          (onClick)="retry()"
          data-testid="pos-search-retry"
        />
      </div>
    } @else if (visible().length === 0) {
      <div class="hint" data-testid="pos-search-empty">
        <p>{{ emptyKey() | transloco: { term: query().trim() } }}</p>
        @if (searched() && isCode()) {
          <p-button
            type="button"
            icon="pi pi-barcode"
            severity="secondary"
            [outlined]="true"
            [label]="'pos.search.asCode' | transloco"
            (onClick)="code.emit(query().trim())"
            data-testid="pos-search-as-code"
          />
        }
      </div>
    } @else {
      <ul class="grid" data-testid="pos-results">
        @for (v of visible(); track v.id; let i = $index) {
          <li>
            <button
              #card
              (keydown)="onGridKey($event)"
              type="button"
              class="card"
              [tabindex]="i === active() ? 0 : -1"
              (focus)="active.set(i)"
              [attr.data-testid]="'pos-product-' + v.sku"
              (click)="choose(v)"
            >
              <span class="card__name" [title]="v.display_name">{{ v.display_name }}</span>
              <span class="card__sku">{{ v.sku }}</span>
              <span class="card__row">
                <span>
                  <strong class="card__price">{{ v.price | money }}</strong>
                  @if (v.sell_by === 'WEIGHT') {
                    <span class="card__unit">/ {{ v.uom }}</span>
                  }
                </span>
                @if (v.track_stock && v.stock_available !== null) {
                  <p-tag
                    [severity]="lowStock(v) ? 'danger' : 'secondary'"
                    [value]="(v.stock_available | qty) + ' ' + (v.uom | uom)"
                  />
                } @else if (v.track_stock && !v.allow_negative_stock) {
                  <p-tag severity="danger" [value]="'pos.stock.none' | transloco" />
                }
              </span>
            </button>
          </li>
        }
        @if (remaining() > 0) {
          <li class="more">
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'pos.search.showMore' | transloco: { count: remaining() }"
              (onClick)="showMore()"
              data-testid="pos-show-more"
            />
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
      flex: 3 1 18rem;
    }
    .bar__search input {
      width: 100%;
    }
    .bar__cat {
      flex: 1 1 10rem;
      max-width: 18rem;
    }
    @media (max-width: 479px) {
      .bar__cat {
        max-width: none;
      }
    }
    .hint {
      color: var(--p-text-color);
      text-align: center;
      padding: 2rem 1rem;
    }
    /* In the middle of the panel: at its top the messages of the till would cover it. */
    .hint[role='alert'] {
      margin-block: auto;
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
    /* Phones: two columns, twice the products in sight. */
    @media (max-width: 479px) {
      .grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    .card {
      font: inherit;
      width: 100%;
      height: 100%;
      min-height: 5.5rem;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      text-align: left;
      padding: 0.6rem 0.7rem 0;
      overflow: hidden;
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
      outline-offset: -2px; /* inside: the list clips what goes past its edges */
    }
    .card__name {
      font-size: 0.95rem;
      font-weight: 500;
      line-height: 1.35; /* less would cut the descenders of the last line */
      /* One long name would stretch its whole row. */
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      overflow: hidden;
      overflow-wrap: anywhere;
    }
    .card__sku {
      padding-bottom: 0.25rem;
      font-size: 0.85rem;
      color: var(--p-text-muted-color);
    }
    /* The price label of a shelf. */
    .card__row {
      margin: auto -0.7rem 0;
      padding: 0.2rem 0.7rem;
      background: var(--pos-label);
      color: var(--pos-label-text);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 0.25rem;
    }
    .more {
      grid-column: 1 / -1;
      display: flex;
      justify-content: center;
      padding: 0.5rem 0;
    }
    .card__unit {
      margin-left: 0.25rem;
    }
    /* The ring alone would melt into the label. */
    .card:focus-visible .card__row {
      background: var(--pos-till-action);
      color: var(--pos-till);
    }
    .card__price {
      font-size: 1.4rem;
      line-height: 1.3;
      letter-spacing: -0.01em;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class ProductSearchComponent implements OnInit {
  private readonly api = inject(PosApi);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly cards = viewChildren<ElementRef<HTMLButtonElement>>('card');
  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');

  readonly pick = output<PosVariant>();
  /** A code typed by hand (a label the scanner cannot read): names and SKUs do not have it, its barcode may. */
  readonly code = output<string>();

  protected readonly keyboard = hasFinePointer();
  protected readonly query = signal('');
  protected readonly categoryId = signal<string | null>(null);
  protected readonly categories = signal<PosCategory[]>([]);
  protected readonly results = signal<PosVariant[]>([]);
  protected readonly loading = signal(false);
  private readonly searchFailed = signal(false);
  /** The catalog could not be loaded for now (offline, server error), as opposed to not being available at all. */
  private readonly catalogFailed = signal(false);
  private readonly attempt = signal(0);
  /** What the results on screen were searched with. */
  private searchedFor = '';
  /** Enter was pressed before the results of this text arrived. */
  private enterFor: string | null = null;
  protected readonly searched = computed(() => this.query().trim().length > 0);
  /** Whole sellable catalog for browsing; null until loaded or when it cannot be loaded. */
  private readonly catalog = signal<PosVariant[] | null>(null);
  private readonly catalogLoading = signal(false);
  private catalogLoad: Subscription | null = null;
  private readonly shown = signal(BROWSE_PAGE);
  private readonly browse = computed(() =>
    browseCatalog(this.catalog() ?? [], this.categoryId(), this.categories()),
  );
  protected readonly visible = computed(() =>
    this.searched() ? this.results() : this.browse().slice(0, this.shown()),
  );
  /** The one card in the tab order: the arrow keys move through the rest. Back to the first with every new list. */
  protected readonly active = linkedSignal({ source: this.visible, computation: () => 0 });
  protected readonly remaining = computed(() =>
    this.searched() ? 0 : Math.max(0, this.browse().length - this.shown()),
  );
  protected readonly busy = computed(() =>
    this.searched() ? this.loading() : this.catalogLoading() && this.catalog() === null,
  );
  /** What could not be loaded: never shown as "no results", the product may well exist. */
  protected readonly failed = computed(() =>
    this.searched()
      ? this.searchFailed() && 'pos.search.failed'
      : this.catalogFailed() && 'pos.search.catalogFailed',
  );
  protected readonly isCode = computed(() => looksLikeCode(this.query().trim()));
  protected readonly emptyKey = computed(() =>
    this.searched()
      ? 'pos.search.none'
      : this.catalog() === null
        ? 'pos.search.hint'
        : this.categoryId()
          ? 'pos.search.emptyCategory'
          : 'pos.search.emptyCatalog',
  );

  constructor() {
    combineLatest([
      toObservable(this.query),
      toObservable(this.categoryId),
      toObservable(this.attempt),
    ])
      .pipe(
        debounceTime(250),
        distinctUntilChanged(
          ([q1, c1, n1], [q2, c2, n2]) => q1.trim() === q2.trim() && c1 === c2 && n1 === n2,
        ),
        switchMap(([q, c]) => {
          const term = q.trim();
          this.searchFailed.set(false);
          if (!term) {
            this.searchedFor = '';
            this.results.set([]);
            return EMPTY;
          }
          this.loading.set(true);
          return this.api.search(term, c).pipe(
            catchError(() => {
              this.searchFailed.set(true);
              return of([] as PosVariant[]);
            }),
            tap(() => {
              this.loading.set(false);
              this.searchedFor = term;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((list) => {
        this.results.set(list);
        const wanted = this.enterFor !== null && this.enterFor === this.query().trim();
        this.enterFor = null;
        if (wanted) this.pickFound();
      });
  }

  ngOnInit(): void {
    this.refresh();
    // The category filter needs `catalog.read`; without it the POS simply has no filter.
    this.api
      .categories()
      .pipe(catchError(() => of([] as PosCategory[])))
      .subscribe((c) => this.categories.set(c.filter((x) => x.status === 'ACTIVE')));
  }

  /**
   * Reloads the browsable catalog (after a sale, so the stock shown is current). Keeps the old list meanwhile.
   * Only the latest load counts: a new one cancels the previous, so a slow older answer cannot bring back stale
   * stock or end the loading state of the newer one.
   */
  refresh(): void {
    this.catalogLoad?.unsubscribe();
    this.catalogLoading.set(true);
    this.catalogFailed.set(false);
    this.catalogLoad = this.api
      .catalog()
      .pipe(
        // Without it (older backend, no permission) the POS falls back to search only; any other failure is told and
        // can be retried. A failed reload also drops the list loaded before, instead of showing stock that can no
        // longer be checked.
        catchError((e: unknown) => {
          this.catalogFailed.set(!(isApiError(e) && (e.status === 403 || e.status === 404)));
          return of(null);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((list) => {
        this.catalog.set(list);
        this.catalogLoading.set(false);
      });
  }

  protected onCategory(id: string | null): void {
    this.categoryId.set(id);
    this.shown.set(BROWSE_PAGE);
  }

  protected showMore(): void {
    this.shown.update((n) => n + BROWSE_PAGE);
  }

  /** Looks for `text` as if it had been typed (a scanned code that matches several products). */
  searchFor(text: string): void {
    this.categoryId.set(null);
    this.query.set(text);
  }

  /** Enter adds what was typed, once its results are in: nobody has to wait for them nor reach for the mouse. */
  protected onEnter(e: Event): void {
    e.preventDefault();
    const term = this.query().trim();
    if (!term) return;
    if (!this.loading() && this.searchedFor === term) this.pickFound();
    else this.enterFor = term;
  }

  /** The exact SKU or the only result is added; with several, the first one gets the focus to choose with the arrows. */
  private pickFound(): void {
    const list = this.results();
    const term = this.query().trim().toLowerCase();
    const found =
      list.find((v) => v.sku.toLowerCase() === term) ?? (list.length === 1 ? list[0] : null);
    if (found) {
      this.choose(found); // a second Enter does not add it again
    } else if (list.length) {
      afterNextRender(() => this.focusCard(0), { injector: this.injector });
    } else if (!this.searchFailed() && this.isCode()) {
      this.code.emit(this.query().trim());
    }
  }

  /** Hands over a product; what was typed to find it is done with, whether it was chosen with Enter or a click. */
  protected choose(v: PosVariant): void {
    this.clear();
    this.pick.emit(v);
  }

  clear(): void {
    this.query.set('');
  }

  protected focusCard(i: number): void {
    this.cards()[i]?.nativeElement.focus();
  }

  protected onGridKey(e: KeyboardEvent): void {
    const cards = this.cards().map((c) => c.nativeElement);
    const to = arrowTarget(cards, cards.indexOf(e.target as HTMLButtonElement), e.key);
    if (to === null) return;
    e.preventDefault();
    if (to < 0) this.focus();
    else this.focusCard(to);
  }

  focused(): boolean {
    const el = this.box().nativeElement;
    return el.ownerDocument.activeElement === el;
  }

  /** The search box has the focus with nothing to keep: empty, or all selected so that typing replaces it. */
  idle(): boolean {
    const el = this.box().nativeElement;
    return (
      el.ownerDocument.activeElement === el &&
      el.selectionStart === 0 &&
      el.selectionEnd === el.value.length
    );
  }

  protected retry(): void {
    if (this.searched()) this.attempt.update((n) => n + 1);
    else this.refresh();
  }

  /** What is in the box: a quantity, when `*` follows it. */
  typed(): string {
    return this.query().trim();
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

/** One word with digits, long enough to be a barcode: `7702001000015`, not `leche` nor `12`. */
export function looksLikeCode(text: string): boolean {
  return /^(?=.*\d)[\w.-]{4,}$/.test(text);
}
