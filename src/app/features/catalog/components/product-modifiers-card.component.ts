// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { firstValueFrom } from 'rxjs';
import { MODIFIER_LIMITS, ModifierGroup, activeOptions, ruleKey } from '@shared/catalog/modifiers';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { isZero } from '@shared/util/decimal';
import { Product } from '../data/models';
import { ModifiersApi } from '../data/modifiers.api';

/**
 * CAT-05 "Modificadores" card of the product detail: the groups the cashier is asked for when selling the product,
 * in order. Every change is saved at once (`PUT /products/{id}/modifier-groups`) and returns the product.
 */
@Component({
  selector: 'app-product-modifiers-card',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    SelectModule,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" data-testid="modifiers-card">
      <div class="head">
        <h2>{{ 'catalog.modifiers.cardTitle' | transloco }}</h2>
        <a routerLink="/catalog/modifiers" class="manage">{{
          'catalog.modifiers.manage' | transloco
        }}</a>
      </div>
      <p class="field-hint">{{ 'catalog.modifiers.cardHint' | transloco }}</p>
      @if (error()) {
        <p-message severity="error" data-testid="modifiers-card-error">{{ error() }}</p-message>
      }
      @if (loadError(); as le) {
        <p-message severity="warn" data-testid="modifiers-load-error">
          <span>{{ le }}</span>
          <p-button
            [label]="'catalog.variants.retry' | transloco"
            [text]="true"
            size="small"
            [disabled]="loading()"
            data-testid="modifiers-load-retry"
            (onClick)="loadGroups()"
          />
        </p-message>
      }
      @if (assigned().length) {
        <ol class="groups" data-testid="modifiers-assigned">
          @for (g of assigned(); track g.id; let i = $index; let last = $last) {
            <li class="group" [attr.data-testid]="'modifiers-assigned-' + g.name">
              <div class="group__text">
                <strong>{{ g.name }}</strong>
                <small class="muted">{{ rule(g) }}</small>
                <small class="muted opts">
                  @for (o of options(g); track o.id; let lastOpt = $last) {
                    {{ o.name }}
                    @if (!zero(o.price_delta)) {
                      (+{{ o.price_delta | money }})
                    }
                    @if (!lastOpt) {
                      ·
                    }
                  }
                </small>
              </div>
              @if (canUpdate()) {
                <span class="group__tools">
                  <p-button
                    icon="pi pi-arrow-up"
                    [text]="true"
                    severity="secondary"
                    size="small"
                    [disabled]="busy() || locked() || i === 0"
                    [ariaLabel]="'catalog.modifiers.moveUp' | transloco"
                    (onClick)="move(i, -1)"
                  />
                  <p-button
                    icon="pi pi-arrow-down"
                    [text]="true"
                    severity="secondary"
                    size="small"
                    [disabled]="busy() || locked() || last"
                    [ariaLabel]="'catalog.modifiers.moveDown' | transloco"
                    (onClick)="move(i, 1)"
                  />
                  <p-button
                    icon="pi pi-times"
                    [text]="true"
                    severity="danger"
                    size="small"
                    [disabled]="busy() || locked()"
                    [ariaLabel]="'catalog.modifiers.unassign' | transloco"
                    data-testid="modifiers-unassign"
                    (onClick)="remove(g.id)"
                  />
                </span>
              }
            </li>
          }
        </ol>
      } @else {
        <p class="muted" data-testid="modifiers-none">{{ 'catalog.modifiers.none' | transloco }}</p>
      }
      @if (canUpdate()) {
        @if (assigned().length < limit) {
          <div class="add">
            <p-select
              [options]="available()"
              optionLabel="name"
              optionValue="id"
              [filter]="available().length > 8"
              filterBy="name"
              [ngModel]="selection()"
              (ngModelChange)="add($event)"
              [placeholder]="'catalog.modifiers.assign' | transloco"
              [ariaLabel]="'catalog.modifiers.assign' | transloco"
              [disabled]="busy() || locked() || !available().length"
              [loading]="loading()"
              [emptyMessage]="'catalog.modifiers.noneAvailable' | transloco"
              appendTo="body"
              data-testid="modifiers-assign"
            />
          </div>
        } @else {
          <small class="field-hint">{{
            'catalog.modifiers.limit' | transloco: { n: limit }
          }}</small>
        }
      }
    </section>
  `,
  styles: `
    .head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
    }
    h2 {
      margin: 0;
      font-size: 1.1rem;
    }
    .manage {
      font-size: 0.9rem;
    }
    .groups {
      list-style: none;
      margin: 0.5rem 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .group {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.4rem 0;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .group__text {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }
    .group__tools {
      display: inline-flex;
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    .add {
      margin-top: 0.5rem;
    }
  `,
})
export class ProductModifiersCardComponent implements OnInit {
  private readonly api = inject(ModifiersApi);
  private readonly i18n = inject(TranslocoService);

  readonly product = input.required<Product>();
  readonly canUpdate = input(false);
  /** The product form is saving: assignments wait, so its answer and theirs cannot overwrite each other. */
  readonly locked = input(false);
  readonly productChanged = output<Product>();
  /** Whether an assignment is in flight (the product form does not save meanwhile). */
  readonly busyChange = output<boolean>();

  protected readonly limit = MODIFIER_LIMITS.groupsPerProduct;
  protected readonly busy = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Why the assignable groups could not be read (offered with a retry). */
  protected readonly loadError = signal<string | null>(null);
  /** The group just picked in the select; cleared once its assignment settles, so it can be picked again. */
  protected readonly selection = signal<string | null>(null);
  /** Active groups that can be assigned; loaded the first time the card can edit. */
  private readonly all = signal<ModifierGroup[] | null>(null);

  protected readonly assigned = computed(() => this.product().modifier_groups ?? []);
  protected readonly available = computed(() => {
    const taken = new Set(this.assigned().map((g) => g.id));
    return (this.all() ?? []).filter((g) => !taken.has(g.id) && activeOptions(g).length > 0);
  });

  ngOnInit(): void {
    if (this.canUpdate()) void this.loadGroups();
  }

  protected async loadGroups(): Promise<void> {
    this.loading.set(true);
    try {
      this.all.set(await firstValueFrom(this.api.list('active')));
      this.loadError.set(null);
    } catch (e) {
      this.loadError.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.loading.set(false);
    }
  }

  protected options(g: ModifierGroup) {
    return activeOptions(g);
  }

  protected zero(v: string): boolean {
    return isZero(v);
  }

  protected rule(g: ModifierGroup): string {
    return this.i18n.translate(`catalog.modifiers.rules.${ruleKey(g)}`, {
      min: g.min_select,
      max: g.max_select,
    });
  }

  protected async add(id: string | null): Promise<void> {
    this.selection.set(id);
    if (!id) return;
    try {
      await this.save([...this.ids(), id]);
    } finally {
      this.selection.set(null);
    }
  }

  protected remove(id: string): void {
    void this.save(this.ids().filter((x) => x !== id));
  }

  protected move(i: number, dir: -1 | 1): void {
    const ids = this.ids();
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    void this.save(ids);
  }

  private ids(): string[] {
    return this.assigned().map((g) => g.id);
  }

  private async save(ids: string[]): Promise<void> {
    if (this.busy() || this.locked()) return;
    this.busy.set(true);
    this.busyChange.emit(true);
    this.error.set(null);
    try {
      this.productChanged.emit(
        await firstValueFrom(this.api.setProductGroups(this.product().id, ids)),
      );
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
      // An archived group or a stale list: read the groups again so the choice reflects the server.
      void this.loadGroups();
    } finally {
      this.busy.set(false);
      this.busyChange.emit(false);
    }
  }
}
