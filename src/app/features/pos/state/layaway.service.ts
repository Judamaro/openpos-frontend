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
 * Cancelling needs `sales.layaway.cancel`; without it the 403 is solved with a supervisor override.
 */
@Injectable({ providedIn: 'root' })
export class LayawayService {
  private readonly sales = inject(SalesApi);
  private readonly overrides = inject(OverrideService);

  private readonly payAttempt = new Keyed();
  private readonly cancelAttempt = new Keyed();

  /** `POST /sales/{id}/payments`: the sale comes back PARTIALLY_PAID, or COMPLETED when the balance is reached. */
  async pay(sale: Sale, payments: PaymentRequest[]): Promise<Sale> {
    const key = this.payAttempt.key(`${sale.id}:${sale.version}:${JSON.stringify(payments)}`);
    try {
      const done = await firstValueFrom(
        this.sales.addLayawayPayments(sale.id, sale.version, payments, key),
      );
      this.payAttempt.reset();
      return done;
    } catch (e) {
      this.payAttempt.failed(e);
      throw e;
    }
  }

  /** `POST /sales/{id}/cancel-layaway`: releases the reservation and refunds what was paid (cash or store credit). */
  async cancel(sale: Sale, body: CancelLayawayRequest): Promise<Sale> {
    const key = this.cancelAttempt.key(`${sale.id}:${sale.version}:${JSON.stringify(body)}`);
    try {
      const done = await firstValueFrom(
        this.overrides.run(
          (overrideToken) =>
            this.sales.cancelLayaway(sale.id, sale.version, body, key, { overrideToken }),
          { permission: 'sales.layaway.cancel', context: { sale_id: sale.id } },
        ),
      );
      this.cancelAttempt.reset();
      return done;
    } catch (e) {
      this.cancelAttempt.failed(e);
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

  reset(): void {
    this.attempt.reset();
    this.fingerprint = '';
  }

  failed(e: unknown): void {
    this.attempt.failed(e);
  }
}
