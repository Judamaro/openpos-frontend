// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { MessageModule } from 'primeng/message';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { InsufficientStockItem } from '../data/models';

/** Error banner that also lists the variants of an INSUFFICIENT_STOCK failure. */
@Component({
  selector: 'app-stock-error',
  imports: [TranslocoPipe, MessageModule, QtyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (message()) {
      <p-message severity="error" data-testid="adjustment-error">
        <div>
          {{ message() }}
          @if (items().length) {
            <ul class="items" data-testid="insufficient-list">
              @for (i of items(); track i.variant_id) {
                <li>
                  <code>{{ i.sku }}</code>
                  {{
                    'inventory.errors.insufficientItem'
                      | transloco
                        : { requested: (i.requested | qty), available: (i.available | qty) }
                  }}
                </li>
              }
            </ul>
          }
        </div>
      </p-message>
    }
  `,
  styles: `
    .items {
      margin: 0.5rem 0 0;
      padding-left: 1.25rem;
    }
  `,
})
export class StockErrorComponent {
  readonly message = input<string | null>(null);
  readonly items = input<InsufficientStockItem[]>([]);
}
