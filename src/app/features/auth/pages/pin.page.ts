// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  DestroyRef,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AvatarModule } from 'primeng/avatar';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { isApiError } from '@core/api/problem';
import { Cashier } from '@core/auth/auth.models';
import { SessionService } from '@core/auth/session.service';
import { TerminalStore } from '@core/terminal/terminal.store';
import { PinKeypadComponent } from '../components/pin-keypad.component';

const DEFAULT_LOCK_SECONDS = 60;

/** Quick sign-in on a paired terminal: pick a cashier, type the PIN (CFG-03). */
@Component({
  selector: 'app-pin-page',
  imports: [
    RouterLink,
    TranslocoPipe,
    AvatarModule,
    ButtonModule,
    MessageModule,
    PinKeypadComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (selected(); as user) {
      <div class="who">
        <p-avatar [label]="initials(user)" shape="circle" size="large" />
        <div class="who__name">{{ user.full_name }}</div>
        <p-button
          icon="pi pi-users"
          [text]="true"
          severity="secondary"
          [rounded]="true"
          [ariaLabel]="'auth.pin.changeUser' | transloco"
          (onClick)="back()"
        />
      </div>
      @if (lockLeft() > 0) {
        <p-message severity="warn" data-testid="pin-locked">
          {{ 'auth.pin.locked' | transloco: { seconds: lockLeft() } }}
        </p-message>
      } @else {
        <p class="hint">{{ 'auth.pin.enterPin' | transloco }}</p>
      }
      @if (error()) {
        <p-message severity="error" data-testid="pin-error">{{ error()! }}</p-message>
      }
      <app-pin-keypad
        [(value)]="pin"
        [disabled]="busy() || lockLeft() > 0 || !!blocked()"
        (submitted)="submit(user)"
      />
    } @else {
      <h1 class="auth-title">{{ 'auth.pin.title' | transloco }}</h1>
      @if (loading()) {
        <p class="hint">{{ 'common.loading' | transloco }}</p>
      } @else if (error()) {
        <p-message severity="error" data-testid="pin-error">{{ error()! }}</p-message>
      } @else {
        <p class="hint">{{ 'auth.pin.pickUser' | transloco }}</p>
        <div class="grid" role="group" [attr.aria-label]="'auth.pin.title' | transloco">
          @for (c of cashiers(); track c.id) {
            <button type="button" class="card" (click)="select(c)">
              <p-avatar [label]="initials(c)" shape="circle" size="large" />
              <span class="card__name">{{ c.full_name }}</span>
            </button>
          } @empty {
            <p class="hint">{{ 'auth.pin.noCashiers' | transloco }}</p>
          }
        </div>
      }
    }
    <nav class="auth-links">
      <a routerLink="/auth/login" [queryParams]="returnQuery()" data-testid="to-password">{{
        'auth.pin.usePassword' | transloco
      }}</a>
    </nav>
  `,
  styles: `
    .who {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      margin-bottom: 0.75rem;
    }
    .who__name {
      flex: 1;
      font-weight: 600;
      font-size: 1.1rem;
    }
    .hint {
      color: var(--p-text-muted-color);
      margin: 0 0 0.75rem;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
      gap: 0.75rem;
      margin-bottom: 0.5rem;
    }
    .card {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.5rem;
      padding: 0.9rem 0.5rem;
      background: var(--p-content-background);
      color: var(--p-text-color);
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      cursor: pointer;
    }
    .card:hover,
    .card:focus-visible {
      border-color: var(--p-primary-color);
    }
    .card__name {
      text-align: center;
      word-break: break-word;
    }
    app-pin-keypad {
      margin-top: 0.75rem;
    }
  `,
})
export class PinPage implements OnInit {
  private readonly session = inject(SessionService);
  private readonly terminal = inject(TerminalStore);
  private readonly route = inject(ActivatedRoute);
  private readonly i18n = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly cashiers = signal<Cashier[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Set when the terminal cannot do PIN login anymore (not allowed / revoked). */
  protected readonly blocked = signal(false);
  protected readonly lockLeft = signal(0);
  protected readonly pin = signal('');
  private readonly selectedId = signal<string | null>(null);
  protected readonly selected = computed(
    () => this.cashiers().find((c) => c.id === this.selectedId()) ?? null,
  );
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    this.destroyRef.onDestroy(() => clearInterval(this.timer));
  }

  ngOnInit(): void {
    const preselect = this.route.snapshot.queryParamMap.get('user');
    this.session.cashiers().subscribe({
      next: (list) => {
        this.cashiers.set(list);
        this.loading.set(false);
        const pre = preselect ?? null;
        if (pre && list.some((c) => c.id === pre)) this.selectedId.set(pre);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        // An unknown/revoked device token cannot list cashiers: this browser is no longer a terminal.
        if (isApiError(e) && (e.status === 401 || e.status === 403)) {
          this.terminal.clear();
          this.error.set(this.i18n.translate('auth.pin.notAllowed'));
        } else {
          this.error.set(this.i18n.translate('errors.network.detail'));
        }
      },
    });
  }

  protected returnQuery() {
    const r = this.route.snapshot.queryParamMap.get('returnUrl');
    return r ? { returnUrl: r } : {};
  }

  protected initials(c: Cashier): string {
    return c.full_name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('');
  }

  protected select(c: Cashier): void {
    this.selectedId.set(c.id);
    this.pin.set('');
    this.error.set(null);
  }

  protected back(): void {
    this.selectedId.set(null);
    this.pin.set('');
    this.error.set(null);
  }

  protected submit(user: Cashier): void {
    const pin = this.pin();
    if (this.busy() || this.lockLeft() > 0 || !/^\d{4,6}$/.test(pin)) return;
    this.busy.set(true);
    this.error.set(null);
    this.session.pinLogin(user.id, pin).subscribe({
      next: (t) =>
        void this.session.navigateAfterLogin(t, this.route.snapshot.queryParamMap.get('returnUrl')),
      error: (e: unknown) => {
        this.busy.set(false);
        this.pin.set('');
        this.onError(e);
      },
    });
  }

  private onError(e: unknown): void {
    if (!isApiError(e)) {
      this.error.set(this.i18n.translate('errors.generic.title'));
      return;
    }
    switch (e.code) {
      case 'PIN_LOCKED_ON_TERMINAL':
        this.startLock(e.retryAfter ?? DEFAULT_LOCK_SECONDS);
        this.error.set(this.i18n.translate('auth.pin.lockedUseWord'));
        break;
      case 'PIN_NOT_ALLOWED_ON_DEVICE':
        this.terminal.clear();
        this.blocked.set(true);
        this.error.set(this.i18n.translate('auth.pin.notAllowed'));
        break;
      case 'INVALID_CREDENTIALS':
      case 'ACCOUNT_LOCKED':
        this.error.set(this.i18n.translate('auth.errors.invalidCredentials'));
        break;
      default:
        this.error.set(
          e.status === 0
            ? this.i18n.translate('errors.network.detail')
            : (e.problem.detail ?? this.i18n.translate('errors.generic.title')),
        );
    }
  }

  private startLock(seconds: number): void {
    clearInterval(this.timer);
    this.lockLeft.set(Math.ceil(seconds));
    this.timer = setInterval(() => {
      this.lockLeft.update((n) => Math.max(0, n - 1));
      if (this.lockLeft() === 0) clearInterval(this.timer);
    }, 1000);
  }
}
