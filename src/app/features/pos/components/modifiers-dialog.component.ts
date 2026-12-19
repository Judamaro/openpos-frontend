// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import {
  ModifierGroup,
  activeOptions,
  groupProblem,
  ruleKey,
  selectedIds,
  selectionDelta,
  toggleOption,
} from '@shared/catalog/modifiers';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { addDecimals, isZero } from '@shared/util/decimal';
import { PosVariant } from '../data/models';

/** What the cashier confirmed: the product and the ids of the options picked, in presentation order. */
export interface ModifierChoice {
  variant: PosVariant;
  modifiers: string[];
}

/** Asks for the modifiers of a product (CAT-05) before adding it: one block per group, with its min / max rule. */
@Component({
  selector: 'app-modifiers-dialog',
  imports: [TranslocoPipe, ButtonModule, DialogModule, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [(visible)]="visible"
      [modal]="true"
      [header]="variant()?.display_name ?? ''"
      [style]="{ width: '34rem' }"
      [breakpoints]="breakpoints"
      data-testid="modifiers-dialog"
    >
      <form class="form-stack" (submit)="$event.preventDefault(); confirm()" novalidate>
        @for (g of groups(); track g.id) {
          <fieldset class="group" [attr.data-testid]="'modifier-group-' + g.name">
            <legend>
              <span class="group__name">{{ g.name }}</span>
              <small class="group__rule" [class.group__rule--bad]="touched() && problem(g)">
                {{ rule(g) }}
              </small>
            </legend>
            <div class="opts" role="group" [attr.aria-label]="g.name">
              @for (o of options(g); track o.id) {
                <button
                  type="button"
                  class="opt"
                  [class.opt--on]="picked().has(o.id)"
                  [attr.aria-pressed]="picked().has(o.id)"
                  [attr.data-testid]="'modifier-opt-' + o.name"
                  (click)="toggle(g, o.id)"
                >
                  <i
                    class="pi"
                    [class.pi-check-circle]="picked().has(o.id)"
                    [class.pi-circle]="!picked().has(o.id)"
                    aria-hidden="true"
                  ></i>
                  <span class="opt__name">{{ o.name }}</span>
                  @if (!zero(o.price_delta)) {
                    <span class="opt__price">+{{ o.price_delta | money }}</span>
                  }
                </button>
              }
            </div>
            @if (touched() && problem(g); as p) {
              <small class="field-error" role="alert">{{
                'pos.modifiers.' + p.kind | transloco: { n: p.n, name: g.name }
              }}</small>
            }
          </fieldset>
        }
        <div class="summary">
          @if (extrasOnly()) {
            <span>{{ 'pos.modifiers.extrasPrice' | transloco }}</span>
            <strong data-testid="modifiers-unit-price">+{{ extras() | money }}</strong>
          } @else {
            <span>{{ 'pos.modifiers.unitPrice' | transloco }}</span>
            <strong data-testid="modifiers-unit-price">{{ unitPrice() | money }}</strong>
          }
        </div>
        <div class="actions">
          <p-button
            type="button"
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            (onClick)="visible.set(false)"
          />
          <p-button
            type="submit"
            [label]="'pos.modifiers.add' | transloco"
            data-testid="modifiers-submit"
          />
        </div>
      </form>
    </p-dialog>
  `,
  styles: `
    .group {
      border: 0;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    legend {
      display: flex;
      align-items: baseline;
      gap: 0.5rem;
      padding: 0;
      margin-bottom: 0.25rem;
    }
    .group__name {
      font-weight: 600;
    }
    .group__rule {
      color: var(--p-text-muted-color);
    }
    .group__rule--bad {
      color: var(--app-danger-text);
    }
    .opts {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
      gap: 0.4rem;
    }
    .opt {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      min-height: 2.75rem;
      padding: 0.4rem 0.6rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md, 8px);
      background: var(--p-content-background);
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .opt--on {
      border-color: var(--p-primary-color);
      background: color-mix(in srgb, var(--p-primary-color) 12%, transparent);
    }
    .opt__name {
      flex: 1;
    }
    .opt__price {
      font-variant-numeric: tabular-nums;
      color: var(--p-text-muted-color);
    }
    .field-error {
      color: var(--app-danger-text);
    }
    .summary {
      display: flex;
      justify-content: space-between;
      border-top: 1px solid var(--p-content-border-color);
      padding-top: 0.5rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class ModifiersDialogComponent {
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly variant = input<PosVariant | null>(null);
  /** The price comes from the scanned label (price or weight embedded): only the extras per unit are shown. */
  readonly extrasOnly = input(false);
  readonly confirmed = output<ModifierChoice>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  /** Problems show once the cashier tried to add. */
  protected readonly touched = signal(false);

  protected readonly groups = computed(() =>
    (this.variant()?.modifier_groups ?? []).filter((g) => activeOptions(g).length > 0),
  );
  protected readonly extras = computed(() => selectionDelta(this.groups(), this.picked()));
  protected readonly unitPrice = computed(() =>
    addDecimals(this.variant()?.price ?? '0', this.extras()),
  );

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      this.variant();
      untracked(() => {
        this.picked.set(new Set());
        this.touched.set(false);
      });
    });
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

  protected problem(g: ModifierGroup) {
    return groupProblem(g, this.picked());
  }

  protected toggle(g: ModifierGroup, optionId: string): void {
    this.picked.set(toggleOption(g, this.picked(), optionId));
  }

  protected confirm(): void {
    const v = this.variant();
    if (!v) return;
    this.touched.set(true);
    if (this.groups().some((g) => groupProblem(g, this.picked()))) return;
    this.confirmed.emit({ variant: v, modifiers: selectedIds(this.groups(), this.picked()) });
    this.visible.set(false);
  }
}
