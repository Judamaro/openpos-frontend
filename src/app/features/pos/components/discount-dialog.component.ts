// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  model,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { DiscountKind, DiscountReason, SaleLine } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { fromBig, parseDecimal, toFixedDecimal } from '@shared/util/decimal';
import { combinedDiscount, discountAmount, discountBase } from '../data/discount-math';
import { PosStore } from '../state/pos.store';

/**
 * POS-03: discount of a line (`line` set) or of the whole document (`line` null), PERCENT or AMOUNT, with a reason from
 * `/discount-reasons`. Above the cashier's `max_discount_percent` the API answers 403 DISCOUNT_LIMIT_EXCEEDED and the
 * store asks for a supervisor override and retries.
 */
@Component({
  selector: 'app-discount-dialog',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    MessageModule,
    SelectModule,
    SelectButtonModule,
    MoneyInputComponent,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [(visible)]="visible"
      [modal]="true"
      [header]="(line() ? 'pos.discount.lineTitle' : 'pos.discount.docTitle') | transloco"
      [style]="{ width: '28rem' }"
      [breakpoints]="breakpoints"
      [focusOnShow]="false"
      data-testid="discount-dialog"
    >
      <form #form class="form-stack" (ngSubmit)="apply()" novalidate>
        @if (line(); as l) {
          <p class="muted">{{ l.name }} · {{ l.gross_amount | money }}</p>
        }
        @if (error(); as e) {
          <p-message severity="error" data-testid="discount-error">{{ e }}</p-message>
        }
        <p-selectbutton
          [options]="kinds()"
          optionLabel="label"
          optionValue="value"
          [ngModel]="kind()"
          (ngModelChange)="kind.set($event)"
          [ngModelOptions]="{ standalone: true }"
          [allowEmpty]="false"
          [ariaLabel]="'pos.discount.type' | transloco"
          data-testid="discount-type"
        />
        <div class="form-field">
          <label for="dsc-value">
            {{
              (kind() === 'PERCENT' ? 'pos.discount.percent' : 'pos.discount.amount') | transloco
            }}
          </label>
          <app-money-input
            inputId="dsc-value"
            [decimals]="kind() === 'PERCENT' ? 2 : 4"
            [ngModel]="value()"
            (ngModelChange)="value.set($event)"
            [ngModelOptions]="{ standalone: true }"
            data-testid="discount-value"
          />
          @if (kind() === 'PERCENT' && maxPercent() !== null) {
            <small class="muted">
              {{ 'pos.discount.yourLimit' | transloco: { max: maxPercent() } }}
            </small>
          }
        </div>
        <div class="form-field">
          <label for="dsc-reason" id="dsc-reason-label">{{
            'pos.discount.reason' | transloco
          }}</label>
          <p-select
            inputId="dsc-reason"
            ariaLabelledBy="dsc-reason-label"
            [options]="reasons()"
            optionLabel="name"
            optionValue="code"
            [ngModel]="reason()"
            (ngModelChange)="reason.set($event)"
            [ngModelOptions]="{ standalone: true }"
            [showClear]="true"
            appendTo="body"
            [placeholder]="'pos.discount.reasonPlaceholder' | transloco"
            data-testid="discount-reason"
          />
        </div>
        @if (outcome(); as o) {
          <p class="outcome" data-testid="discount-preview">
            <span class="muted">{{ o.base | money }} − {{ o.discount | money }}</span>
            <strong>{{ o.result | money }}</strong>
          </p>
        }
        @if (combined(); as c) {
          <p class="muted" [class.over]="c.exceeds" data-testid="discount-combined">
            {{
              (c.exceeds ? 'pos.discount.combinedOver' : 'pos.discount.combined')
                | transloco: { percent: percentText(c.percent), max: maxPercent() }
            }}
          </p>
        }
        @if (missing(); as key) {
          <p class="muted" id="dsc-missing" data-testid="discount-missing">{{ key | transloco }}</p>
        }
        <div class="actions">
          @if (hasCurrent()) {
            <p-button
              type="button"
              severity="danger"
              [outlined]="true"
              [label]="'pos.discount.clear' | transloco"
              [loading]="store.busy()"
              data-testid="discount-clear"
              (onClick)="clear()"
            />
          }
          <span class="spacer"></span>
          <p-button
            type="button"
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            (onClick)="visible.set(false)"
          />
          <p-button
            type="submit"
            [label]="'pos.discount.apply' | transloco"
            [disabled]="!canApply()"
            [loading]="store.busy()"
            data-testid="discount-submit"
          />
        </div>
      </form>
    </p-dialog>
  `,
  styles: `
    .muted {
      color: var(--p-text-muted-color);
      margin: 0;
    }
    .over {
      color: var(--p-text-color);
      font-weight: 600;
    }
    .outcome {
      margin: 0;
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      font-variant-numeric: tabular-nums;
    }
    .outcome strong {
      font-size: 1.5rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class DiscountDialogComponent implements OnInit {
  protected readonly store = inject(PosStore);
  private readonly sales = inject(SalesApi);
  private readonly auth = inject(AuthStore);
  private readonly settings = inject(BusinessSettingsStore);
  private readonly i18n = inject(TranslocoService);

  private readonly injector = inject(Injector);
  private readonly form = viewChild<ElementRef<HTMLElement>>('form');

  readonly visible = model(false);
  /** Line to discount; null = document discount. */
  readonly line = input<SaleLine | null>(null);

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly kind = signal<DiscountKind>('PERCENT');
  protected readonly value = signal<string | null>(null);
  protected readonly reason = signal<string | null>(null);
  protected readonly reasons = signal<DiscountReason[]>([]);
  protected readonly error = signal<string | null>(null);

  protected readonly kinds = computed(() => [
    { label: this.i18n.translate('pos.discount.kindPercent'), value: 'PERCENT' },
    { label: this.i18n.translate('pos.discount.kindAmount'), value: 'AMOUNT' },
  ]);
  protected readonly maxPercent = computed(() => this.auth.limits()?.max_discount_percent ?? null);
  /** What keeps it from being applied, next to the disabled button; null when it can be. */
  protected readonly missing = computed(() => {
    const v = parseDecimal(this.value());
    const percent = this.kind() === 'PERCENT';
    if (!v || !v.gt(0)) return percent ? 'pos.discount.needPercent' : 'pos.discount.needAmount';
    if (percent && v.gt(100)) return 'pos.discount.percentTooHigh';
    if (!this.reason() && this.settings.requireDiscountReason()) return 'pos.discount.needReason';
    return null;
  });
  /** What the discount takes off and what is left, as it is typed: 5 % of a whole sale is not seen at a glance. */
  protected readonly outcome = computed(() => {
    const v = parseDecimal(this.value());
    const sale = this.store.sale();
    if (!v || v.lte(0) || !sale) return null;
    const base = discountBase(sale, this.line());
    const discount = discountAmount(base, this.kind(), v, this.settings.minorUnits());
    if (discount.gt(base)) return null;
    return {
      base: fromBig(base),
      discount: fromBig(discount),
      result: fromBig(base.minus(discount)),
    };
  });
  /** With a discount already on the line or on the sale, what both add up to: the limit is for that, not for this one. */
  protected readonly combined = computed(() => {
    const v = parseDecimal(this.value());
    const sale = this.store.sale();
    if (!v || v.lte(0) || !sale || !this.outcome()) return null;
    return combinedDiscount(
      sale,
      this.line(),
      this.kind(),
      v,
      this.settings.minorUnits(),
      this.maxPercent() === null ? null : Number(this.maxPercent()),
    );
  });
  protected readonly canApply = computed(() => this.missing() === null);
  protected readonly hasCurrent = computed(
    () => !!(this.line() ? this.line()?.discount : this.store.sale()?.document_discount),
  );

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      untracked(() => {
        const cur = this.line() ? this.line()?.discount : this.store.sale()?.document_discount;
        this.kind.set(cur?.type ?? 'PERCENT');
        this.value.set(cur ? cur.value : null);
        this.reason.set(cur?.reason_code ?? null);
        this.error.set(null);
        // Over the type, the first control: the digits typed right after F8 are the discount.
        afterNextRender(
          () => this.form()?.nativeElement.querySelector<HTMLElement>('#dsc-value')?.focus(),
          { injector: this.injector },
        );
      });
    });
  }

  ngOnInit(): void {
    firstValueFrom(this.sales.discountReasons())
      .then((r) => this.reasons.set(r.filter((x) => x.is_active)))
      .catch(() => this.reasons.set([]));
  }

  protected async apply(): Promise<void> {
    if (!this.canApply()) return;
    const value = toFixedDecimal(this.value(), this.kind() === 'PERCENT' ? 2 : 4);
    if (!value) return;
    const body = { type: this.kind(), value, reason_code: this.reason() };
    this.error.set(null);
    const l = this.line();
    const ok = l
      ? await this.store.setLineDiscount(l, body)
      : await this.store.setDocumentDiscount(body);
    if (ok) this.visible.set(false);
    else this.error.set(this.describe(this.store.lastError()));
  }

  protected async clear(): Promise<void> {
    const l = this.line();
    const ok = l ? await this.store.clearLineDiscount(l) : await this.store.clearDocumentDiscount();
    if (ok) this.visible.set(false);
  }

  protected percentText(n: number): string {
    return new Intl.NumberFormat(this.settings.locale(), { maximumFractionDigits: 2 }).format(n);
  }

  private describe(e: unknown): string | null {
    if (!e) return null;
    if (isApiError(e) && e.code === 'DISCOUNT_LIMIT_EXCEEDED') {
      return this.i18n.translate('pos.discount.limitExceeded', {
        limit: e.extra<string>('limit') ?? '',
        requested: e.extra<string>('requested') ?? '',
      });
    }
    return apiErrorMessage(this.i18n, e);
  }
}
