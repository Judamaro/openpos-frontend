// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { isInvalidCursor } from '@core/api/pagination';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { ListSort } from '@shared/state/list-sort';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { saveResponse } from '@shared/util/download';
import { BackupSettingsComponent } from '../components/backup-settings.component';
import { RestoreDialogComponent } from '../components/restore-dialog.component';
import { BackupsApi } from '../data/backups.api';
import { Backup } from '../data/platform.models';

/** SEG-02: backups list, create now, download, restore and schedule settings. */
@Component({
  selector: 'app-backups-page',
  imports: [
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    DateTzPipe,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
    BackupSettingsComponent,
    RestoreDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.backups.title' | transloco"
      [subtitle]="'admin.backups.subtitle' | transloco"
    >
      <p-button
        type="button"
        icon="pi pi-plus"
        [label]="'admin.backups.create' | transloco"
        [loading]="creating()"
        data-testid="backup-create"
        (onClick)="create()"
      />
    </app-page-header>
    @if (error()) {
      <p-message severity="error" class="block" data-testid="backups-error">{{
        error()
      }}</p-message>
    }
    <div class="panel">
      <p-table
        [value]="items()"
        [lazy]="true"
        [lazyLoadOnInit]="false"
        (onLazyLoad)="sort.apply($event)"
        dataKey="id"
        styleClass="stack-table"
        [loading]="loading()"
        data-testid="backups-table"
      >
        <ng-template #header>
          <tr>
            <th scope="col" pSortableColumn="started_at">
              {{ 'admin.backups.cols.started' | transloco }} <p-sort-icon field="started_at" />
            </th>
            <th scope="col">{{ 'admin.backups.cols.kind' | transloco }}</th>
            <th scope="col">{{ 'admin.backups.cols.status' | transloco }}</th>
            <th scope="col">{{ 'admin.backups.cols.size' | transloco }}</th>
            <th scope="col">{{ 'admin.backups.cols.verified' | transloco }}</th>
            <th scope="col">
              <span class="sr-only">{{ 'common.actions' | transloco }}</span>
            </th>
          </tr>
        </ng-template>
        <ng-template #body let-b>
          <tr data-testid="backup-row">
            <td [attr.data-label]="'admin.backups.cols.started' | transloco">
              {{ b.started_at | dateTz }}
            </td>
            <td [attr.data-label]="'admin.backups.cols.kind' | transloco">
              {{ kindLabel(b.kind) }}
            </td>
            <td [attr.data-label]="'admin.backups.cols.status' | transloco">
              <app-status-tag
                [status]="b.status === 'RUNNING' ? 'PROCESSING' : b.status"
                [label]="statusLabel(b.status)"
              />
              @if (b.error) {
                <small class="err">{{ b.error }}</small>
              }
            </td>
            <td [attr.data-label]="'admin.backups.cols.size' | transloco">
              {{ size(b.size_bytes) }}
            </td>
            <td [attr.data-label]="'admin.backups.cols.verified' | transloco">
              {{ b.verified_at ? (b.verified_at | dateTz) : '—' }}
            </td>
            <td>
              <div class="row-actions">
                @if (isCompleted(b)) {
                  <p-button
                    icon="pi pi-download"
                    [text]="true"
                    severity="secondary"
                    [ariaLabel]="'admin.backups.download' | transloco"
                    [loading]="downloading() === b.id"
                    data-testid="backup-download"
                    (onClick)="download(b)"
                  />
                  <p-button
                    icon="pi pi-history"
                    [text]="true"
                    severity="danger"
                    [ariaLabel]="'admin.backups.restore.action' | transloco"
                    data-testid="backup-restore"
                    (onClick)="askRestore(b)"
                  />
                }
              </div>
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (!loading()) {
                <app-empty-state icon="pi-database" [title]="'admin.backups.empty' | transloco" />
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
            (onClick)="load(true)"
          />
        </div>
      }
    </div>
    <app-backup-settings />
    <app-restore-dialog [(visible)]="restoreOpen" [backup]="restoring()" (reload)="reloadApp()" />
  `,
  styles: `
    :host {
      display: block;
    }
    .panel {
      margin-bottom: 1rem;
    }
    .block {
      display: block;
      margin-bottom: 1rem;
    }
    .err {
      display: block;
      color: var(--app-danger-text);
    }
    .more {
      display: flex;
      justify-content: center;
      padding-top: 1rem;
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
export class BackupsPage implements OnInit {
  private readonly api = inject(BackupsApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  protected readonly items = signal<Backup[]>([]);
  protected readonly nextCursor = signal<string | null>(null);
  protected readonly sort = new ListSort(['started_at'], () => void this.load(false));
  protected readonly loading = signal(false);
  protected readonly creating = signal(false);
  protected readonly downloading = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly restoring = signal<Backup | null>(null);
  protected readonly restoreOpen = signal(false);

  ngOnInit(): void {
    void this.load(false);
  }

  /** A sort changed while the request was in flight discards its result and reloads the first page with the newest sort. */
  protected async load(more: boolean): Promise<void> {
    if (this.loading()) return;
    const sort = this.sort.param();
    let reload = false;
    this.loading.set(true);
    try {
      const page = await firstValueFrom(this.api.list(more ? this.nextCursor() : null, 25, sort));
      if (sort !== this.sort.param()) {
        reload = true;
      } else {
        this.items.update((cur) => (more ? [...cur, ...page.data] : page.data));
        this.nextCursor.set(page.next_cursor);
        this.error.set(null);
      }
    } catch (e) {
      if (sort !== this.sort.param() || (more && isInvalidCursor(e))) reload = true;
      else this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.loading.set(false);
    }
    if (reload) await this.load(false);
  }

  protected async create(): Promise<void> {
    if (this.creating()) return;
    this.creating.set(true);
    this.error.set(null);
    try {
      const b = await firstValueFrom(this.api.create());
      // Newest first (default or -started_at): it goes on top. Oldest first: its place is on a later page, so reload.
      if (this.sort.param() === 'started_at') void this.load(false);
      else this.items.update((cur) => [b, ...cur.filter((x) => x.id !== b.id)]);
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.backups.created'),
        life: 4000,
      });
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.creating.set(false);
    }
  }

  protected async download(b: Backup): Promise<void> {
    this.downloading.set(b.id);
    try {
      saveResponse(await firstValueFrom(this.api.download(b.id)), b.file_name ?? `${b.id}.bak`);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.downloading.set(null);
    }
  }

  protected askRestore(b: Backup): void {
    this.restoring.set(b);
    this.restoreOpen.set(true);
  }

  protected reloadApp(): void {
    window.location.assign('/');
  }

  protected isCompleted = (b: Backup): boolean => b.status.toUpperCase() === 'COMPLETED';
  protected statusLabel(s: string): string {
    const key = `admin.backups.status.${s.toUpperCase()}`;
    const t = this.i18n.translate(key);
    return t === key ? s : t;
  }
  protected kindLabel(k: string): string {
    const key = `admin.backups.kind.${k.toUpperCase()}`;
    const t = this.i18n.translate(key);
    return t === key ? k : t;
  }
  protected size(bytes: number | null): string {
    if (bytes === null) return '—';
    if (bytes < 1024) return `${bytes} B`;
    const mb = bytes / 1024 / 1024;
    return mb < 1 ? `${(bytes / 1024).toFixed(1)} KB` : `${mb.toFixed(1)} MB`;
  }
}
