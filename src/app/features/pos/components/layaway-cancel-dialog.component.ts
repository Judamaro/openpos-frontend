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
import { MessageModule } from 'primeng/message';
import { RadioButtonModule } from 'primeng/radiobutton';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { Sale } from '@shared/sales/sale.models';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { sumDecimals } from '@shared/util/decimal';
import { isOutcomeUnknown } from '@shared/util/submit-attempt';
import { PosPaymentMethod } from '../data/models';
import { PosApi } from '../data/pos.api';
import { LayawayService } from '../state/layaway.service';

/** Backend `CancelLayawayCommandValidator`: the reason is required, at most 500 characters. */
const MAX_REASON = 500;

/**
 * PAG-03: cancels a layaway (PARTIALLY_PAID -> CANCELLED, audited). The reservation is released and what was paid is
 * returned: the cash payments leave the open session of this register (other methods are refunded by hand, outside the
 * POS), or everything becomes credit of the customer with a STORE_CREDIT method. Needs `sales.layaway.cancel` or a
 * supervisor override.
 */
@Component({
  selector: 'app-layaway-cancel-dialog',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    MessageModule,
    RadioButtonModule,
    TextareaModule,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [(visible)]="visible"
      [modal]="true"
      [closable]="!submitting()"
      [header]="'pos.layawayCancel.title' | transloco"
      [style]="{ width: '32rem' }"
      [breakpoints]="breakpoints"
      data-testid="layaway-cancel-dialog"
    >
      @if (sale(); as s) {
        <form class="form-stack" (ngSubmit)="confirm()" novalidate>
          <dl class="figures">
            <div>
              <dt>{{ 'pos.layawayCancel.customer' | transloco }}</dt>
              <dd>{{ s.customer?.display_name }}</dd>
            </div>
            <div>
              <dt>{{ 'pos.layaway.paid' | transloco }}</dt>
              <dd data-testid="layaway-cancel-paid">{{ s.paid_total | money: s.currency }}</dd>
            </div>
          </dl>

          @if (error(); as e) {
            <p-message severity="error" data-testid="layaway-cancel-error">{{ e }}</p-message>
          }

          <fieldset class="refund">
            <legend>{{ 'pos.layawayCancel.refund' | transloco }}</legend>
            <div class="option">
              <p-radiobutton
                name="refund"
                value="CASH"
                inputId="refund-cash"
                [ngModel]="refund()"
                (ngModelChange)="refund.set($event)"
                [ngModelOptions]="{ standalone: true }"
                data-testid="layaway-refund-cash"
              />
              <label for="refund-cash">{{ 'pos.layawayCancel.refundCash' | transloco }}</label>
            </div>
            @if (otherPaid(); as other) {
              <small class="hint" data-testid="layaway-cancel-manual">
                {{
                  'pos.layawayCancel.manual' | transloco: { amount: (other | money: s.currency) }
                }}
              </small>
            }
            @if (storeCredit(); as credit) {
              <div class="option">
                <p-radiobutton
                  name="refund"
                  value="STORE_CREDIT"
                  inputId="refund-credit"
                  [ngModel]="refund()"
                  (ngModelChange)="refund.set($event)"
                  [ngModelOptions]="{ standalone: true }"
                  data-testid="layaway-refund-credit"
                />
                <label for="refund-credit">{{
                  'pos.layawayCancel.refundCredit' | transloco: { method: credit.name }
                }}</label>
              </div>
            }
          </fieldset>

          <div class="form-field">
            <label for="layaway-cancel-reason">{{ 'pos.layawayCancel.reason' | transloco }}</label>
            <textarea
              pTextarea
              id="layaway-cancel-reason"
              rows="3"
              [maxLength]="maxReason"
              [ngModel]="reason()"
              (ngModelChange)="reason.set($event)"
              [ngModelOptions]="{ standalone: true }"
              data-testid="layaway-cancel-reason"
            ></textarea>
          </div>

          <div class="actions">
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [disabled]="submitting()"
              [label]="'common.back' | transloco"
              (onClick)="visible.set(false)"
            />
            <p-button
              type="submit"
              severity="danger"
              icon="pi pi-times"
              [label]="'pos.layawayCancel.confirm' | transloco"
              [disabled]="!reason().trim() || submitting()"
              [loading]="submitting()"
              data-testid="layaway-cancel-confirm"
            />
          </div>
        </form>
      }
    </p-dialog>
  `,
  styles: `
    .figures {
      margin: 0;
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 0.75rem;
    }
    .figures dt {
      color: var(--p-text-muted-color);
      font-size: 0.85rem;
    }
    .figures dd {
      margin: 0;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .refund {
      border: 0;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .refund legend {
      font-weight: 600;
      margin-bottom: 0.25rem;
    }
    .option {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .hint {
      color: var(--p-text-muted-color);
      margin-left: 1.75rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class LayawayCancelDialogComponent {
  private readonly layaways = inject(LayawayService);
  private readonly api = inject(PosApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly sale = input<Sale | null>(null);
  /** The layaway was cancelled. */
  readonly cancelled = output<Sale>();
  /** The layaway changed meanwhile (412): the page reads it again. */
  readonly changed = output<string>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly maxReason = MAX_REASON;
  protected readonly refund = signal<'CASH' | 'STORE_CREDIT'>('CASH');
  protected readonly reason = signal('');
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly methods = signal<PosPaymentMethod[]>([]);

  protected readonly storeCredit = computed(
    () => this.methods().find((m) => m.kind === 'STORE_CREDIT') ?? null,
  );
  /** What was paid with other methods than cash: a cash refund does not return it (it is refunded by hand). */
  protected readonly otherPaid = computed(() => {
    if (this.refund() !== 'CASH') return null;
    const other = (this.sale()?.payments ?? [])
      .filter((p) => p.kind !== 'CASH' && p.status === 'CAPTURED')
      .map((p) => p.amount);
    const total = sumDecimals(other);
    return other.length ? total : null;
  });

  private opening = 0;
  /**
   * A cancellation whose outcome is unknown, per layaway: reason and refund come back when the dialog is opened again
   * for the same version, so confirming again repeats the same request (same Idempotency-Key) and never refunds twice.
   */
  private readonly unresolved = new Map<
    string,
    { version: number; reason: string; refund: 'CASH' | 'STORE_CREDIT' }
  >();

  constructor() {
    effect(() => {
      const visible = this.visible();
      const id = this.sale()?.id;
      untracked(() => {
        if (visible && id) void this.open();
      });
    });
  }

  private async open(): Promise<void> {
    const opening = ++this.opening;
    const s = this.sale();
    const pending = s ? this.unresolved.get(s.id) : undefined;
    const resume = s && pending?.version === s.version ? pending : null;
    this.error.set(resume ? this.i18n.translate('pos.layawayCancel.unresolved') : null);
    this.reason.set(resume?.reason ?? '');
    this.refund.set(resume?.refund ?? 'CASH');
    this.methods.set([]); // the previous list is not offered while this one loads
    const methods = await firstValueFrom(this.api.paymentMethods(this.auth.branchId())).catch(
      () => [],
    );
    if (opening === this.opening) this.methods.set(methods);
  }

  protected async confirm(): Promise<void> {
    const s = this.sale();
    const reason = this.reason().trim();
    if (!s || !reason || this.submitting()) return;
    const credit = this.refund() === 'STORE_CREDIT' ? this.storeCredit() : null;
    // Store credit was chosen but its method is gone: never fall back to a cash refund (what an omitted method means).
    if (this.refund() === 'STORE_CREDIT' && !credit) {
      this.refund.set('CASH');
      this.error.set(this.i18n.translate('pos.layawayCancel.creditUnavailable'));
      return;
    }
    this.submitting.set(true);
    this.error.set(null);
    const refund = this.refund();
    try {
      const done = await this.layaways.cancel(s, {
        reason,
        ...(credit ? { refund_method_id: credit.id } : {}),
      });
      this.unresolved.delete(s.id);
      this.visible.set(false);
      this.cancelled.emit(done);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
      if (isOutcomeUnknown(e)) {
        // The values as sent come back (even if edited while waiting), so a new confirmation is the same request.
        this.reason.set(reason);
        this.refund.set(refund);
        this.unresolved.set(s.id, { version: s.version, reason, refund });
      } else {
        this.unresolved.delete(s.id);
      }
      // A conflict or an unknown outcome: the page reads the layaway back (it may already be cancelled).
      if (isVersionConflict(e) || isOutcomeUnknown(e)) this.changed.emit(s.id);
    } finally {
      this.submitting.set(false);
    }
  }
}
