// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { SessionService } from '@core/auth/session.service';
import { OverrideService } from '@core/override/override.service';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { CashSession } from '@shared/cash/cash-session.models';
import { CurrentCashSessionStore } from '@shared/cash/current-cash-session.store';
import { SessionHolderActionsComponent } from '@shared/cash/session-holder-actions.component';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { BranchSelectComponent } from '@shared/ui/branch-select/branch-select.component';
import { ConfirmService } from '@shared/ui/confirm.service';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { SubmitAttempt } from '@shared/util/submit-attempt';
import { ClosingPanelComponent } from '../components/closing-panel.component';
import { MovementDialogComponent } from '../components/movement-dialog.component';
import { OpenSessionDialogComponent } from '../components/open-session-dialog.component';
import { CashApi } from '../data/cash.api';
import {
  CashMovement,
  Denomination,
  MovementType,
  PaymentMethod,
  RegisterOption,
} from '../data/models';

const LAST_CLOSED_KEY = 'openpos.cash.lastClosed';

/** CAJ-01/02/04: state of the cash session of the register, open it, move cash in/out, close it. */
@Component({
  selector: 'app-cash-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    SelectModule,
    TableModule,
    DateTzPipe,
    MoneyPipe,
    BranchSelectComponent,
    EmptyStateComponent,
    SessionHolderActionsComponent,
    PageHeaderComponent,
    StatusTagComponent,
    ClosingPanelComponent,
    MovementDialogComponent,
    OpenSessionDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header [title]="'cash.title' | transloco" [subtitle]="'cash.subtitle' | transloco">
      <app-branch-select />
      <p-button
        icon="pi pi-refresh"
        severity="secondary"
        [outlined]="true"
        [loading]="store.loading()"
        [ariaLabel]="'cash.refresh' | transloco"
        data-testid="cash-refresh"
        (onClick)="reload()"
      />
    </app-page-header>

    @if (!store.registerId()) {
      @if (canChooseRegister()) {
        <section class="panel choose" data-testid="cash-choose-register">
          <p>{{ 'cash.noRegister.admin' | transloco }}</p>
          <p-select
            [options]="registers()"
            optionLabel="name"
            optionValue="id"
            [ngModel]="null"
            (ngModelChange)="chooseRegister($event)"
            [placeholder]="'cash.noRegister.choose' | transloco"
            [ariaLabel]="'cash.noRegister.choose' | transloco"
            appendTo="body"
            data-testid="cash-register-select"
          />
        </section>
      } @else {
        <app-empty-state
          icon="pi-desktop"
          [title]="'cash.noRegister.title' | transloco"
          [description]="'cash.noRegister.description' | transloco"
        />
      }
    } @else if (store.takenByOther()) {
      <app-empty-state
        icon="pi-users"
        [title]="'cash.takenByOther.title' | transloco"
        [description]="'cash.takenByOther.description' | transloco"
      >
        <p-button
          icon="pi pi-sign-in"
          [label]="'cash.takenByOther.cta' | transloco"
          (onClick)="switchUser()"
          data-testid="cash-switch-user"
        />
        <app-session-holder-actions action="release" [outlined]="true" />
      </app-empty-state>
    } @else if (store.error()) {
      <p-message severity="error" data-testid="cash-load-error">{{ loadError() }}</p-message>
      <p-button [label]="'cash.retry' | transloco" (onClick)="reload()" />
    } @else if (!store.loaded()) {
      <p>{{ 'common.loading' | transloco }}</p>
    } @else {
      @if (store.fromTerminal() === false && canChooseRegister()) {
        <div class="toolbar">
          <p-select
            [options]="registers()"
            optionLabel="name"
            optionValue="id"
            [ngModel]="store.registerId()"
            (ngModelChange)="chooseRegister($event)"
            [ariaLabel]="'cash.noRegister.choose' | transloco"
            appendTo="body"
            data-testid="cash-register-select"
          />
        </div>
      }

      @if (store.session(); as s) {
        <section class="panel head" data-testid="cash-session">
          <div class="who">
            <app-status-tag
              [status]="s.status"
              [label]="'cash.status.' + s.status | transloco"
              data-testid="cash-status"
            />
            <strong>{{ 'cash.session.number' | transloco: { n: s.number } }}</strong>
            <span class="muted">
              {{ 'cash.session.openedBy' | transloco }} {{ s.opened_by_name ?? '—' }} ·
              {{ s.opened_at | dateTz }}
            </span>
            @if (store.released()) {
              <span class="muted" data-testid="cash-released">{{
                'cash.released.badge' | transloco
              }}</span>
            } @else if (s.holder_id && s.holder_id !== s.opened_by) {
              <span class="muted" data-testid="cash-holder">
                {{ 'cash.session.heldBy' | transloco }} {{ s.holder_name ?? '—' }}
              </span>
            }
          </div>
          <div class="row-actions">
            @if (store.released()) {
              <app-session-holder-actions action="claim" />
            } @else if (s.status === 'OPEN' && canRelease()) {
              <app-session-holder-actions action="release" [outlined]="true" />
            }
            @if (s.status === 'OPEN' && canMove()) {
              <p-button
                icon="pi pi-arrow-up"
                severity="secondary"
                [outlined]="true"
                [label]="'cash.movements.withdrawal' | transloco"
                data-testid="movement-new-out"
                (onClick)="newMovement('OUT')"
              />
              <p-button
                icon="pi pi-arrow-down"
                severity="secondary"
                [outlined]="true"
                [label]="'cash.movements.deposit' | transloco"
                data-testid="movement-new-in"
                (onClick)="newMovement('IN')"
              />
            }
            @if (s.status === 'OPEN' && canClose() && !showClosing()) {
              <p-button
                icon="pi pi-lock"
                severity="warn"
                [label]="'cash.closing.open' | transloco"
                data-testid="cash-close"
                (onClick)="showClosing.set(true)"
              />
            }
          </div>
        </section>

        @if (s.status === 'CLOSING') {
          <p-message severity="warn" data-testid="cash-closing-banner">{{
            'cash.closing.banner' | transloco
          }}</p-message>
        }

        <section class="cards" data-testid="cash-summary">
          <div class="card panel">
            <span class="muted">{{ 'cash.summary.openingFloat' | transloco }}</span>
            <strong data-testid="summary-opening">{{ s.opening_float | money }}</strong>
          </div>
          @if (s.summary; as sm) {
            <div class="card panel">
              <span class="muted">{{ 'cash.summary.cashSales' | transloco }}</span>
              <strong>{{ sm.cash_sales | money }}</strong>
            </div>
            <div class="card panel">
              <span class="muted">{{ 'cash.summary.movementsIn' | transloco }}</span>
              <strong>{{ sm.movements_in | money }}</strong>
            </div>
            <div class="card panel">
              <span class="muted">{{ 'cash.summary.movementsOut' | transloco }}</span>
              <strong data-testid="summary-out">{{ sm.movements_out | money }}</strong>
            </div>
            <div class="card panel">
              <span class="muted">{{ 'cash.summary.refunds' | transloco }}</span>
              <strong>{{ sm.cash_refunds | money }}</strong>
            </div>
            <div class="card panel accent">
              <span class="muted">{{ 'cash.summary.expected' | transloco }}</span>
              <strong data-testid="summary-expected">{{ sm.expected_cash | money }}</strong>
            </div>
          } @else if (s.expected_hidden) {
            <p-message severity="info" data-testid="summary-blind">{{
              'cash.summary.blind' | transloco
            }}</p-message>
          }
        </section>
        @if (s.opening_note) {
          <p class="muted">{{ 'cash.session.openingNote' | transloco }}: {{ s.opening_note }}</p>
        }

        @if (s.status === 'CLOSING' || (showClosing() && canClose())) {
          <app-closing-panel
            [session]="s"
            [denominations]="denominations()"
            [methods]="methods()"
            (changed)="onClosingChanged($event)"
            (closed)="onClosed($event)"
          />
        }

        <h2 class="section">{{ 'cash.movements.title' | transloco }}</h2>
        <div class="panel">
          <p-table [value]="movements()" dataKey="id" styleClass="stack-table">
            <ng-template #header>
              <tr>
                <th>#</th>
                <th>{{ 'cash.movements.type' | transloco }}</th>
                <th>{{ 'cash.movements.reason' | transloco }}</th>
                <th class="num">{{ 'cash.movements.amount' | transloco }}</th>
                <th>{{ 'cash.movements.when' | transloco }}</th>
                <th></th>
              </tr>
            </ng-template>
            <ng-template #body let-m>
              <tr [attr.data-testid]="'movement-row-' + m.number" [class.reversed]="m.reversed">
                <td [attr.data-label]="'#'">{{ m.number }}</td>
                <td [attr.data-label]="'cash.movements.type' | transloco">
                  {{ 'cash.movements.' + m.type | transloco }}
                  @if (m.reverses_id) {
                    <small class="muted">({{ 'cash.movements.reversal' | transloco }})</small>
                  }
                  @if (m.reversed) {
                    <small class="muted" data-testid="movement-reversed-tag">
                      ({{ 'cash.movements.reversed' | transloco }})
                    </small>
                  }
                </td>
                <td [attr.data-label]="'cash.movements.reason' | transloco">
                  {{ reasonLabel(m.reason_code) }}
                  @if (m.note) {
                    <small class="muted"> · {{ m.note }}</small>
                  }
                </td>
                <td class="num" [attr.data-label]="'cash.movements.amount' | transloco">
                  {{ m.type === 'OUT' ? '-' : '+' }}{{ m.amount | money }}
                </td>
                <td [attr.data-label]="'cash.movements.when' | transloco">
                  {{ m.created_at | dateTz: 'time' }}
                </td>
                <td>
                  @if (canReverse(m)) {
                    <p-button
                      icon="pi pi-undo"
                      severity="danger"
                      [text]="true"
                      [label]="'cash.movements.reverse' | transloco"
                      [attr.data-testid]="'movement-reverse-' + m.number"
                      (onClick)="reverse(m)"
                    />
                  }
                </td>
              </tr>
            </ng-template>
            <ng-template #emptymessage>
              <tr>
                <td colspan="6" class="muted" data-testid="movements-empty">
                  {{ 'cash.movements.empty' | transloco }}
                </td>
              </tr>
            </ng-template>
          </p-table>
        </div>

        <app-movement-dialog
          [(visible)]="movementOpen"
          [sessionId]="s.id"
          [initialType]="movementType()"
          (recorded)="onMovementRecorded()"
        />
      } @else {
        <app-empty-state
          icon="pi-wallet"
          [title]="'cash.none.title' | transloco"
          [description]="'cash.none.description' | transloco"
        >
          <div class="cta">
            @if (canOpen()) {
              <p-button
                icon="pi pi-lock-open"
                [label]="'cash.open.cta' | transloco"
                data-testid="cash-open"
                (onClick)="openDialog.set(true)"
              />
            }
            @if (lastClosedId(); as last) {
              <p-button
                [routerLink]="['/cash/sessions', last, 'z-report']"
                severity="secondary"
                [outlined]="true"
                icon="pi pi-file"
                [label]="'cash.none.lastZ' | transloco"
                data-testid="cash-last-z"
              />
            }
          </div>
        </app-empty-state>
        <app-open-session-dialog
          [(visible)]="openDialog"
          [registerId]="store.registerId()!"
          [suggestedFloat]="store.suggestedFloat()"
          [denominations]="denominations()"
          (opened)="onOpened($event)"
          (alreadyOpen)="reload()"
        />
      }
    }
  `,
  styles: `
    .head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .who {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem 0.75rem;
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
      gap: 0.75rem;
      margin-bottom: 1rem;
    }
    .card {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .card strong {
      font-size: 1.25rem;
      font-variant-numeric: tabular-nums;
    }
    .accent {
      border-color: var(--p-primary-color);
    }
    .section {
      font-size: 1.15rem;
      margin: 1.5rem 0 0.5rem;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .reversed td {
      text-decoration: line-through;
      color: var(--p-text-muted-color);
    }
    .reversed td:last-child {
      text-decoration: none;
    }
    app-closing-panel {
      display: block;
      margin-bottom: 1rem;
    }
    .cta {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.5rem;
    }
    .choose {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      max-width: 28rem;
    }
  `,
})
export class CashPage implements OnInit {
  protected readonly store = inject(CurrentCashSessionStore);
  private readonly api = inject(CashApi);
  private readonly auth = inject(AuthStore);
  private readonly scope = inject(BranchScope);
  private readonly settings = inject(BusinessSettingsStore);
  private readonly overrides = inject(OverrideService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(MessageService);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly session = inject(SessionService);

  protected readonly registers = signal<RegisterOption[]>([]);
  protected readonly movements = signal<CashMovement[]>([]);
  protected readonly denominations = signal<Denomination[]>([]);
  protected readonly methods = signal<PaymentMethod[]>([]);
  protected readonly openDialog = signal(false);
  protected readonly movementOpen = signal(false);
  protected readonly movementType = signal<MovementType>('OUT');
  protected readonly showClosing = signal(false);
  protected readonly lastClosedId = signal<string | null>(readLastClosed());
  private readonly reverseAttempts = new Map<string, SubmitAttempt>();

  protected readonly canOpen = computed(() => this.auth.hasPermission('cash.session.open'));
  protected readonly canClose = computed(() => this.auth.hasPermission('cash.session.close'));
  /** Releasing is offered to whoever holds the permission, and on a session of someone else (an admin's PIN authorizes it). */
  protected readonly canRelease = computed(
    () => this.auth.hasPermission('cash.session.release') || this.store.openedByOther(),
  );
  protected readonly canMove = computed(() => this.auth.hasPermission('cash.movement.create'));
  protected readonly canChooseRegister = computed(
    () => !this.store.fromTerminal() && this.auth.hasPermission('settings.branches.manage'),
  );
  /** Signs out and opens the PIN screen, to continue as the cashier of the open session (or a supervisor). */
  protected switchUser(): Promise<void> {
    return this.session.switchCashier();
  }

  protected readonly loadError = computed(() => apiErrorMessage(this.i18n, this.store.error()));

  constructor() {
    // Admins without a paired terminal: registers of the selected branch.
    effect(() => {
      const branch = this.scope.branchId();
      if (!this.canChooseRegister()) return;
      untracked(() => void this.loadRegisters(branch));
    });
    // Movements follow the session.
    effect(() => {
      const s = this.store.session();
      if (!s) {
        this.movements.set([]);
        return;
      }
      untracked(() => void this.loadMovements(s.id));
    });
    // The non-cash methods are only needed while closing.
    effect(() => {
      const s = this.store.session();
      if (s && (s.status === 'CLOSING' || this.showClosing())) {
        untracked(() => void this.loadMethods(s.branch_id));
      }
    });
  }

  ngOnInit(): void {
    this.scope.ensureLoaded();
    void this.store.refresh();
    firstValueFrom(this.api.denominations(this.settings.currency()))
      .then((d) => this.denominations.set(d))
      .catch(() => undefined);
  }

  protected reload(): void {
    void this.store.refresh();
  }

  protected chooseRegister(id: string | null): void {
    if (!id) return;
    this.store.choose(id);
    void this.store.refresh();
  }

  protected reasonLabel(code: string): string {
    const key = `cash.reasons.${code}`;
    const t = this.i18n.translate(key);
    return t === key ? code : t;
  }

  protected canReverse(m: CashMovement): boolean {
    return (
      this.canMove() &&
      this.store.status() === 'OPEN' &&
      !m.reversed &&
      !m.reverses_id &&
      !m.is_automatic
    );
  }

  protected newMovement(type: MovementType): void {
    this.movementType.set(type);
    this.movementOpen.set(true);
  }

  protected onMovementRecorded(): void {
    this.toast.add({
      severity: 'success',
      summary: this.i18n.translate('cash.movements.saved'),
      life: 3000,
    });
    void this.store.refresh();
  }

  protected onOpened(s: CashSession): void {
    this.store.set(s);
    this.toast.add({
      severity: 'success',
      summary: this.i18n.translate('cash.open.opened'),
      life: 3000,
    });
  }

  protected onClosingChanged(s: CashSession | null): void {
    if (s) this.store.set(s);
    else void this.store.refresh();
    if (s?.status === 'OPEN') this.showClosing.set(false);
  }

  protected onClosed(s: CashSession): void {
    try {
      localStorage.setItem(LAST_CLOSED_KEY, s.id);
    } catch {
      /* ignore */
    }
    this.showClosing.set(false);
    this.store.set(null);
    void this.router.navigate(['/cash/sessions', s.id, 'z-report']);
  }

  protected async reverse(m: CashMovement): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('cash.movements.reverseConfirm', { n: m.number }),
      danger: true,
    });
    if (!ok) return;
    const attempt = this.reverseAttempts.get(m.id) ?? new SubmitAttempt();
    this.reverseAttempts.set(m.id, attempt);
    const { key } = attempt.get();
    try {
      await firstValueFrom(
        this.overrides.run((token) => this.api.reverseMovement(m.id, null, key, token), {
          permission: 'cash.movement.approve',
          context: { movement_id: m.id },
        }),
      );
      attempt.reset();
      this.reverseAttempts.delete(m.id);
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('cash.movements.reversedOk'),
        life: 3000,
      });
      void this.store.refresh();
    } catch (e) {
      attempt.failed(e);
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
      void this.store.refresh();
    }
  }

  private async loadRegisters(branchId: string | null): Promise<void> {
    try {
      const rs = await firstValueFrom(this.api.registers(branchId));
      this.registers.set(rs.filter((r) => r.status === 'ACTIVE'));
    } catch {
      this.registers.set([]);
    }
  }

  private async loadMovements(sessionId: string): Promise<void> {
    try {
      this.movements.set(await firstValueFrom(this.api.movements(sessionId)));
    } catch {
      this.movements.set([]);
    }
  }

  private async loadMethods(branchId: string): Promise<void> {
    if (this.methods().length) return;
    try {
      const ms = await firstValueFrom(this.api.paymentMethods(branchId));
      this.methods.set(ms.filter((m) => m.kind !== 'CASH'));
    } catch {
      this.methods.set([]);
    }
  }
}

function readLastClosed(): string | null {
  try {
    return localStorage.getItem(LAST_CLOSED_KEY);
  } catch {
    return null;
  }
}
