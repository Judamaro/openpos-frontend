// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { AutoCompleteCompleteEvent, AutoCompleteModule } from 'primeng/autocomplete';
import { firstValueFrom } from 'rxjs';
import { VariantOption, VariantSearch } from './variant-search';

/**
 * Autocomplete over variants (SKU / name). Emits `picked` and clears itself, so it works as an "add line" box.
 *
 * @example <app-variant-picker [branchId]="branch()" (picked)="addLine($event)" />
 */
@Component({
  selector: 'app-variant-picker',
  imports: [FormsModule, AutoCompleteModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-autocomplete
      [ngModel]="text()"
      (ngModelChange)="onModel($event)"
      [suggestions]="suggestions()"
      (completeMethod)="complete($event)"
      (onSelect)="onSelect($event.value)"
      optionLabel="sku"
      [minQueryLength]="2"
      [delay]="250"
      [fluid]="true"
      [inputId]="inputId() ?? undefined"
      [placeholder]="placeholder() || ('shared.variantPicker.placeholder' | transloco)"
      [ariaLabel]="'shared.variantPicker.placeholder' | transloco"
      appendTo="body"
      data-testid="variant-picker"
    >
      <ng-template #item let-v>
        <div class="opt">
          <code>{{ v.sku }}</code>
          <span>{{ v.display_name }}</span>
        </div>
      </ng-template>
      <ng-template #empty>{{ 'shared.variantPicker.none' | transloco }}</ng-template>
    </p-autocomplete>
  `,
  styles: `
    .opt {
      display: flex;
      gap: 0.75rem;
      align-items: baseline;
    }
  `,
})
export class VariantPickerComponent {
  private readonly search = inject(VariantSearch);

  readonly branchId = input<string | null>(null);
  readonly placeholder = input('');
  readonly inputId = input<string | null>(null);
  /** Without `pos.catalog.read`, search the catalog (variants without stock too) instead of the branch's stock. */
  readonly catalog = input(false);
  readonly picked = output<VariantOption>();

  protected readonly suggestions = signal<VariantOption[]>([]);
  protected readonly text = signal<string | VariantOption | null>(null);

  protected onModel(v: string | VariantOption | null): void {
    this.text.set(v);
  }

  protected async complete(e: AutoCompleteCompleteEvent): Promise<void> {
    try {
      this.suggestions.set(
        await firstValueFrom(this.search.search(e.query, this.branchId(), 15, this.catalog())),
      );
    } catch {
      this.suggestions.set([]);
    }
  }

  protected onSelect(v: VariantOption): void {
    this.picked.emit(v);
    this.text.set(null);
  }
}
