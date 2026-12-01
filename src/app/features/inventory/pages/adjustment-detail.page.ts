// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { OverrideService } from '@core/override/override.service';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { ConfirmService } from '@shared/ui/confirm.service';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { StockErrorComponent } from '../components/stock-error.component';
import { approvalInfo, insufficientStockItems } from '../data/adjustment-errors';
import { SubmitAttempt } from '@shared/util/submit-attempt';
import { InventoryApi } from '../data/inventory.api';
import { InsufficientStockItem, StockAdjustment } from '../data/models';

/** INV-01: one adjustment with its lines; publish a draft or reverse a posted one. */
@Component({
  selector: 'app-adjustment-detail-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    MessageModule,
    TableModule,
    TextareaModule,
    DateTzPipe,
    MoneyPipe,
    QtyPipe,
    PageHeaderComponent,
    StatusTagComponent,
    StockErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="adjustment()?.code ?? ('inventory.adjustments.detail' | transloco)"
      [subtitle]="reasonName()"
    >
      <p-button
        routerLink="/inventory/adjustments"
        severity="secondary"
        [outlined]="true"
        icon="pi pi-arrow-left"
        [label]="'inventory.adjustments.back' | transloco"
      />
      @if (adjustment(); as a) {
        @if (canAdjust() && a.status === 'DRAFT') {
          <p-button
            icon="pi pi-check"
            [label]="'inventory.adjustments.publish' | transloco"
            [loading]="busy()"
            data-testid="adj-post"
            (onClick)="post(a)"
          />
        }
        @if (canAdjust() && a.status === 'POSTED' && !a.reverses_id) {
          <p-button
            icon="pi pi-undo"
            severity="danger"
            [outlined]="true"
            [label]="'inventory.adjustments.reverse' | transloco"
            [loading]="busy()"
            data-testid="adj-reverse"
            (onClick)="reverseOpen.set(true)"
          />
        }
      }
    </app-page-header>

    @if (loadError()) {
      <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
    }
    <app-stock-error [message]="error()" [items]="insufficient()" />

    @if (adjustment(); as a) {
      <section class="panel summary" data-testid="adj-detail">
        <dl>
          <div>
            <dt>{{ 'admin.common.statusLabel' | transloco }}</dt>
            <dd>
              <app-status-tag
                [status]="a.status"
                [label]="'inventory.adjustments.status.' + a.status | transloco"
              />
            </dd>
          </div>
          <div>
            <dt>{{ 'inventory.adjustments.date' | transloco }}</dt>
            <dd>{{ a.created_at | dateTz }}</dd>
          </div>
          @if (a.posted_at) {
            <div>
              <dt>{{ 'inventory.adjustments.postedAt' | transloco }}</dt>
              <dd>{{ a.posted_at | dateTz }}</dd>
            </div>
          }
          <div>
            <dt>{{ 'inventory.adjustments.totalValue' | transloco }}</dt>
            <dd>{{ a.total_value === null ? '—' : (a.total_value | money) }}</dd>
          </div>
          @if (a.reverses_id) {
            <div>
              <dt>{{ 'inventory.adjustments.reverses' | transloco }}</dt>
              <dd>
                <a [routerLink]="['/inventory/adjustments', a.reverses_id]">{{
                  a.reverses_id.slice(0, 8)
                }}</a>
              </dd>
            </div>
          }
          @if (a.note) {
            <div class="wide">
              <dt>{{ 'inventory.adjustments.note' | transloco }}</dt>
              <dd>{{ a.note }}</dd>
            </div>
          }
        </dl>
      </section>

      <div class="panel">
        <p-table [value]="a.lines" dataKey="id" styleClass="stack-table">
          <ng-template #header>
            <tr>
              <th>{{ 'inventory.stock.sku' | transloco }}</th>
              <th>{{ 'inventory.stock.name' | transloco }}</th>
              <th class="num">{{ 'inventory.adjustments.quantity' | transloco }}</th>
              <th class="num">{{ 'inventory.adjustments.unitCost' | transloco }}</th>
            </tr>
          </ng-template>
          <ng-template #body let-l>
            <tr>
              <td [attr.data-label]="'inventory.stock.sku' | transloco">
                <code>{{ l.sku }}</code>
              </td>
              <td [attr.data-label]="'inventory.stock.name' | transloco">{{ l.display_name }}</td>
              <td
                class="num"
                [class.neg]="l.quantity_delta.startsWith('-')"
                [attr.data-label]="'inventory.adjustments.quantity' | transloco"
              >
                {{ l.quantity_delta.startsWith('-') ? '' : '+' }}{{ l.quantity_delta | qty }}
              </td>
              <td class="num" [attr.data-label]="'inventory.adjustments.unitCost' | transloco">
                {{ l.unit_cost === null ? '—' : (l.unit_cost | money) }}
              </td>
            </tr>
          </ng-template>
        </p-table>
      </div>
    }

    <p-dialog
      [(visible)]="reverseOpen"
      [modal]="true"
      [header]="'inventory.adjustments.reverse' | transloco"
      [style]="{ width: '30rem' }"
      [breakpoints]="breakpoints"
    >
      <div class="form-stack">
        <p>{{ 'inventory.adjustments.reverseConfirm' | transloco }}</p>
        <div class="form-field">
          <label for="rev-note">{{ 'inventory.adjustments.reverseNote' | transloco }}</label>
          <textarea
            pTextarea
            id="rev-note"
            rows="3"
            [(ngModel)]="reverseNote"
            data-testid="reverse-note"
          ></textarea>
        </div>
        <div class="actions">
          <p-button
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            (onClick)="reverseOpen.set(false)"
          />
          <p-button
            severity="danger"
            [label]="'inventory.adjustments.reverse' | transloco"
            [loading]="busy()"
            data-testid="reverse-confirm"
            (onClick)="reverse()"
          />
        </div>
      </div>
    </p-dialog>
  `,
  styles: `
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: 1rem;
      margin: 0;
    }
    dt {
      color: var(--p-text-muted-color);
      font-size: 0.85rem;
    }
    dd {
      margin: 0.15rem 0 0;
    }
    .wide {
      grid-column: 1 / -1;
    }
    .summary {
      margin-bottom: 1rem;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .neg {
      color: var(--app-danger-text);
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class AdjustmentDetailPage implements OnInit {
  private readonly api = inject(InventoryApi);
  private readonly auth = inject(AuthStore);
  private readonly overrides = inject(OverrideService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  /** Route param. */
  readonly id = input.required<string>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly adjustment = signal<StockAdjustment | null>(null);
  protected readonly loadError = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly insufficient = signal<InsufficientStockItem[]>([]);
  protected readonly reverseOpen = signal(false);
  protected reverseNote = '';
  private readonly reasons = signal<Record<string, string>>({});
  protected readonly canAdjust = computed(() => this.auth.hasPermission('inventory.adjust'));
  protected readonly reasonName = computed(() => {
    const code = this.adjustment()?.reason_code;
    return code ? (this.reasons()[code] ?? code) : '';
  });

  private readonly postAttempt = new SubmitAttempt();
  private readonly reverseAttempt = new SubmitAttempt();

  ngOnInit(): void {
    void this.load();
    firstValueFrom(this.api.reasons())
      .then((rs) => this.reasons.set(Object.fromEntries(rs.map((r) => [r.code, r.name]))))
      .catch(() => undefined);
  }

  private async load(): Promise<void> {
    try {
      this.adjustment.set(await firstValueFrom(this.api.adjustment(this.id())));
    } catch {
      this.loadError.set(true);
    }
  }

  protected async post(a: StockAdjustment): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('inventory.adjustments.postConfirm', { code: a.code }),
    });
    if (!ok || this.busy()) return;
    const { key } = this.postAttempt.get();
    await this.run(
      this.postAttempt,
      (token) => this.api.postAdjustment(a.id, key, token),
      a.id,
      'inventory.adjustments.published',
      (res) => this.adjustment.set(res),
    );
  }

  protected async reverse(): Promise<void> {
    const a = this.adjustment();
    if (!a || this.busy()) return;
    const { key } = this.reverseAttempt.get();
    const note = this.reverseNote.trim() || null;
    await this.run(
      this.reverseAttempt,
      (token) => this.api.reverseAdjustment(a.id, note, key, token),
      a.id,
      'inventory.adjustments.reversed',
      () => {
        this.reverseOpen.set(false);
        void this.load();
      },
    );
  }

  private async run(
    attempt: SubmitAttempt,
    call: (token?: string) => ReturnType<InventoryApi['postAdjustment']>,
    id: string,
    successKey: string,
    done: (res: StockAdjustment) => void,
  ): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.insufficient.set([]);
    try {
      const res = await firstValueFrom(
        this.overrides.run(call, {
          permission: 'inventory.adjust.approve',
          context: { adjustment_id: id },
        }),
      );
      attempt.reset();
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate(successKey),
        life: 3000,
      });
      done(res);
    } catch (e) {
      attempt.failed(e);
      this.insufficient.set(insufficientStockItems(e));
      const approval = approvalInfo(e);
      this.error.set(
        approval
          ? this.i18n.translate('inventory.errors.approvalRequired', approval)
          : apiErrorMessage(this.i18n, e),
      );
      this.reverseOpen.set(false);
      void this.load();
    } finally {
      this.busy.set(false);
    }
  }
}
