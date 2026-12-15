// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { VariantPickerComponent } from '@shared/ui/variant-picker/variant-picker.component';
import { VariantOption } from '@shared/ui/variant-picker/variant-search';
import { CountScope, StockCount } from '../data/models';
import { StockCountsApi } from '../data/stock-counts.api';

/** INV-04: opens a FULL count (every product with stock in the branch) or a PARTIAL one (the products picked). */
@Component({
  selector: 'app-count-create-dialog',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    MessageModule,
    SelectButtonModule,
    TextareaModule,
    VariantPickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      (onShow)="reset()"
      [modal]="true"
      [header]="'inventory.counts.new' | transloco"
      [style]="{ width: '34rem' }"
      [breakpoints]="breakpoints"
      [closable]="!busy()"
      [closeOnEscape]="!busy()"
    >
      <div class="form-stack">
        @if (error()) {
          <p-message severity="error" data-testid="count-create-error">{{ error() }}</p-message>
        }
        <div class="form-field">
          <span class="label">{{ 'inventory.counts.scope' | transloco }}</span>
          <p-selectbutton
            [options]="scopes()"
            [ngModel]="scope()"
            (ngModelChange)="scope.set($event ?? scope())"
            optionLabel="label"
            optionValue="value"
            [allowEmpty]="false"
            [ariaLabel]="'inventory.counts.scope' | transloco"
            data-testid="count-scope"
          />
          <small class="field-hint">{{
            (scope() === 'FULL' ? 'inventory.counts.fullHint' : 'inventory.counts.partialHint')
              | transloco
          }}</small>
        </div>
        @if (scope() === 'PARTIAL') {
          <div class="form-field">
            <label for="count-variant">{{ 'inventory.counts.products' | transloco }}</label>
            <app-variant-picker
              inputId="count-variant"
              [branchId]="branchId()"
              (picked)="add($event)"
            />
            @if (picked().length) {
              <ul class="picked" data-testid="count-picked">
                @for (v of picked(); track v.id) {
                  <li>
                    <code>{{ v.sku }}</code>
                    <span>{{ v.display_name }}</span>
                    <p-button
                      icon="pi pi-times"
                      [text]="true"
                      severity="secondary"
                      size="small"
                      [ariaLabel]="'common.remove' | transloco"
                      (onClick)="remove(v.id)"
                    />
                  </li>
                }
              </ul>
            } @else if (tried()) {
              <small class="field-error" role="alert">{{
                'inventory.counts.pickProducts' | transloco
              }}</small>
            }
          </div>
        }
        <div class="form-field">
          <label for="count-note">{{ 'inventory.counts.note' | transloco }}</label>
          <textarea pTextarea id="count-note" rows="2" [(ngModel)]="note"></textarea>
        </div>
        <div class="actions">
          <p-button
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            [disabled]="busy()"
            (onClick)="visible.set(false)"
          />
          <p-button
            icon="pi pi-check"
            [label]="'inventory.counts.open' | transloco"
            [loading]="busy()"
            data-testid="count-create-confirm"
            (onClick)="create()"
          />
        </div>
      </div>
    </p-dialog>
  `,
  styles: `
    .label {
      font-weight: 500;
    }
    .picked {
      list-style: none;
      margin: 0.5rem 0 0;
      padding: 0;
      max-height: 14rem;
      overflow: auto;
    }
    .picked li {
      display: flex;
      gap: 0.75rem;
      align-items: center;
    }
    .picked span {
      flex: 1;
      min-width: 0;
    }
    .field-error {
      color: var(--app-danger-text);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class CountCreateDialogComponent {
  private readonly api = inject(StockCountsApi);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly branchId = input<string | null>(null);
  readonly created = output<StockCount>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  /** Emits once the active language's dictionary is loaded (and again on each change), so labels never show keys. */
  private readonly lang = toSignal(this.i18n.selectTranslation());
  protected readonly scopes = computed(() => {
    this.lang();
    return (['FULL', 'PARTIAL'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`inventory.counts.scopes.${value}`),
    }));
  });
  protected readonly scope = signal<CountScope>('FULL');
  protected readonly picked = signal<VariantOption[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly tried = signal(false);
  protected note = '';

  protected reset(): void {
    this.scope.set('FULL');
    this.picked.set([]);
    this.error.set(null);
    this.tried.set(false);
    this.note = '';
  }

  protected add(v: VariantOption): void {
    if (v.track_stock === false) {
      this.error.set(this.i18n.translate('apiErrors.NOT_TRACKED'));
      return;
    }
    this.error.set(null);
    this.picked.update((l) => (l.some((x) => x.id === v.id) ? l : [...l, v]));
  }

  protected remove(id: string): void {
    this.picked.update((l) => l.filter((x) => x.id !== id));
  }

  protected async create(): Promise<void> {
    if (this.busy()) return;
    this.tried.set(true);
    const partial = this.scope() === 'PARTIAL';
    if (partial && !this.picked().length) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const count = await firstValueFrom(
        this.api.create({
          branch_id: this.branchId(),
          scope: this.scope(),
          ...(partial ? { variant_ids: this.picked().map((v) => v.id) } : {}),
          note: this.note.trim() || null,
        }),
      );
      this.visible.set(false);
      this.created.emit(count);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }
}
