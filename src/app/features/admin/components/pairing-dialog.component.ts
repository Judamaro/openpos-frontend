// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  model,
  signal,
  untracked,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { copyText } from '@shared/util/clipboard';
import { BranchesApi } from '../data/branches.api';
import { PairingCode, Register } from '../data/models';
import { formatCountdown, remainingSeconds } from '../data/pairing';

/** "Generate pairing code" (CFG-04): 8-character code valid 10 minutes, with a live countdown. */
@Component({
  selector: 'app-pairing-dialog',
  imports: [TranslocoPipe, ButtonModule, DialogModule, MessageModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="'admin.branches.pairing.title' | transloco"
      [style]="{ width: '32rem' }"
      [breakpoints]="breakpoints"
    >
      @if (register(); as r) {
        <p class="for">
          {{ r.name }} <code>{{ r.code }}</code>
        </p>
      }
      @if (error()) {
        <p-message severity="error">{{ error() }}</p-message>
      }
      @if (code(); as c) {
        <div class="code-box" [class.expired]="expired()">
          <div class="code" data-testid="pairing-code" aria-live="polite">{{ c.code }}</div>
          <div class="countdown" data-testid="pairing-countdown">
            @if (expired()) {
              {{ 'admin.branches.pairing.expired' | transloco }}
            } @else {
              {{ 'admin.branches.pairing.expiresIn' | transloco }}
              <strong>{{ label() }}</strong>
            }
          </div>
        </div>
        <ol class="steps">
          <li>{{ 'admin.branches.pairing.step1' | transloco }}</li>
          <li>
            {{ 'admin.branches.pairing.step2' | transloco }}
            <code>{{ pairUrl }}</code>
          </li>
          <li>{{ 'admin.branches.pairing.step3' | transloco }}</li>
        </ol>
      }
      <ng-template #footer>
        @if (code() && !expired()) {
          <p-button
            type="button"
            icon="pi pi-copy"
            severity="secondary"
            [outlined]="true"
            [label]="'common.copy' | transloco"
            (onClick)="copy()"
          />
        }
        <p-button
          type="button"
          icon="pi pi-refresh"
          [label]="'admin.branches.pairing.regenerate' | transloco"
          [loading]="busy()"
          (onClick)="generate()"
        />
      </ng-template>
    </p-dialog>
  `,
  styles: `
    .for {
      margin-top: 0;
      color: var(--p-text-muted-color);
    }
    .code-box {
      text-align: center;
      padding: 1rem;
      border: 1px dashed var(--p-primary-color);
      border-radius: var(--p-content-border-radius);
    }
    .code-box.expired {
      opacity: 0.5;
      border-color: var(--p-content-border-color);
    }
    .code {
      font-family: ui-monospace, monospace;
      font-size: clamp(2rem, 9vw, 3rem);
      font-weight: 700;
      letter-spacing: 0.2em;
    }
    .countdown {
      margin-top: 0.5rem;
      color: var(--p-text-muted-color);
    }
    .steps {
      padding-left: 1.25rem;
      line-height: 1.6;
    }
  `,
})
export class PairingDialogComponent {
  private readonly api = inject(BranchesApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  readonly visible = model(false);
  readonly register = input<Register | null>(null);

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly pairUrl = `${globalThis.location?.origin ?? ''}/auth/pair`;
  protected readonly code = signal<PairingCode | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly now = signal(Date.now());
  protected readonly remaining = computed(() => {
    const c = this.code();
    return c ? remainingSeconds(c.expires_at, this.now()) : 0;
  });
  protected readonly expired = computed(() => !!this.code() && this.remaining() === 0);
  protected readonly label = computed(() => formatCountdown(this.remaining()));
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Number of the latest request: only its response is applied, older ones are stale. */
  private seq = 0;
  /** Register whose code is being requested, so a second open of the same register does not ask twice. */
  private pendingFor: string | null = null;
  private readonly registerId = computed(() => this.register()?.id ?? null);

  constructor() {
    // Only `visible` and the register id drive this effect. `generate()` reads and writes `busy`, so it runs
    // untracked: otherwise every finished request re-ran the effect, which asked for a new code and restarted
    // the timer, and the countdown never moved.
    effect(() => {
      const open = this.visible() && this.registerId() !== null;
      untracked(() => {
        this.code.set(null);
        this.error.set(null);
        if (open) {
          void this.generate();
          this.startTimer();
        } else {
          this.discardPending();
          this.stopTimer();
        }
      });
    });
    this.destroyRef.onDestroy(() => this.stopTimer());
  }

  private startTimer(): void {
    this.stopTimer();
    this.timer = setInterval(() => this.now.set(Date.now()), 1000);
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private discardPending(): void {
    this.seq++;
    this.pendingFor = null;
    this.busy.set(false);
  }

  protected async generate(): Promise<void> {
    const r = this.register();
    if (!r || this.pendingFor === r.id) return;
    const seq = ++this.seq;
    this.pendingFor = r.id;
    this.busy.set(true);
    this.error.set(null);
    try {
      const code = await firstValueFrom(this.api.createPairingCode(r.id));
      if (seq !== this.seq) return; // the dialog closed or moved to another register meanwhile
      this.code.set(code);
      this.now.set(Date.now());
    } catch (e) {
      if (seq === this.seq) this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      if (seq === this.seq) {
        this.pendingFor = null;
        this.busy.set(false);
      }
    }
  }

  protected async copy(): Promise<void> {
    const c = this.code();
    if (c && (await copyText(c.code)))
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('common.copied'),
        life: 2000,
      });
  }
}
