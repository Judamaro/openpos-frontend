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
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { firstValueFrom } from 'rxjs';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { BackupsApi } from '../data/backups.api';
import { Backup, RestoreResult } from '../data/platform.models';
import { RESTORE_PHRASE, canRestore } from '../data/restore-guard';

/**
 * SEG-02: restore a backup. Safety flow of the backend: it takes a pre-restore backup, enters maintenance mode
 * (503 for everything but /health), reloads every table and may restart the API. The button stays disabled until
 * the user types the confirmation word AND the administrator password.
 */
@Component({
  selector: 'app-restore-dialog',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    PasswordModule,
    DateTzPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [closable]="!busy()"
      [closeOnEscape]="!busy()"
      [header]="'admin.backups.restore.title' | transloco"
      [style]="{ width: '34rem' }"
      [breakpoints]="breakpoints"
      data-testid="restore-dialog"
    >
      @if (result(); as r) {
        <div class="form-stack" data-testid="restore-done">
          <p-message severity="success">{{ 'admin.backups.restore.done' | transloco }}</p-message>
          <ul>
            <li>
              {{ 'admin.backups.restore.restoredFrom' | transloco }}:
              {{ r.backup_created_at | dateTz }}
            </li>
            <li>
              {{ 'admin.backups.restore.tables' | transloco: { tables: r.tables, rows: r.rows } }}
            </li>
            @if (r.pre_restore_backup_id) {
              <li>
                {{ 'admin.backups.restore.preRestore' | transloco }}:
                <code>{{ r.pre_restore_backup_id }}</code>
              </li>
            }
          </ul>
          <p>{{ 'admin.backups.restore.reloadHint' | transloco }}</p>
          <div class="actions">
            <p-button
              type="button"
              icon="pi pi-refresh"
              [label]="'admin.backups.restore.reload' | transloco"
              data-testid="restore-reload"
              (onClick)="reload.emit()"
            />
          </div>
        </div>
      } @else {
        <div class="form-stack">
          <p-message severity="warn">{{
            'admin.backups.restore.warning'
              | transloco: { name: backup()?.file_name ?? backup()?.id ?? '' }
          }}</p-message>
          @if (error()) {
            <p-message severity="error" data-testid="restore-error">{{ error() }}</p-message>
          }
          <div class="form-field">
            <label for="rs-password">{{ 'admin.backups.restore.password' | transloco }}</label>
            <p-password
              inputId="rs-password"
              [ngModel]="password()"
              (ngModelChange)="password.set($event ?? '')"
              [feedback]="false"
              [toggleMask]="true"
              [fluid]="true"
              autocomplete="current-password"
              data-testid="restore-password"
            />
          </div>
          <div class="form-field">
            <label for="rs-typed">{{
              'admin.backups.restore.typePrompt' | transloco: { word: phrase }
            }}</label>
            <input
              pInputText
              id="rs-typed"
              autocomplete="off"
              [ngModel]="typed()"
              (ngModelChange)="typed.set($event)"
              data-testid="restore-typed"
            />
          </div>
          <div class="actions">
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              [disabled]="busy()"
              (onClick)="visible.set(false)"
            />
            <p-button
              type="button"
              severity="danger"
              icon="pi pi-history"
              [label]="'admin.backups.restore.confirm' | transloco"
              [disabled]="!allowed()"
              [loading]="busy()"
              data-testid="restore-confirm"
              (onClick)="submit()"
            />
          </div>
        </div>
      }
    </p-dialog>
  `,
  styles: `
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
  `,
})
export class RestoreDialogComponent {
  private readonly api = inject(BackupsApi);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly backup = input<Backup | null>(null);
  readonly restored = output<RestoreResult>();
  readonly reload = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly phrase = RESTORE_PHRASE;
  protected readonly typed = signal('');
  protected readonly password = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<RestoreResult | null>(null);
  protected readonly allowed = computed(() => canRestore(this.typed(), this.password()));

  constructor() {
    effect(() => {
      if (this.visible()) {
        untracked(() => {
          this.typed.set('');
          this.password.set('');
          this.error.set(null);
          this.result.set(null);
        });
      } else {
        untracked(() => this.password.set(''));
      }
    });
  }

  protected async submit(): Promise<void> {
    const b = this.backup();
    if (!b || !this.allowed() || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await firstValueFrom(this.api.restore(b.id, this.password()));
      this.password.set('');
      this.result.set(r);
      this.restored.emit(r);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.busy.set(false);
    }
  }
}
