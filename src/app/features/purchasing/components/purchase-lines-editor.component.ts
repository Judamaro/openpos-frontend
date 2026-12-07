// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { VariantPickerComponent } from '@shared/ui/variant-picker/variant-picker.component';
import { VariantOption } from '@shared/ui/variant-picker/variant-search';
import {
  LineDraft,
  PURCHASE_LIMITS,
  estimateLines,
  lineIssues,
  tooManyLines,
} from '../data/purchase-lines';

/**
 * Editable lines of a purchase order or a goods receipt: quantity and unit cost per variant, an optional picker to
 * add variants (only ones that track stock, each once) and the estimated total. On a receipt against an order,
 * `pending` (by order line) shows what is still due and lines may receive zero (`allowZero`).
 */
@Component({
  selector: 'app-purchase-lines-editor',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    InputTextModule,
    MoneyPipe,
    QtyPipe,
    VariantPickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (canAdd() && !disabled()) {
      <div class="picker">
        <app-variant-picker
          inputId="purchase-add-variant"
          [catalog]="true"
          [placeholder]="'purchasing.lines.add' | transloco"
          (picked)="add($event)"
        />
      </div>
    }
    @if (showErrors() && !lines().length) {
      <small class="field-error" role="alert" data-testid="purchase-lines-required">{{
        'purchasing.lines.required' | transloco
      }}</small>
    }
    @if (tooMany()) {
      <small class="field-error" role="alert" data-testid="purchase-lines-max">{{
        'purchasing.lines.tooMany' | transloco: { n: limit, count: lines().length }
      }}</small>
    }
    <div class="line-list">
      @for (l of lines(); track l.poLineId ?? l.variantId; let i = $index) {
        <div class="line panel" [attr.data-testid]="'purchase-line-' + l.sku">
          <div class="line__item">
            <code>{{ l.sku }}</code>
            <span>{{ l.name }}</span>
            @if (l.poLineId && pending()?.[l.poLineId]; as p) {
              <small class="field-hint">{{
                'purchasing.lines.pendingN' | transloco: { n: (p | qty) }
              }}</small>
            }
          </div>
          <div class="form-field">
            <label [for]="'purchase-qty-' + i">{{ 'purchasing.lines.quantity' | transloco }}</label>
            <input
              pInputText
              [id]="'purchase-qty-' + i"
              inputmode="decimal"
              autocomplete="off"
              class="num"
              [disabled]="disabled()"
              [ngModel]="l.quantity"
              (ngModelChange)="patch(i, { quantity: $event })"
              [attr.data-testid]="'purchase-qty-' + l.sku"
            />
          </div>
          <div class="form-field">
            <label [for]="'purchase-cost-' + i">{{
              'purchasing.lines.unitCost' | transloco
            }}</label>
            <!-- Raw text: an invalid cost must stay invalid, not read as "empty" (proposed by the server). -->
            <input
              pInputText
              [id]="'purchase-cost-' + i"
              inputmode="decimal"
              autocomplete="off"
              class="num"
              [placeholder]="costPlaceholder() | transloco"
              [disabled]="disabled()"
              [ngModel]="l.unitCost"
              (ngModelChange)="patch(i, { unitCost: $event })"
              [attr.data-testid]="'purchase-cost-' + l.sku"
            />
          </div>
          @if (canRemove()) {
            <p-button
              type="button"
              icon="pi pi-trash"
              [text]="true"
              severity="danger"
              [disabled]="disabled()"
              [ariaLabel]="'common.remove' | transloco"
              [attr.data-testid]="'purchase-remove-' + l.sku"
              (onClick)="remove(i)"
            />
          }
          @if (showErrors()) {
            @for (issue of issues()[i] ?? []; track issue) {
              <small class="field-error line__issue" role="alert">{{
                'purchasing.lines.issues.' + issue | transloco
              }}</small>
            }
          }
        </div>
      }
    </div>
    @if (lines().length) {
      <div class="total" data-testid="purchase-lines-total">
        <span>{{ 'purchasing.lines.estimate' | transloco }}</span>
        <strong>{{ estimate().total | money }}</strong>
        @if (estimate().uncosted) {
          <small class="field-hint">{{
            'purchasing.lines.estimateNote' | transloco: { n: estimate().uncosted }
          }}</small>
        }
      </div>
    }
  `,
  styles: `
    .picker {
      max-width: 28rem;
      margin-bottom: 0.75rem;
    }
    .field-error {
      color: var(--app-danger-text);
    }
    .line-list {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .line {
      display: grid;
      grid-template-columns: 1fr;
      gap: 0.75rem;
      align-items: end;
      @media (min-width: 992px) {
        grid-template-columns: minmax(12rem, 2fr) minmax(6rem, 1fr) minmax(8rem, 1fr) auto;
      }
    }
    .line__item {
      display: flex;
      flex-direction: column;
      align-self: center;
    }
    .line__issue {
      grid-column: 1 / -1;
    }
    .num {
      text-align: right;
    }
    .total {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      align-items: baseline;
      justify-content: flex-end;
      margin-top: 0.75rem;
      font-size: 1.05rem;
    }
  `,
})
export class PurchaseLinesEditorComponent {
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly lines = model.required<LineDraft[]>();
  /** A receipt line may receive nothing. */
  readonly allowZero = input(false);
  readonly canAdd = input(true);
  readonly canRemove = input(true);
  /** Show the issues (after a first submit). */
  readonly showErrors = input(false);
  /** Read-only while the document is being saved (a reply replaces the lines). */
  readonly disabled = input(false);
  /** Quantity still due per order line (receipts against an order). */
  readonly pending = input<Record<string, string> | null>(null);
  /** i18n key of the placeholder of an empty cost (who proposes it). */
  readonly costPlaceholder = input('purchasing.lines.costProposed');

  protected readonly issues = computed(() => lineIssues(this.lines(), this.allowZero()));
  protected readonly limit = PURCHASE_LIMITS.lines;
  protected readonly tooMany = computed(() => tooManyLines(this.lines()));
  protected readonly estimate = computed(() => estimateLines(this.lines()));

  protected add(v: VariantOption): void {
    if (v.track_stock === false) {
      this.notify('warn', this.i18n.translate('apiErrors.NOT_TRACKED'));
      return;
    }
    if (this.lines().some((l) => l.variantId === v.id)) {
      this.notify('info', this.i18n.translate('purchasing.lines.already', { sku: v.sku }));
      return;
    }
    if (this.lines().length >= PURCHASE_LIMITS.lines) {
      this.notify(
        'warn',
        this.i18n.translate('purchasing.lines.max', { n: PURCHASE_LIMITS.lines }),
      );
      return;
    }
    this.lines.update((l) => [
      ...l,
      {
        variantId: v.id,
        poLineId: null,
        sku: v.sku,
        name: v.display_name,
        quantity: '1',
        unitCost: '',
      },
    ]);
  }

  protected patch(i: number, change: Partial<LineDraft>): void {
    if (this.disabled()) return;
    this.lines.update((l) => l.map((x, j) => (j === i ? { ...x, ...change } : x)));
  }

  protected remove(i: number): void {
    if (this.disabled()) return;
    this.lines.update((l) => l.filter((_, j) => j !== i));
  }

  private notify(severity: 'warn' | 'info', summary: string): void {
    this.toast.add({ severity, summary, life: 4000 });
  }
}
