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
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { Product } from '../data/models';
import { ProductsApi } from '../data/products.api';
import {
  MAX_OPTIONS,
  MAX_OPTION_VALUES,
  OptionDraft,
  toOptionDrafts,
  toSetOptionsRequest,
  validateOptionDrafts,
} from '../data/variant-options';

/**
 * CAT-02: edits the option axes of a product (`PUT /products/{id}/options`). Axes can only be added, removed or
 * reordered while the product has none (OPTIONS_LOCKED); afterwards names can be renamed and values added or removed.
 */
@Component({
  selector: 'app-product-options-dialog',
  imports: [FormsModule, TranslocoPipe, ButtonModule, DialogModule, InputTextModule, MessageModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="'catalog.variants.optionsTitle' | transloco"
      [style]="{ width: '40rem' }"
      [breakpoints]="breakpoints"
      [closable]="!busy()"
      [closeOnEscape]="!busy()"
    >
      <div class="form-stack" data-testid="options-dialog">
        <p class="field-hint">
          {{
            (locked() ? 'catalog.variants.optionsLockedHint' : 'catalog.variants.optionsHint')
              | transloco
          }}
        </p>
        @if (error()) {
          <p-message severity="error" data-testid="options-error">{{ error() }}</p-message>
        }
        @for (d of drafts(); track $index; let i = $index) {
          <fieldset class="axis" [attr.data-testid]="'option-' + i">
            <div class="axis__head">
              <label class="sr-only" [for]="'opt-name-' + i">{{
                'catalog.variants.optionName' | transloco
              }}</label>
              <input
                pInputText
                [id]="'opt-name-' + i"
                [ngModel]="d.name"
                (ngModelChange)="setName(i, $event)"
                maxlength="30"
                [placeholder]="'catalog.variants.optionNamePlaceholder' | transloco"
                [attr.data-testid]="'option-name-' + i"
              />
              @if (!locked()) {
                <p-button
                  icon="pi pi-trash"
                  severity="danger"
                  [text]="true"
                  [ariaLabel]="'catalog.variants.removeOption' | transloco"
                  (onClick)="removeOption(i)"
                />
              }
            </div>
            <div class="values">
              @for (v of d.values; track $index; let j = $index) {
                <span class="value">
                  <input
                    pInputText
                    [ngModel]="v.value"
                    (ngModelChange)="setValue(i, j, $event)"
                    maxlength="50"
                    [attr.aria-label]="'catalog.variants.optionValue' | transloco"
                    [attr.data-testid]="'option-value-' + i + '-' + j"
                  />
                  <p-button
                    icon="pi pi-times"
                    severity="secondary"
                    [text]="true"
                    size="small"
                    [ariaLabel]="'common.remove' | transloco"
                    (onClick)="removeValue(i, j)"
                  />
                </span>
              }
              @if (d.values.length < maxValues) {
                <p-button
                  icon="pi pi-plus"
                  severity="secondary"
                  [outlined]="true"
                  size="small"
                  [label]="'catalog.variants.addValue' | transloco"
                  [attr.data-testid]="'option-add-value-' + i"
                  (onClick)="addValue(i)"
                />
              }
            </div>
          </fieldset>
        }
        @if (!locked() && drafts().length < maxOptions) {
          <div>
            <p-button
              icon="pi pi-plus"
              severity="secondary"
              [outlined]="true"
              [label]="'catalog.variants.addOption' | transloco"
              data-testid="option-add"
              (onClick)="addOption()"
            />
          </div>
        }
        <div class="actions">
          <span class="spacer"></span>
          <p-button
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            [disabled]="busy()"
            (onClick)="visible.set(false)"
          />
          <p-button
            [label]="'common.save' | transloco"
            [loading]="busy()"
            [disabled]="staleDraft()"
            data-testid="options-save"
            (onClick)="save()"
          />
        </div>
      </div>
    </p-dialog>
  `,
  styles: `
    .axis {
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      padding: 0.75rem;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .axis__head {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .axis__head input {
      flex: 1;
      min-width: 0;
    }
    .values {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }
    .value {
      display: inline-flex;
      align-items: center;
    }
    .value input {
      width: 8rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class ProductOptionsDialogComponent {
  private readonly api = inject(ProductsApi);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly product = input.required<Product>();
  /** Saved: the product with its new options. */
  readonly saved = output<Product>();
  /** The product version moved under us: the parent reloads it. */
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly maxOptions = MAX_OPTIONS;
  protected readonly maxValues = MAX_OPTION_VALUES;
  protected readonly drafts = signal<OptionDraft[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The product changed on the server since this opening: the draft has to be reopened on the reloaded product. */
  protected readonly staleDraft = signal(false);
  /** The product version the draft was taken from: the save sends it, never a newer one. */
  private baseVersion = 0;
  protected readonly locked = computed(() => (this.product().options ?? []).length > 0);

  constructor() {
    // Each opening starts from the product as it is now.
    effect(() => {
      if (!this.visible()) return;
      untracked(() => {
        const p = this.product();
        this.baseVersion = p.version;
        this.staleDraft.set(false);
        const drafts = toOptionDrafts(p.options ?? []);
        this.drafts.set(drafts.length ? drafts : [{ name: '', values: [{ value: '' }] }]);
        this.error.set(null);
      });
    });
  }

  private update(fn: (d: OptionDraft[]) => void): void {
    const copy = this.drafts().map((d) => ({ ...d, values: d.values.map((v) => ({ ...v })) }));
    fn(copy);
    this.drafts.set(copy);
  }

  protected setName(i: number, name: string): void {
    this.update((d) => (d[i].name = name));
  }
  protected setValue(i: number, j: number, value: string): void {
    this.update((d) => (d[i].values[j].value = value));
  }
  protected addValue(i: number): void {
    this.update((d) => d[i].values.push({ value: '' }));
  }
  protected removeValue(i: number, j: number): void {
    this.update((d) => d[i].values.splice(j, 1));
  }
  protected addOption(): void {
    this.update((d) => d.push({ name: '', values: [{ value: '' }] }));
  }
  protected removeOption(i: number): void {
    this.update((d) => d.splice(i, 1));
  }

  protected async save(): Promise<void> {
    if (this.busy() || this.staleDraft()) return;
    const problem = validateOptionDrafts(this.drafts());
    if (problem) {
      this.error.set(this.i18n.translate(`catalog.variants.optionProblems.${problem}`));
      return;
    }
    const p = this.product();
    this.busy.set(true);
    this.error.set(null);
    try {
      const updated = await firstValueFrom(
        this.api.setOptions(p.id, toSetOptionsRequest(this.drafts()), this.baseVersion),
      );
      this.visible.set(false);
      this.saved.emit(updated);
    } catch (e) {
      if (isVersionConflict(e)) {
        this.error.set(this.i18n.translate('catalog.variants.staleReopen'));
        this.staleDraft.set(true);
        this.stale.emit();
      } else {
        this.error.set(apiErrorMessage(this.i18n, e));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
