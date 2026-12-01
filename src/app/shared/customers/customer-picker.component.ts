// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, inject, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { AutoCompleteCompleteEvent, AutoCompleteModule } from 'primeng/autocomplete';
import { firstValueFrom } from 'rxjs';
import { CustomerSearchResult } from './customer.models';
import { CustomersApi } from './customers.api';

/** Customer finder (`GET /customers/search`, min. 2 characters): the chosen customer is the `value` model. */
@Component({
  selector: 'app-customer-picker',
  imports: [FormsModule, AutoCompleteModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-autocomplete
      [ngModel]="value()"
      (ngModelChange)="onModel($event)"
      [suggestions]="suggestions()"
      (completeMethod)="search($event)"
      optionLabel="full_name"
      [minQueryLength]="2"
      [delay]="250"
      [showClear]="true"
      [forceSelection]="true"
      [inputId]="inputId()"
      [placeholder]="'customers.picker.placeholder' | transloco"
      [ariaLabel]="'customers.picker.placeholder' | transloco"
      appendTo="body"
      styleClass="w-full"
      [inputStyle]="{ width: '100%' }"
      data-testid="customer-picker"
    >
      <ng-template #item let-c>
        <div class="opt">
          <strong>{{ c.full_name }}</strong>
          <small class="field-hint">
            {{ c.document_type ? c.document_type + ' ' : '' }}{{ c.document_number ?? '' }}
            {{ c.phone_e164 ?? '' }}
          </small>
        </div>
      </ng-template>
      <ng-template #empty>{{ 'customers.picker.none' | transloco }}</ng-template>
    </p-autocomplete>
  `,
  styles: `
    :host {
      display: block;
    }
    .opt {
      display: flex;
      flex-direction: column;
    }
  `,
})
export class CustomerPickerComponent {
  private readonly api = inject(CustomersApi);

  readonly value = model<CustomerSearchResult | null>(null);
  readonly inputId = input<string>('customer-picker');
  protected readonly suggestions = signal<CustomerSearchResult[]>([]);

  protected async search(e: AutoCompleteCompleteEvent): Promise<void> {
    try {
      this.suggestions.set(await firstValueFrom(this.api.search(e.query.trim())));
    } catch {
      this.suggestions.set([]);
    }
  }

  protected onModel(v: unknown): void {
    this.value.set(v && typeof v === 'object' ? (v as CustomerSearchResult) : null);
  }
}
