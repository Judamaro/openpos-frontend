// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TableModule } from 'primeng/table';
import { catchError, firstValueFrom, of } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { BusinessSettingsStore } from '@core/settings/business-settings.store';
import { ExportJobPoller } from '@shared/exports/export-job-poller';
import { ExportStatusComponent } from '@shared/exports/export-status.component';
import { isInvalidCursor } from '@core/api/pagination';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { ListSort } from '@shared/state/list-sort';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { saveResponse } from '@shared/util/download';
import { AuditDetailDialogComponent } from '../components/audit-detail-dialog.component';
import {
  AuditFilters,
  EMPTY_AUDIT_FILTERS,
  auditRange,
  buildAuditParams,
  hasAuditRangeError,
} from '../data/audit-query';
import { AuditApi } from '../data/audit.api';
import { AdminUser } from '../data/models';
import { AuditEntry, AuditVerification } from '../data/platform.models';
import { UsersApi } from '../data/users.api';

/** SEG-01: audit trail with filters, cursor pagination, detail diff, hash-chain verification and export. */
@Component({
  selector: 'app-audit-page',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    TableModule,
    DateTzPipe,
    EmptyStateComponent,
    ExportStatusComponent,
    PageHeaderComponent,
    AuditDetailDialogComponent,
  ],
  providers: [ExportJobPoller],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.audit.title' | transloco"
      [subtitle]="'admin.audit.subtitle' | transloco"
    >
      <p-button
        type="button"
        icon="pi pi-verified"
        severity="secondary"
        [outlined]="true"
        [label]="'admin.audit.verify' | transloco"
        [loading]="verifying()"
        data-testid="audit-verify"
        (onClick)="verify()"
      />
      @if (canExport()) {
        <p-button
          type="button"
          icon="pi pi-file"
          severity="secondary"
          [outlined]="true"
          [label]="'admin.audit.exportCsv' | transloco"
          [disabled]="exporting()"
          data-testid="audit-export-csv"
          (onClick)="exportAudit('csv')"
        />
        <p-button
          type="button"
          icon="pi pi-file-pdf"
          severity="secondary"
          [outlined]="true"
          [label]="'admin.audit.exportPdf' | transloco"
          [disabled]="exporting()"
          data-testid="audit-export-pdf"
          (onClick)="exportAudit('pdf')"
        />
      }
    </app-page-header>

    <form class="panel filters" (ngSubmit)="search()" data-testid="audit-filters">
      <div class="form-field">
        <label for="au-actor">{{ 'admin.audit.filters.actor' | transloco }}</label>
        @if (users().length) {
          <p-select
            inputId="au-actor"
            name="actor"
            [options]="users()"
            optionLabel="full_name"
            optionValue="id"
            [filter]="true"
            filterBy="full_name,username"
            [showClear]="true"
            [placeholder]="'admin.audit.filters.anyone' | transloco"
            [ngModel]="filters().actorId"
            (ngModelChange)="patch({ actorId: $event })"
            appendTo="body"
          />
        } @else {
          <input
            pInputText
            id="au-actor"
            name="actor"
            autocomplete="off"
            placeholder="UUID"
            [ngModel]="filters().actorId ?? ''"
            (ngModelChange)="patch({ actorId: $event || null })"
          />
        }
      </div>
      <div class="form-field">
        <label for="au-action">{{ 'admin.audit.filters.action' | transloco }}</label>
        <input
          pInputText
          id="au-action"
          name="action"
          autocomplete="off"
          placeholder="sale.voided"
          [ngModel]="filters().action"
          (ngModelChange)="patch({ action: $event })"
          data-testid="audit-action"
        />
      </div>
      <div class="form-field">
        <label for="au-etype">{{ 'admin.audit.filters.entityType' | transloco }}</label>
        <input
          pInputText
          id="au-etype"
          name="etype"
          autocomplete="off"
          [ngModel]="filters().entityType"
          (ngModelChange)="patch({ entityType: $event })"
        />
      </div>
      <div class="form-field">
        <label for="au-eid">{{ 'admin.audit.filters.entityId' | transloco }}</label>
        <input
          pInputText
          id="au-eid"
          name="eid"
          autocomplete="off"
          [ngModel]="filters().entityId"
          (ngModelChange)="patch({ entityId: $event })"
        />
      </div>
      <div class="form-field">
        <label for="au-from">{{ 'admin.audit.filters.from' | transloco }}</label>
        <input
          pInputText
          id="au-from"
          name="from"
          type="date"
          [ngModel]="filters().from ?? ''"
          (ngModelChange)="patch({ from: $event || null })"
          data-testid="audit-from"
        />
      </div>
      <div class="form-field">
        <label for="au-to">{{ 'admin.audit.filters.to' | transloco }}</label>
        <input
          pInputText
          id="au-to"
          name="to"
          type="date"
          [ngModel]="filters().to ?? ''"
          (ngModelChange)="patch({ to: $event || null })"
          data-testid="audit-to"
        />
      </div>
      <div class="filters__actions">
        <p-button
          type="submit"
          icon="pi pi-search"
          [label]="'common.search' | transloco"
          [disabled]="rangeError()"
          data-testid="audit-search"
        />
        <p-button
          type="button"
          severity="secondary"
          [outlined]="true"
          [label]="'common.clear' | transloco"
          (onClick)="clear()"
        />
      </div>
    </form>
    @if (rangeError()) {
      <p-message severity="warn" class="block">{{
        'admin.audit.rangeError' | transloco
      }}</p-message>
    }

    @if (verification(); as v) {
      @if (v.valid) {
        <p-message severity="success" class="block" data-testid="audit-verify-ok">
          {{ 'admin.audit.verifyOk' | transloco: { count: v.checked } }}
        </p-message>
      } @else {
        <p-message severity="error" class="block" data-testid="audit-verify-broken">
          {{
            'admin.audit.verifyBroken'
              | transloco: { seq: v.first_broken_seq ?? '?', id: v.first_broken_id ?? '?' }
          }}
        </p-message>
      }
    }
    @if (error()) {
      <p-message severity="error" class="block" data-testid="audit-error">{{ error() }}</p-message>
    }
    <app-export-status
      [state]="poller.state()"
      (cancelExport)="poller.cancel()"
      (retryExport)="retryExport()"
    />

    <div class="panel">
      <p-table
        [value]="items()"
        [lazy]="true"
        [lazyLoadOnInit]="false"
        (onLazyLoad)="sort.apply($event)"
        dataKey="id"
        styleClass="stack-table"
        [loading]="loading()"
        selectionMode="single"
        data-testid="audit-table"
      >
        <ng-template #header>
          <tr>
            <th scope="col" pSortableColumn="created_at">
              {{ 'admin.audit.cols.when' | transloco }} <p-sort-icon field="created_at" />
            </th>
            <th scope="col">{{ 'admin.audit.cols.actor' | transloco }}</th>
            <th scope="col">{{ 'admin.audit.cols.action' | transloco }}</th>
            <th scope="col">{{ 'admin.audit.cols.entity' | transloco }}</th>
            <th scope="col">
              <span class="sr-only">{{ 'common.actions' | transloco }}</span>
            </th>
          </tr>
        </ng-template>
        <ng-template #body let-e>
          <tr>
            <td [attr.data-label]="'admin.audit.cols.when' | transloco">
              {{ e.created_at | dateTz: 'datetime-seconds' }}
            </td>
            <td [attr.data-label]="'admin.audit.cols.actor' | transloco">{{ actorName(e) }}</td>
            <td [attr.data-label]="'admin.audit.cols.action' | transloco">
              <code>{{ e.action }}</code>
            </td>
            <td [attr.data-label]="'admin.audit.cols.entity' | transloco">
              {{ e.entity_type ?? '—' }}
            </td>
            <td>
              <div class="row-actions">
                <p-button
                  icon="pi pi-eye"
                  [text]="true"
                  severity="secondary"
                  [ariaLabel]="'admin.audit.detail.open' | transloco"
                  data-testid="audit-open"
                  (onClick)="open(e)"
                />
              </div>
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (!loading()) {
                <app-empty-state icon="pi-history" [title]="'admin.audit.empty' | transloco" />
              }
            </td></tr
        ></ng-template>
      </p-table>
      @if (nextCursor()) {
        <div class="more">
          <p-button
            type="button"
            severity="secondary"
            [outlined]="true"
            [label]="'common.loadMore' | transloco"
            [loading]="loading()"
            data-testid="audit-more"
            (onClick)="loadMore()"
          />
        </div>
      }
    </div>

    <app-audit-detail-dialog
      [(visible)]="detailOpen"
      [entry]="selected()"
      [actorName]="selected() ? actorName(selected()!) : '—'"
    />
  `,
  styles: `
    .filters {
      display: grid;
      grid-template-columns: 1fr;
      gap: 0.75rem 1rem;
      margin-bottom: 1rem;
      @media (min-width: 768px) {
        grid-template-columns: repeat(3, 1fr);
      }
      @media (min-width: 1200px) {
        grid-template-columns: repeat(6, 1fr);
      }
    }
    .filters__actions {
      display: flex;
      gap: 0.5rem;
      align-items: flex-end;
      grid-column: 1 / -1;
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 1rem;
    }
    .block {
      display: block;
      margin-bottom: 1rem;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class AuditPage implements OnInit {
  private readonly api = inject(AuditApi);
  private readonly usersApi = inject(UsersApi);
  private readonly auth = inject(AuthStore);
  private readonly settings = inject(BusinessSettingsStore);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  protected readonly poller = inject(ExportJobPoller);

  protected readonly filters = signal<AuditFilters>({ ...EMPTY_AUDIT_FILTERS });
  /** Filters of the last executed search (what pagination/export/verify use). */
  private applied: AuditFilters = { ...EMPTY_AUDIT_FILTERS };
  protected readonly items = signal<AuditEntry[]>([]);
  protected readonly nextCursor = signal<string | null>(null);
  protected readonly sort = new ListSort(['created_at'], () => void this.run(false));
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly users = signal<AdminUser[]>([]);
  protected readonly verification = signal<AuditVerification | null>(null);
  protected readonly verifying = signal(false);
  protected readonly exporting = signal(false);
  protected readonly selected = signal<AuditEntry | null>(null);
  protected readonly detailOpen = signal(false);

  protected readonly canExport = computed(() => this.auth.hasPermission('audit.export'));
  protected readonly rangeError = computed(() => hasAuditRangeError(this.filters()));
  private lastFormat: 'csv' | 'pdf' = 'csv';

  ngOnInit(): void {
    void this.run(false);
    void firstValueFrom(
      this.usersApi.list({ limit: 200 }).pipe(catchError(() => of({ data: [] as AdminUser[] }))),
    ).then((p) => this.users.set(p.data));
  }

  protected patch(p: Partial<AuditFilters>): void {
    this.filters.update((f) => ({ ...f, ...p }));
  }

  protected search(): void {
    if (this.rangeError()) return;
    void this.run(false, true);
  }

  protected clear(): void {
    this.filters.set({ ...EMPTY_AUDIT_FILTERS });
    void this.run(false, true);
  }

  protected loadMore(): void {
    void this.run(true);
  }

  protected actorName(e: AuditEntry): string {
    if (!e.actor_id) return this.i18n.translate('admin.audit.system');
    const u = this.users().find((x) => x.id === e.actor_id);
    return u ? u.full_name : e.actor_id.slice(0, 8);
  }

  protected open(e: AuditEntry): void {
    this.selected.set(e);
    this.detailOpen.set(true);
  }

  /**
   * Loads a page with the applied filters. Only Search and Clear pass `commit` to apply the draft filters; a sort
   * change or a cursor recovery reloads the same scope. A sort changed while the request was in flight discards its
   * result and reloads the first page with the newest sort.
   */
  private async run(more: boolean, commit = false): Promise<void> {
    if (this.loading()) return;
    if (commit) {
      this.applied = { ...this.filters() };
      this.verification.set(null);
    }
    const sort = this.sort.param();
    let reload = false;
    this.loading.set(true);
    this.error.set(null);
    try {
      const page = await firstValueFrom(
        this.api.list(
          buildAuditParams(this.applied, this.settings.timezone()),
          more ? this.nextCursor() : null,
          50,
          sort,
        ),
      );
      if (sort !== this.sort.param()) {
        reload = true;
      } else {
        this.items.update((cur) => (more ? [...cur, ...page.data] : page.data));
        this.nextCursor.set(page.next_cursor);
      }
    } catch (e) {
      if (sort !== this.sort.param() || (more && isInvalidCursor(e))) reload = true;
      else this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.loading.set(false);
    }
    if (reload) await this.run(false);
  }

  protected async verify(): Promise<void> {
    if (this.verifying() || this.rangeError()) return;
    this.verifying.set(true);
    this.error.set(null);
    try {
      this.verification.set(
        await firstValueFrom(this.api.verify(auditRange(this.filters(), this.settings.timezone()))),
      );
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.verifying.set(false);
    }
  }

  protected retryExport(): void {
    this.exportAudit(this.lastFormat);
  }

  protected async exportAudit(format: 'csv' | 'pdf'): Promise<void> {
    if (this.exporting()) return;
    this.lastFormat = format;
    this.exporting.set(true);
    this.poller.reset();
    try {
      const outcome = await firstValueFrom(
        this.api.export(buildAuditParams(this.applied, this.settings.timezone(), { format })),
      );
      const name = `audit.${format}`;
      if (outcome.kind === 'file') saveResponse(outcome.response, name);
      else this.poller.start(outcome.jobId, name);
    } catch (e) {
      this.toast.add({
        severity: 'error',
        summary: this.i18n.translate('admin.audit.exportError'),
        detail: apiErrorMessage(this.i18n, e),
        life: 6000,
      });
    } finally {
      this.exporting.set(false);
    }
  }
}
