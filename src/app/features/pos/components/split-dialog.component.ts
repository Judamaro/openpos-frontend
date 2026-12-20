// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  model,
  signal,
  untracked,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { isApiError } from '@core/api/problem';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { SaleLine } from '@shared/sales/sale.models';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { fromBig, parseDecimal } from '@shared/util/decimal';
import {
  SPLIT_PARTS,
  SplitGrid,
  equalSplit,
  lineWithExtras,
  splitIssues,
  splitTotals,
  splittableLines,
  toSplitRequest,
} from '../data/split-math';
import { PosStore } from '../state/pos.store';

/**
 * POS-05: divides the bill on screen into 2 to 10 parts. Each line's quantity is assigned to the parts (evenly by
 * default); every quantity must be assigned exactly. The backend prorates the discounts and returns one draft per part,
 * which the POS then charges one after the other.
 */
@Component({
  selector: 'app-split-dialog',
  imports: [TranslocoPipe, ButtonModule, DialogModule, MessageModule, MoneyPipe, QtyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [(visible)]="visible"
      [modal]="true"
      [header]="'pos.split.title' | transloco"
      [style]="{ width: '52rem', maxWidth: '100vw' }"
      [breakpoints]="breakpoints"
      [closable]="!saving()"
      [closeOnEscape]="!saving()"
      data-testid="split-dialog"
    >
      <div class="form-stack">
        <div class="toolbar">
          <span>{{ 'pos.split.parts' | transloco }}</span>
          <p-button
            icon="pi pi-minus"
            size="small"
            severity="secondary"
            [ariaLabel]="'pos.split.fewer' | transloco"
            [disabled]="parts() <= min || saving()"
            data-testid="split-fewer"
            (onClick)="setParts(parts() - 1)"
          />
          <strong data-testid="split-count">{{ parts() }}</strong>
          <p-button
            icon="pi pi-plus"
            size="small"
            severity="secondary"
            [ariaLabel]="'pos.split.more' | transloco"
            [disabled]="parts() >= max || saving()"
            data-testid="split-more"
            (onClick)="setParts(parts() + 1)"
          />
          <span class="spacer"></span>
          <p-button
            icon="pi pi-equals"
            size="small"
            [text]="true"
            [label]="'pos.split.even' | transloco"
            [disabled]="saving()"
            data-testid="split-even"
            (onClick)="even()"
          />
        </div>

        @if (error(); as e) {
          <p-message severity="error" data-testid="split-error">{{ e }}</p-message>
        }

        <div class="scroll">
          <table class="grid">
            <thead>
              <tr>
                <th scope="col">{{ 'pos.split.line' | transloco }}</th>
                @for (p of partIndexes(); track p) {
                  <th scope="col" class="num">
                    {{ 'pos.split.part' | transloco: { n: p + 1 } }}
                  </th>
                }
              </tr>
            </thead>
            <tbody>
              @for (l of lines(); track l.id) {
                <tr [class.bad]="badLines().has(l.id)" data-testid="split-line">
                  <th scope="row">
                    <span class="name">{{ l.name }}</span>
                    <span class="muted">
                      {{ l.quantity | qty }} · {{ totalOf(l) | money }}
                      @if (badLines().get(l.id); as assigned) {
                        · {{ 'pos.split.assigned' | transloco: { assigned: (assigned | qty) } }}
                      }
                    </span>
                  </th>
                  @for (p of partIndexes(); track p) {
                    <td class="num" [attr.data-label]="'pos.split.part' | transloco: { n: p + 1 }">
                      <input
                        class="qty"
                        inputmode="decimal"
                        [value]="grid()[p]?.[l.id] ?? ''"
                        [attr.aria-label]="
                          ('pos.split.part' | transloco: { n: p + 1 }) + ' · ' + l.name
                        "
                        [disabled]="saving()"
                        [attr.data-testid]="'split-qty-' + p"
                        (input)="setQty(p, l.id, $any($event.target).value)"
                      />
                    </td>
                  }
                </tr>
              }
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">
                  <span class="name">{{ 'pos.split.total' | transloco }}</span>
                </th>
                @for (t of totals(); track $index) {
                  <td
                    class="num"
                    [attr.data-label]="'pos.split.part' | transloco: { n: $index + 1 }"
                    [attr.data-testid]="'split-total-' + $index"
                  >
                    <strong>{{ approximate() ? '≈ ' : '' }}{{ t | money }}</strong>
                  </td>
                }
              </tr>
            </tfoot>
          </table>
        </div>

        @if (emptyParts().length) {
          <p class="error-text" data-testid="split-empty-parts">
            {{ 'pos.split.emptyParts' | transloco: { parts: emptyParts().join(', ') } }}
          </p>
        }
        @if (badLines().size) {
          <p class="error-text" data-testid="split-mismatch">
            {{ 'pos.split.mismatch' | transloco }}
          </p>
        }
        <p class="muted">{{ 'pos.split.hint' | transloco }}</p>

        <div class="actions">
          <p-button
            type="button"
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            [disabled]="saving()"
            (onClick)="visible.set(false)"
          />
          <p-button
            icon="pi pi-clone"
            [label]="'pos.split.submit' | transloco: { n: parts() }"
            [loading]="saving()"
            [disabled]="!valid() || saving()"
            data-testid="split-submit"
            (onClick)="submit()"
          />
        </div>
      </div>
    </p-dialog>
  `,
  styles: `
    .toolbar {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .toolbar strong {
      min-width: 1.5rem;
      text-align: center;
    }
    .spacer {
      flex: 1;
    }
    .scroll {
      overflow-x: auto;
      max-height: 50vh;
    }
    .grid {
      border-collapse: collapse;
      width: 100%;
    }
    .grid th,
    .grid td {
      padding: 0.35rem 0.4rem;
      border-bottom: 1px solid var(--p-content-border-color);
      text-align: left;
      vertical-align: middle;
    }
    .grid th[scope='row'] {
      font-weight: normal;
      min-width: 10rem;
    }
    .grid .name {
      display: block;
      font-weight: 600;
    }
    .grid tfoot td {
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .grid .num {
      text-align: right;
    }
    .grid tr.bad th[scope='row'] {
      background: color-mix(in srgb, var(--p-red-500) 12%, transparent);
    }
    .grid tr.bad .muted {
      color: var(--p-text-color);
    }
    .qty {
      width: 4.5rem;
      text-align: right;
      padding: 0.3rem 0.4rem;
      border: 1px solid var(--p-inputtext-border-color, var(--p-content-border-color));
      border-radius: var(--p-border-radius-sm, 6px);
      background: var(--p-inputtext-background, transparent);
      color: var(--p-text-color);
      font: inherit;
    }
    /* As the other fields. */
    .qty:focus {
      outline: none;
      border-color: var(--p-inputtext-focus-border-color);
    }
    .error-text {
      color: var(--app-danger-text);
      margin: 0;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
    /* On phones the buttons stay in sight while the rest scrolls. */
    @media (any-pointer: coarse) {
      .qty {
        min-height: 2.75rem;
      }
    }
    @media (max-width: 767px) {
      /* One block per product, with its bills below: nothing to scroll sideways. */
      .scroll {
        max-height: none;
      }
      .grid thead {
        display: none;
      }
      .grid,
      .grid tbody,
      .grid tfoot {
        display: block;
      }
      .grid tr {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
        border-bottom: 1px solid var(--p-content-border-color);
      }
      .grid th[scope='row'] {
        grid-column: 1 / -1;
      }
      .grid th,
      .grid td {
        border: 0;
      }
      .grid td {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
      }
      .grid td::before {
        content: attr(data-label);
      }
      .actions {
        --pad: var(--p-dialog-content-padding-bottom, var(--p-overlay-modal-padding));
        position: sticky;
        bottom: calc(-1 * var(--pad)); /* over the padding of the dialog, too */
        z-index: 1;
        margin-bottom: calc(-1 * var(--pad));
        padding-block: 0.75rem var(--pad);
        background: var(--p-dialog-background);
      }
    }
  `,
})
export class SplitDialogComponent {
  protected readonly store = inject(PosStore);
  private readonly settings = inject(BusinessSettingsStore);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly min = SPLIT_PARTS.min;
  protected readonly max = SPLIT_PARTS.max;
  protected readonly parts = signal<number>(SPLIT_PARTS.min);
  protected readonly grid = signal<SplitGrid>([]);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly lines = computed<SaleLine[]>(() => splittableLines(this.store.lines()));
  protected readonly partIndexes = computed(() =>
    Array.from({ length: this.parts() }, (_, i) => i),
  );
  private readonly issues = computed(() => splitIssues(this.store.lines(), this.grid()));
  /** Lines that do not add up, with what is assigned. */
  protected readonly badLines = computed(
    () =>
      new Map(
        this.issues().flatMap((i) => (i.kind === 'line' ? [[i.lineId, i.assigned] as const] : [])),
      ),
  );
  protected readonly emptyParts = computed(() =>
    this.issues().flatMap((i) => (i.kind === 'part' ? [i.part + 1] : [])),
  );
  /** What each bill comes to, as it is being divided. */
  protected readonly totals = computed(() =>
    splitTotals(this.store.lines(), this.grid(), this.settings.minorUnits()),
  );
  /** The server prorates discounts and recomputes added taxes: a bill may differ by the rounding. */
  protected readonly approximate = computed(() => {
    const s = this.store.sale();
    return !!s && (!s.prices_include_tax || !!parseDecimal(s.discount_total)?.gt(0));
  });
  protected readonly valid = computed(() => this.lines().length > 0 && this.issues().length === 0);

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      untracked(() => {
        this.parts.set(SPLIT_PARTS.min);
        this.error.set(null);
        this.even();
      });
    });
  }

  protected totalOf(l: SaleLine): string {
    return fromBig(lineWithExtras(this.store.lines(), l));
  }

  protected setParts(n: number): void {
    this.parts.set(Math.min(Math.max(n, SPLIT_PARTS.min), SPLIT_PARTS.max));
    this.even();
  }

  protected even(): void {
    this.grid.set(equalSplit(this.store.lines(), this.parts()));
  }

  protected setQty(part: number, lineId: string, value: string): void {
    this.grid.update((g) => g.map((p, i) => (i === part ? { ...p, [lineId]: value } : p)));
  }

  protected async submit(): Promise<void> {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.store.split(toSplitRequest(this.store.lines(), this.grid()));
      this.visible.set(false);
    } catch (e) {
      if (isVersionConflict(e)) {
        // The sale changed (reloaded by the store): start again from its current lines.
        this.even();
        this.error.set(this.i18n.translate('pos.split.changed'));
      } else if (isApiError(e) && e.code === 'SALE_NOT_EDITABLE') {
        this.store.notify(e); // drops the sale: it is no longer a draft
        this.visible.set(false);
      } else {
        this.error.set(apiErrorMessage(this.i18n, e));
      }
    } finally {
      this.saving.set(false);
    }
  }
}
