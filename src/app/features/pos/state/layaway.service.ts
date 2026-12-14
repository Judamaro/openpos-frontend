// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { OverrideService } from '@core/override/override.service';
import { CancelLayawayRequest, PaymentRequest, Sale } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { SubmitAttempt } from '@shared/util/submit-attempt';

/**
 * PAG-03: payments on a layaway and its cancellation, at any register of its branch. Both take If-Match (the version
 * the cashier saw) and an Idempotency-Key that is kept while the outcome is unknown (network failure, 5xx) and renewed
 * after a definite answer or when the request changes, like `PosStore.complete`.
 *
 * The attempts are kept per layaway, so working on another one never drops the key of an unresolved attempt.
 *
 * Cancelling needs `sales.layaway.cancel`; without it the 403 is solved with a supervisor override.
 */
@Injectable({ providedIn: 'root' })
export class LayawayService {
  private readonly sales = inject(SalesApi);
  private readonly overrides = inject(OverrideService);

  private readonly payAttempts = new Map<string, Keyed>();
  private readonly cancelAttempts = new Map<string, Keyed>();

  private attempt(map: Map<string, Keyed>, saleId: string): Keyed {
    let k = map.get(saleId);
    if (!k) map.set(saleId, (k = new Keyed()));
    return k;
  }

  /** `POST /sales/{id}/payments`: the sale comes back PARTIALLY_PAID, or COMPLETED when the balance is reached. */
  async pay(sale: Sale, payments: PaymentRequest[]): Promise<Sale> {
    const attempt = this.attempt(this.payAttempts, sale.id);
    const key = attempt.key(`${sale.id}:${sale.version}:${JSON.stringify(payments)}`);
    try {
      const done = await firstValueFrom(
        this.sales.addLayawayPayments(sale.id, sale.version, payments, key),
      );
      this.payAttempts.delete(sale.id);
      return done;
    } catch (e) {
      attempt.failed(e);
      throw e;
    }
  }

  /** `POST /sales/{id}/cancel-layaway`: releases the reservation and refunds what was paid (cash or store credit). */
  async cancel(sale: Sale, body: CancelLayawayRequest): Promise<Sale> {
    const attempt = this.attempt(this.cancelAttempts, sale.id);
    const key = attempt.key(`${sale.id}:${sale.version}:${JSON.stringify(body)}`);
    try {
      const done = await firstValueFrom(
        this.overrides.run(
          (overrideToken) =>
            this.sales.cancelLayaway(sale.id, sale.version, body, key, { overrideToken }),
          { permission: 'sales.layaway.cancel', context: { sale_id: sale.id } },
        ),
      );
      this.cancelAttempts.delete(sale.id);
      return done;
    } catch (e) {
      attempt.failed(e);
      throw e;
    }
  }
}

/** A `SubmitAttempt` renewed when the request it was taken for changes. */
class Keyed {
  private readonly attempt = new SubmitAttempt();
  private fingerprint = '';

  key(fingerprint: string): string {
    if (fingerprint !== this.fingerprint) {
      this.attempt.reset();
      this.fingerprint = fingerprint;
    }
    return this.attempt.get().key;
  }

  failed(e: unknown): void {
    this.attempt.failed(e);
  }
}
