// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { Observable, firstValueFrom, map } from 'rxjs';
import { isApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { OverrideService } from '@core/override/override.service';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { QtyPipe } from '@shared/pipes/qty.pipe';
import { CursorList } from '@shared/state/cursor-list';
import { ConfirmService } from '@shared/ui/confirm.service';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { VariantPickerComponent } from '@shared/ui/variant-picker/variant-picker.component';
import { VariantOption } from '@shared/ui/variant-picker/variant-search';
import { SubmitAttempt, isOutcomeUnknown } from '@shared/util/submit-attempt';
import { uuid7 } from '@shared/util/uuid7';
import {
  CountEntries,
  EntryWarning,
  loadCountEntries,
  normalizeCountEntries,
  recoverCountEntries,
  saveCountEntries,
  warningLabels,
} from '../data/count-entries';
import { approvalInfo } from '../data/adjustment-errors';
import { CountItem, CountMode, StockCount, StockCountLine, UncountedPolicy } from '../data/models';
import { countQuantity, isBlind, mergeCountLines } from '../data/stock-count';
import { StockCountsApi } from '../data/stock-counts.api';

/** What the next entry records: a scanned/typed code, or a product picked from the search or the table. */
type EntryTarget = { variantId: string; sku: string; name: string } | null;

/**
 * INV-04: one physical count. While OPEN, quantities are recorded by scanning or typing a code (ADD sums, SET
 * replaces), or by editing a line; then it is sent to review, reopened, posted (above the approval threshold with a
 * supervisor) or cancelled. Expected quantities and differences stay hidden while OPEN for counters that cannot approve.
 */
@Component({
  selector: 'app-stock-count-detail-page',
  imports: [
    FormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    SelectButtonModule,
    TableModule,
    ToggleSwitchModule,
    DateTzPipe,
    QtyPipe,
    PageHeaderComponent,
    StatusTagComponent,
    VariantPickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="count()?.code ?? ('inventory.counts.detail' | transloco)"
      [subtitle]="count() ? ('inventory.counts.scopes.' + count()!.scope | transloco) : ''"
    >
      <p-button
        routerLink="/inventory/counts"
        severity="secondary"
        [outlined]="true"
        icon="pi pi-arrow-left"
        [label]="'inventory.counts.back' | transloco"
      />
      @if (count(); as c) {
        @if (canAdjust() && (c.status === 'OPEN' || c.status === 'SUBMITTED')) {
          <p-button
            icon="pi pi-times"
            severity="danger"
            [outlined]="true"
            [label]="'inventory.counts.cancel' | transloco"
            [disabled]="busy() || recording()"
            data-testid="count-cancel"
            (onClick)="cancel(c)"
          />
        }
        @if (canAdjust() && c.status === 'OPEN') {
          <p-button
            icon="pi pi-send"
            [label]="'inventory.counts.submit' | transloco"
            [disabled]="busy() || recording() || needsCheck()"
            data-testid="count-submit"
            (onClick)="openSubmit()"
          />
        }
        @if (canAdjust() && c.status === 'SUBMITTED') {
          <p-button
            icon="pi pi-replay"
            severity="secondary"
            [outlined]="true"
            [label]="'inventory.counts.reopen' | transloco"
            [disabled]="busy()"
            data-testid="count-reopen"
            (onClick)="reopen(c)"
          />
          <p-button
            icon="pi pi-check"
            [label]="'inventory.counts.post' | transloco"
            [loading]="busy()"
            data-testid="count-post"
            (onClick)="post(c)"
          />
        }
      }
    </app-page-header>

    @if (loadError() || (lines.error() && !count())) {
      <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
    }
    @if (error()) {
      <p-message severity="error" data-testid="count-error">{{ error() }}</p-message>
    }

    @if (count(); as c) {
      <section class="panel summary" data-testid="count-detail">
        <dl>
          <div>
            <dt>{{ 'admin.common.statusLabel' | transloco }}</dt>
            <dd>
              <app-status-tag
                [status]="c.status"
                [label]="'inventory.counts.status.' + c.status | transloco"
              />
            </dd>
          </div>
          <div>
            <dt>{{ 'inventory.counts.date' | transloco }}</dt>
            <dd>{{ c.created_at | dateTz }}</dd>
          </div>
          @if (c.submitted_at) {
            <div>
              <dt>{{ 'inventory.counts.submittedAt' | transloco }}</dt>
              <dd>{{ c.submitted_at | dateTz }}</dd>
            </div>
          }
          @if (c.posted_at) {
            <div>
              <dt>{{ 'inventory.counts.postedAt' | transloco }}</dt>
              <dd>{{ c.posted_at | dateTz }}</dd>
            </div>
          }
          @if (c.cancelled_at) {
            <div>
              <dt>{{ 'inventory.counts.cancelledAt' | transloco }}</dt>
              <dd>{{ c.cancelled_at | dateTz }}</dd>
            </div>
          }
          <div>
            <dt>{{ 'inventory.counts.progress' | transloco }}</dt>
            <dd data-testid="count-progress">{{ c.lines_counted }} / {{ c.lines_total }}</dd>
          </div>
          @if (c.lines_with_difference !== null) {
            <div>
              <dt>{{ 'inventory.counts.withDifference' | transloco }}</dt>
              <dd>{{ c.lines_with_difference }}</dd>
            </div>
          }
          @if (c.uncounted_policy) {
            <div>
              <dt>{{ 'inventory.counts.uncounted' | transloco }}</dt>
              <dd>{{ 'inventory.counts.uncountedPolicies.' + c.uncounted_policy | transloco }}</dd>
            </div>
          }
          @if (c.note) {
            <div class="wide">
              <dt>{{ 'inventory.counts.note' | transloco }}</dt>
              <dd>{{ c.note }}</dd>
            </div>
          }
        </dl>
      </section>

      @if (editable()) {
        <section class="panel entry form-stack" data-testid="count-entry">
          <h2>{{ 'inventory.counts.record' | transloco }}</h2>
          <div class="entry-row">
            <div class="form-field grow">
              <label for="count-code">{{ 'inventory.counts.code' | transloco }}</label>
              @if (target(); as t) {
                <div class="target" data-testid="count-target">
                  <code>{{ t.sku }}</code>
                  <span>{{ t.name }}</span>
                  <p-button
                    icon="pi pi-times"
                    [text]="true"
                    severity="secondary"
                    size="small"
                    [ariaLabel]="'common.remove' | transloco"
                    (onClick)="clearTarget()"
                  />
                </div>
              } @else {
                <input
                  #code
                  pInputText
                  id="count-code"
                  autocomplete="off"
                  [placeholder]="'inventory.counts.codePlaceholder' | transloco"
                  [(ngModel)]="codeText"
                  (keydown.enter)="record()"
                  data-testid="count-code"
                />
              }
            </div>
            <div class="form-field qty">
              <label for="count-qty">{{ 'inventory.counts.quantity' | transloco }}</label>
              <input
                pInputText
                id="count-qty"
                inputmode="decimal"
                autocomplete="off"
                [(ngModel)]="quantityText"
                (keydown.enter)="record()"
                data-testid="count-qty"
              />
            </div>
            <div class="form-field">
              <span class="label">{{ 'inventory.counts.mode' | transloco }}</span>
              <p-selectbutton
                [options]="modes()"
                optionLabel="label"
                optionValue="value"
                [allowEmpty]="false"
                [ngModel]="mode()"
                (ngModelChange)="mode.set($event ?? mode())"
                [ariaLabel]="'inventory.counts.mode' | transloco"
                data-testid="count-mode"
              />
            </div>
            <p-button
              icon="pi pi-check"
              [label]="'inventory.counts.recordAction' | transloco"
              [loading]="recording()"
              data-testid="count-record"
              (onClick)="record()"
            />
          </div>
          <div class="form-field">
            <label for="count-search">{{ 'inventory.counts.search' | transloco }}</label>
            <app-variant-picker
              inputId="count-search"
              [branchId]="c.branch_id"
              (picked)="pick($event)"
            />
          </div>
          <small class="field-hint">{{
            (mode() === 'ADD' ? 'inventory.counts.modeAddHint' : 'inventory.counts.modeSetHint')
              | transloco
          }}</small>
          @if (needsCheck()) {
            <p-message severity="warn" data-testid="count-unresolved">
              <div class="checks">
                @if (entries().unresolved.length) {
                  <span>{{
                    'inventory.counts.unresolved'
                      | transloco: { items: labels(entries().unresolved) }
                  }}</span>
                }
                @if (entries().notSent.length) {
                  <span data-testid="count-not-sent">{{
                    'inventory.counts.notSent' | transloco: { items: labels(entries().notSent) }
                  }}</span>
                }
                <p-button
                  [label]="'inventory.counts.resolved' | transloco"
                  [text]="true"
                  size="small"
                  [disabled]="lines.loading() || recording()"
                  data-testid="count-resolved"
                  (onClick)="resolveUnknown()"
                />
              </div>
            </p-message>
          }
          @if (entryError()) {
            <p-message severity="error" data-testid="count-entry-error">{{
              entryError()
            }}</p-message>
          } @else if (last(); as l) {
            <p-message severity="success" data-testid="count-last">
              {{
                'inventory.counts.recorded'
                  | transloco: { sku: l.sku, name: l.display_name, qty: (l.counted_quantity | qty) }
              }}
            </p-message>
          }
        </section>
      }

      <div class="panel">
        <div class="lines-toolbar">
          @if (blind()) {
            <small class="field-hint" data-testid="count-blind">{{
              'inventory.counts.blindHint' | transloco
            }}</small>
          } @else {
            <label class="switch-row" for="count-diff">
              <p-toggleswitch
                inputId="count-diff"
                [ngModel]="differencesOnly()"
                (ngModelChange)="onDifferences($event)"
              />
              {{ 'inventory.counts.differencesOnly' | transloco }}
            </label>
          }
        </div>
        @if (lines.error()) {
          <p-message severity="error" data-testid="count-lines-error">
            <span>{{ 'admin.common.loadError' | transloco }}</span>
            <p-button
              [label]="'inventory.counts.retry' | transloco"
              [text]="true"
              size="small"
              data-testid="count-lines-retry"
              (onClick)="lines.reset()"
            />
          </p-message>
        }
        <p-table
          [value]="lines.items()"
          dataKey="id"
          styleClass="stack-table"
          [loading]="lines.loading()"
          data-testid="count-lines"
        >
          <ng-template #header>
            <tr>
              <th>{{ 'inventory.stock.sku' | transloco }}</th>
              <th>{{ 'inventory.stock.name' | transloco }}</th>
              @if (!blind()) {
                <th class="num">{{ 'inventory.counts.expected' | transloco }}</th>
              }
              <th class="num">{{ 'inventory.counts.counted' | transloco }}</th>
              @if (!blind()) {
                <th class="num">{{ 'inventory.counts.difference' | transloco }}</th>
              }
              @if (editable()) {
                <th></th>
              }
            </tr>
          </ng-template>
          <ng-template #body let-l>
            <tr [attr.data-testid]="'count-line-' + l.sku">
              <td [attr.data-label]="'inventory.stock.sku' | transloco">
                <code>{{ l.sku }}</code>
              </td>
              <td [attr.data-label]="'inventory.stock.name' | transloco">{{ l.display_name }}</td>
              @if (!blind()) {
                <td class="num" [attr.data-label]="'inventory.counts.expected' | transloco">
                  {{ l.expected_quantity === null ? '—' : (l.expected_quantity | qty) }}
                </td>
              }
              <td class="num" [attr.data-label]="'inventory.counts.counted' | transloco">
                @if (l.counted_quantity === null) {
                  <span class="muted">{{ 'inventory.counts.notCounted' | transloco }}</span>
                } @else {
                  {{ l.counted_quantity | qty }}
                }
              </td>
              @if (!blind()) {
                <td
                  class="num"
                  [class.neg]="l.difference?.startsWith('-')"
                  [class.pos]="isPositive(l.difference)"
                  [attr.data-label]="'inventory.counts.difference' | transloco"
                >
                  {{
                    l.difference === null
                      ? '—'
                      : (isPositive(l.difference) ? '+' : '') + (l.difference | qty)
                  }}
                </td>
              }
              @if (editable()) {
                <td class="row-actions">
                  <p-button
                    icon="pi pi-pencil"
                    [text]="true"
                    severity="secondary"
                    size="small"
                    [ariaLabel]="'inventory.counts.editLine' | transloco"
                    [attr.data-testid]="'count-edit-' + l.sku"
                    (onClick)="edit(l)"
                  />
                </td>
              }
            </tr>
          </ng-template>
          <ng-template #emptymessage
            ><tr>
              <td colspan="100" class="table-empty">
                @if (lines.empty()) {
                  {{ 'inventory.counts.noLines' | transloco }}
                }
              </td>
            </tr></ng-template
          >
        </p-table>
        @if (lines.hasMore()) {
          <div class="more">
            <p-button
              severity="secondary"
              [outlined]="true"
              [label]="'common.loadMore' | transloco"
              [loading]="lines.loading()"
              (onClick)="lines.loadMore()"
            />
          </div>
        }
      </div>
    }

    <p-dialog
      [(visible)]="submitOpen"
      [modal]="true"
      [header]="'inventory.counts.submit' | transloco"
      [style]="{ width: '32rem' }"
      [breakpoints]="breakpoints"
      [closable]="!busy()"
    >
      <div class="form-stack">
        @if (reviewChanged()) {
          <p-message severity="warn" data-testid="count-review-changed">{{
            'inventory.counts.reviewChanged' | transloco
          }}</p-message>
        }
        <p>
          {{
            'inventory.counts.submitConfirm'
              | transloco
                : {
                    counted: count()?.lines_counted ?? 0,
                    total: count()?.lines_total ?? 0,
                  }
          }}
        </p>
        <div class="form-field">
          <span class="label">{{ 'inventory.counts.uncounted' | transloco }}</span>
          <p-selectbutton
            [options]="policies()"
            optionLabel="label"
            optionValue="value"
            [allowEmpty]="false"
            [ngModel]="policy()"
            (ngModelChange)="policy.set($event ?? policy())"
            [ariaLabel]="'inventory.counts.uncounted' | transloco"
            data-testid="count-policy"
          />
          <small class="field-hint">{{
            'inventory.counts.uncountedHints.' + policy() | transloco
          }}</small>
        </div>
        <div class="actions">
          <p-button
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            [disabled]="busy()"
            (onClick)="submitOpen.set(false)"
          />
          <p-button
            icon="pi pi-send"
            [label]="'inventory.counts.submit' | transloco"
            [loading]="busy()"
            data-testid="count-submit-confirm"
            (onClick)="submit()"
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
    .summary,
    .entry {
      margin-bottom: 1rem;
    }
    h2 {
      margin: 0;
      font-size: 1.125rem;
    }
    .entry-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      align-items: flex-end;
    }
    .grow {
      flex: 1 1 14rem;
      min-width: 0;
    }
    .qty {
      width: 8rem;
    }
    .label {
      font-weight: 500;
    }
    .target {
      display: flex;
      gap: 0.75rem;
      align-items: center;
      min-height: 2.5rem;
    }
    .checks {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.25rem;
    }
    .lines-toolbar {
      display: flex;
      justify-content: flex-end;
      margin-bottom: 0.75rem;
    }
    .switch-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .neg {
      color: var(--app-danger-text);
    }
    .pos {
      color: var(--app-success-text, inherit);
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    .row-actions {
      text-align: right;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 1rem;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class StockCountDetailPage implements OnInit {
  private readonly api = inject(StockCountsApi);
  private readonly auth = inject(AuthStore);
  private readonly overrides = inject(OverrideService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Route param. */
  readonly id = input.required<string>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  /** The count without its lines (they live in `lines`). */
  protected readonly count = signal<StockCount | null>(null);
  protected readonly loadError = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly differencesOnly = signal(false);
  protected readonly submitOpen = signal(false);
  protected readonly policy = signal<UncountedPolicy>('IGNORE');

  protected readonly canAdjust = computed(() => this.auth.hasPermission('inventory.adjust'));
  private readonly canApprove = computed(() => this.auth.hasPermission('inventory.count.approve'));
  protected readonly blind = computed(() => {
    const c = this.count();
    return !c || isBlind(c, this.canApprove());
  });
  protected readonly editable = computed(() => this.canAdjust() && this.count()?.status === 'OPEN');

  // --- entry -------------------------------------------------------------------------------------------------
  protected codeText = '';
  protected quantityText = '1';
  protected readonly mode = signal<CountMode>('ADD');
  protected readonly target = signal<EntryTarget>(null);
  protected readonly recording = computed(() => this.pendingRecords() > 0);
  protected readonly entryError = signal<string | null>(null);
  /** The last line recorded, as feedback for the counter. */
  protected readonly last = signal<StockCountLine | null>(null);
  private readonly pendingRecords = signal(0);
  /**
   * Entries the counter must check before review, kept per tab (see `CountEntries`): sent without an answer (they may
   * or may not be recorded, and are never retried, since an ADD would count twice) or never sent. Only the counter's
   * acknowledgment clears them; a read of the count does not.
   */
  protected readonly entries = signal<CountEntries>({ pending: [], unresolved: [], notSent: [] });
  protected readonly needsCheck = computed(
    () => this.entries().unresolved.length > 0 || this.entries().notSent.length > 0,
  );
  /** Queued entries are dropped (as not sent) once the page is left or another user signs in. */
  private gone = false;
  /** Whether the entries could be stored; when not, this page's copy is the only record. */
  private storageOk = true;
  /**
   * The ids of what this page removed (settled entries, checked warnings) while storage could not be written: storage
   * still holds them, so they are not brought back when it is merged with this page's copy.
   */
  private unsavedRemovals = {
    pending: new Set<string>(),
    unresolved: new Set<string>(),
    notSent: new Set<string>(),
  };
  /** The version whose progress the submit dialog showed; a change asks the counter to confirm again. */
  private reviewedVersion: number | null = null;
  protected readonly reviewChanged = signal(false);
  /** Lines recorded after a read started win over that read's (older) copy of them. */
  private readonly recordedLines = new Map<string, { line: StockCountLine; stamp: number }>();
  private recordStamp = 0;
  /** Records are sent one after the other, in the order they were scanned. */
  private recordTail: Promise<unknown> = Promise.resolve();
  /** The header read after the last record: a status change waits for it, so it sends the current version. */
  private headerRefresh: Promise<void> = Promise.resolve();
  private readonly codeInput = viewChild<ElementRef<HTMLInputElement>>('code');

  /** Emits once the active language's dictionary is loaded (and again on each change), so labels never show keys. */
  private readonly lang = toSignal(this.i18n.selectTranslation());
  protected readonly modes = computed(() => {
    this.lang();
    return (['ADD', 'SET'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`inventory.counts.modes.${value}`),
    }));
  });
  protected readonly policies = computed(() => {
    this.lang();
    return (['IGNORE', 'ZERO'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`inventory.counts.uncountedPolicies.${value}`),
    }));
  });

  /** Only the latest read of the count applies its header (lines pages carry it too). */
  private read = 0;
  private readonly postAttempt = new SubmitAttempt();

  protected readonly lines = new CursorList<StockCountLine>((cursor) => {
    const stamp = this.recordStamp;
    return this.fetch({ cursor, differences: this.differencesOnly() && !this.blind() }).pipe(
      map((c) => {
        const page = c.lines ?? { data: [], next_cursor: null };
        return { ...page, data: page.data.map((l) => this.newer(l, stamp)) };
      }),
    );
  });

  /** The line as recorded after a read that started at `stamp`, if it was; else the line read. */
  private newer(l: StockCountLine, stamp: number): StockCountLine {
    const r = this.recordedLines.get(l.id);
    return r && r.stamp > stamp ? r.line : l;
  }

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => (this.gone = true));
    // Entries a previous page left behind are recovered before anything is recorded.
    this.updateEntries(recoverCountEntries);
    this.lines.reset();
  }

  /**
   * The entries as stored (shared with other pages of this count in the tab), so what newer pages saved is kept. If
   * storage cannot be read, this page's copy; if a write of this page failed, storage may lack what only this page
   * holds (additions, a sent marker) and still hold what it removed, so both are combined: additions from either side,
   * minus what this page removed, and an entry sent on either side counts as sent (it may be applied).
   */
  private storedEntries(): CountEntries {
    const stored = loadCountEntries(this.id());
    if (!stored) return this.entries();
    if (this.storageOk) return stored;
    const page = this.entries();
    const removed = this.unsavedRemovals;
    const merge = (a: EntryWarning[], b: EntryWarning[], gone: Set<string>) => [
      ...b,
      ...a.filter((x) => !gone.has(x.id) && !b.some((y) => y.id === x.id)),
    ];
    const pending = [...page.pending];
    for (const s of stored.pending) {
      const i = pending.findIndex((p) => p.id === s.id);
      if (i >= 0) pending[i] = { ...pending[i], sent: pending[i].sent || s.sent };
      else if (!removed.pending.has(s.id)) pending.push(s);
    }
    // An outcome this page knows (may be applied) wins over a "not sent" a newer page assumed from stale storage.
    return normalizeCountEntries({
      pending,
      unresolved: merge(stored.unresolved, page.unresolved, removed.unresolved),
      notSent: merge(stored.notSent, page.notSent, removed.notSent),
    });
  }

  /**
   * Applies a change to the stored entries (they are shared with a later page of the same count in this tab, so the
   * change is made on what is stored, never on this page's copy). This page's copy always follows, so if storage
   * cannot be written it still holds every warning (see `storedEntries`).
   */
  private updateEntries(fn: (e: CountEntries) => CountEntries): void {
    const base = this.storedEntries();
    const next = fn(base);
    // A successful write holds everything this page had (merged above), so storage is the reference again.
    this.storageOk = saveCountEntries(this.id(), next);
    if (this.storageOk) {
      for (const s of Object.values(this.unsavedRemovals)) s.clear();
    } else {
      const track = (gone: Set<string>, before: { id: string }[], after: { id: string }[]) => {
        for (const x of before) if (!after.some((y) => y.id === x.id)) gone.add(x.id);
        for (const x of after) gone.delete(x.id);
      };
      track(this.unsavedRemovals.pending, base.pending, next.pending);
      track(this.unsavedRemovals.unresolved, base.unresolved, next.unresolved);
      track(this.unsavedRemovals.notSent, base.notSent, next.notSent);
    }
    this.entries.set(next);
  }

  /** Shows what other pages of this count stored meanwhile (an earlier page settles its requests there). */
  private syncEntries(): boolean {
    const stored = this.storedEntries();
    const shown = this.entries();
    const same = (a: EntryWarning[], b: EntryWarning[]) =>
      a.length === b.length && a.every((x, i) => x.id === b[i].id);
    const changed =
      !same(stored.unresolved, shown.unresolved) || !same(stored.notSent, shown.notSent);
    this.entries.set(stored);
    return changed;
  }

  /** Whether an action started here still belongs on screen: the page is open and its user still signed in. */
  private activeFor(user: string | undefined): boolean {
    return !this.gone && this.auth.user()?.id === user;
  }

  /** Reads the count; its header is applied unless a later read started meanwhile. */
  private fetch(q: Parameters<StockCountsApi['get']>[1]): Observable<StockCount> {
    const read = ++this.read;
    return this.api.get(this.id(), q).pipe(
      map((c) => {
        if (read === this.read) this.setCount(c);
        return c;
      }),
    );
  }

  private setCount(c: StockCount): void {
    this.loadError.set(false);
    this.count.set({ ...c, lines: null });
  }

  /** Reloads the header and the first page of lines. */
  protected reload(): void {
    this.lines.reset();
  }

  /** Refreshes only the header (progress, version) after recording quantities. */
  private async refreshHeader(): Promise<void> {
    try {
      await firstValueFrom(this.fetch({ limit: 1 }));
    } catch {
      /* the header keeps its last values; the next action reloads it */
    }
  }

  protected onDifferences(v: boolean): void {
    this.differencesOnly.set(v);
    this.lines.reset();
  }

  protected labels(w: EntryWarning[]): string {
    return warningLabels(w);
  }

  protected isPositive(d: string | null): boolean {
    return !!d && !d.startsWith('-') && Number(d) !== 0;
  }

  // --- recording ---------------------------------------------------------------------------------------------

  protected pick(v: VariantOption): void {
    this.target.set({ variantId: v.id, sku: v.sku, name: v.display_name });
    this.entryError.set(null);
  }

  /** Loads a line into the entry to replace its counted quantity. */
  protected edit(l: StockCountLine): void {
    this.target.set({ variantId: l.variant_id, sku: l.sku, name: l.display_name });
    this.mode.set('SET');
    this.quantityText = l.counted_quantity ?? '';
    this.entryError.set(null);
  }

  protected clearTarget(): void {
    this.target.set(null);
    setTimeout(() => this.codeInput()?.nativeElement.focus());
  }

  protected record(): void {
    const c = this.count();
    if (!c || !this.editable()) return;
    const target = this.target();
    const code = this.codeText.trim();
    if (!target && !code) return;
    const mode = this.mode();
    const quantity = countQuantity(this.quantityText);
    if (quantity === null || (mode === 'ADD' && Number(quantity) === 0)) {
      this.entryError.set(this.i18n.translate('inventory.counts.invalidQuantity'));
      return;
    }
    const item: CountItem = target
      ? { variant_id: target.variantId, quantity }
      : { code, quantity };
    // The entry is cleared at once so the next scan can follow; a failure puts the code back.
    this.codeText = '';
    this.target.set(null);
    this.entryError.set(null);
    if (mode === 'SET') {
      this.mode.set('ADD');
      this.quantityText = '1';
    }
    const entry = { id: uuid7(), label: target?.sku ?? code, sent: false };
    this.updateEntries((e) => ({ ...e, pending: [...e.pending, entry] }));
    const user = this.auth.user()?.id;
    this.pendingRecords.update((n) => n + 1);
    const run = this.recordTail.then(() => this.send(c.id, mode, item, target, entry.id, user));
    this.recordTail = run.catch(() => undefined);
    void run.finally(() => {
      this.pendingRecords.update((n) => n - 1);
      if (!this.target()) this.codeInput()?.nativeElement.focus();
    });
  }

  private async send(
    countId: string,
    mode: CountMode,
    item: CountItem,
    target: EntryTarget,
    entryId: string,
    user: string | undefined,
  ): Promise<void> {
    const warning = { id: entryId, label: target?.sku ?? item.code ?? '' };
    const label = warning.label;
    // A later page of the count may have recovered this entry while its answer was on the way and warned about it;
    // the counter may have acted on that warning (replaced the quantity, entered it again). Knowing the outcome here
    // does not tell what they did, so such a warning is never cleared: it becomes "check the table" (unresolved),
    // unless both agree it was not applied.
    const settle = (as: 'ok' | 'unresolved' | 'notSent' = 'ok') =>
      this.updateEntries((e) => {
        const others = (w: EntryWarning[]) => w.filter((x) => x.id !== entryId);
        const assumed = e.unresolved.some((x) => x.id === entryId)
          ? 'unresolved'
          : e.notSent.some((x) => x.id === entryId)
            ? 'notSent'
            : null;
        const outcome =
          as === 'notSent'
            ? assumed === 'unresolved'
              ? 'unresolved'
              : 'notSent'
            : as === 'unresolved' || assumed
              ? 'unresolved'
              : null;
        return {
          pending: e.pending.filter((p) => p.id !== entryId),
          unresolved: [...others(e.unresolved), ...(outcome === 'unresolved' ? [warning] : [])],
          notSent: [...others(e.notSent), ...(outcome === 'notSent' ? [warning] : [])],
        };
      });
    // Entered by someone else, or on a page already left: it is not sent on anybody's behalf.
    if (!this.activeFor(user)) {
      settle('notSent');
      return;
    }
    this.updateEntries((e) => ({
      ...e,
      pending: e.pending.map((p) => (p.id === entryId ? { ...p, sent: true } : p)),
    }));
    try {
      const updated = await firstValueFrom(this.api.record(countId, mode, [item], user));
      settle();
      if (this.gone) return;
      const stamp = ++this.recordStamp;
      for (const line of updated) this.recordedLines.set(line.id, { line, stamp });
      // Filtered by difference, a recorded line may enter or leave the list: it is read again.
      if (this.differencesOnly() && !this.blind()) this.lines.reset();
      else this.lines.items.update((l) => mergeCountLines(l, updated, !this.lines.hasMore()));
      this.last.set(updated[0] ?? null);
      this.headerRefresh = this.refreshHeader();
    } catch (e) {
      this.last.set(null);
      if (isOutcomeUnknown(e)) {
        // A lost answer may have recorded it: it is not retried (an ADD would count twice). The table is read again
        // and the entry stays pending until the counter checks it.
        settle('unresolved');
        if (this.gone) return;
        this.entryError.set(this.i18n.translate('inventory.counts.recordUnknown', { item: label }));
        this.reload();
        return;
      }
      // Refused: nothing was recorded. The entry comes back to the form if it is free; otherwise (the page was left,
      // or the next item is being entered) it is kept as not sent, so review waits until it is entered again.
      const restore = !this.gone && !this.codeText && !this.target();
      settle(restore ? 'ok' : 'notSent');
      if (this.gone) return;
      this.entryError.set(apiErrorMessage(this.i18n, e));
      // The entry comes back as it was (product or code, mode and quantity).
      if (restore) {
        if (target) this.target.set(target);
        else this.codeText = item.code ?? '';
        this.mode.set(mode);
        this.quantityText = item.quantity;
      }
      if (isApiError(e) && e.code === 'COUNT_NOT_EDITABLE') this.reload();
    }
  }

  // --- status changes ----------------------------------------------------------------------------------------

  /** Waits for the records sent so far and the header read after them. */
  private async settled(): Promise<void> {
    await this.recordTail;
    await this.headerRefresh;
  }

  /** The counter checked the entries whose answer was lost against the table. */
  protected resolveUnknown(): void {
    if (this.lines.loading() || this.recording()) return;
    // Something changed since the warning was shown (an earlier page settled a request): it is shown first.
    if (this.syncEntries()) return;
    // Only the occurrences shown are acknowledged: a later one with the same label stays.
    const shown = new Set(
      [...this.entries().unresolved, ...this.entries().notSent].map((x) => x.id),
    );
    this.updateEntries((e) => ({
      ...e,
      unresolved: e.unresolved.filter((x) => !shown.has(x.id)),
      notSent: e.notSent.filter((x) => !shown.has(x.id)),
    }));
    this.entryError.set(null);
  }

  /** The dialog shows the progress after every pending record, and the submit is bound to that version. */
  protected async openSubmit(): Promise<void> {
    this.syncEntries();
    if (this.needsCheck()) return;
    await this.settled();
    // A record that settled meanwhile may have left an entry to check.
    this.syncEntries();
    if (this.needsCheck()) return;
    this.policy.set('IGNORE');
    this.reviewedVersion = this.count()?.version ?? null;
    this.reviewChanged.set(false);
    this.submitOpen.set(true);
  }

  protected async submit(): Promise<void> {
    const user = this.auth.user()?.id;
    this.syncEntries();
    if (!this.count() || this.needsCheck()) return;
    await this.settled();
    const c = this.count();
    if (!c || !this.activeFor(user)) return;
    // A record that settled meanwhile may have left an entry to check: review waits for it.
    this.syncEntries();
    if (this.needsCheck()) {
      this.submitOpen.set(false);
      return;
    }
    if (c.version !== this.reviewedVersion) {
      // The count changed after the dialog showed it: the updated progress is shown and confirmed again.
      this.reviewedVersion = c.version;
      this.reviewChanged.set(true);
      return;
    }
    const ok = await this.change(
      () => this.api.submit(c.id, this.policy(), c.version, user),
      'inventory.counts.submitted',
    );
    if (ok) this.submitOpen.set(false);
  }

  protected async reopen(c: StockCount): Promise<void> {
    const user = this.auth.user()?.id;
    await this.change(() => this.api.reopen(c.id, c.version, user), 'inventory.counts.reopened');
  }

  protected async cancel(c: StockCount): Promise<void> {
    const user = this.auth.user()?.id;
    const ok = await this.confirm.ask({
      message: this.i18n.translate('inventory.counts.cancelConfirm', { code: c.code }),
      danger: true,
    });
    // A confirmation answered after the page was left or the user changed does not act.
    if (!ok || !this.activeFor(user)) return;
    await this.settled();
    if (!this.activeFor(user)) return;
    await this.change(
      () => this.api.cancel(c.id, this.count()?.version ?? c.version, user),
      'inventory.counts.cancelled',
    );
  }

  protected async post(c: StockCount): Promise<void> {
    const user = this.auth.user()?.id;
    const ok = await this.confirm.ask({
      message: this.i18n.translate('inventory.counts.postConfirm', {
        code: c.code,
        lines: c.lines_with_difference ?? 0,
      }),
    });
    if (!ok || this.busy() || !this.activeFor(user)) return;
    const { key } = this.postAttempt.get();
    const done = await this.change(
      () =>
        this.overrides.run((token) => this.api.post(c.id, c.version, key, token, user), {
          permission: 'inventory.count.approve',
          context: { stock_count_id: c.id, code: c.code },
          active: () => this.activeFor(user),
          asUser: user,
        }),
      'inventory.counts.posted',
      this.postAttempt,
    );
    if (done) this.postAttempt.reset();
  }

  /** Runs a status change; the count is read again afterwards (its lines and visibility may change). */
  private async change(
    call: () => Observable<StockCount>,
    successKey: string,
    attempt?: SubmitAttempt,
  ): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.error.set(null);
    try {
      const updated = await firstValueFrom(call());
      this.read++; // older reads in flight must not bring the previous status back
      this.setCount(updated);
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate(successKey),
        life: 3000,
      });
      this.entryError.set(null);
      this.last.set(null);
      this.reload();
      return true;
    } catch (e) {
      attempt?.failed(e);
      const approval = approvalInfo(e);
      this.error.set(
        approval
          ? this.i18n.translate('inventory.counts.approvalRequired', approval)
          : isVersionConflict(e)
            ? this.i18n.translate('inventory.counts.changed')
            : apiErrorMessage(this.i18n, e),
      );
      this.reload();
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
