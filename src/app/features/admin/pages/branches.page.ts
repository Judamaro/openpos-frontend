// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { TooltipModule } from 'primeng/tooltip';
import { Observable, firstValueFrom } from 'rxjs';
import { isTransientError } from '@core/api/problem';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { ConfirmService } from '@shared/ui/confirm.service';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { BranchDialogComponent } from '../components/branch-dialog.component';
import { CashSettingsDialogComponent } from '../components/cash-settings-dialog.component';
import { PairingDialogComponent } from '../components/pairing-dialog.component';
import { RegisterDialogComponent } from '../components/register-dialog.component';
import { BranchesApi } from '../data/branches.api';
import { Branch, Register, Terminal } from '../data/models';

/**
 * CFG-04: branches -> registers -> terminals. Create and edit branches and registers, activate / deactivate them,
 * change the main branch, rename and revoke terminals, plus cash settings and pairing codes per register.
 */
@Component({
  selector: 'app-branches-page',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    TableModule,
    TagModule,
    TooltipModule,
    DateTzPipe,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
    BranchDialogComponent,
    CashSettingsDialogComponent,
    PairingDialogComponent,
    RegisterDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.branches.title' | transloco"
      [subtitle]="'admin.branches.subtitle' | transloco"
    >
      <p-button
        icon="pi pi-plus"
        [label]="'admin.branches.newBranch' | transloco"
        data-testid="branch-new"
        (onClick)="openBranch(null)"
      />
    </app-page-header>
    @if (error()) {
      <p-message severity="error">{{ error() }}</p-message>
    }
    @if (!loading() && !branches().length && !error()) {
      <app-empty-state icon="pi-sitemap" [title]="'admin.branches.empty' | transloco" />
    }
    @for (b of branches(); track b.id) {
      <section class="panel branch" [attr.data-testid]="'branch-' + b.code">
        <header>
          <h2>
            {{ b.name }} <code>{{ b.code }}</code>
          </h2>
          @if (b.is_main) {
            <p-tag severity="info" [value]="'admin.branches.main' | transloco" />
          }
          <app-status-tag
            [status]="b.status"
            [label]="'admin.common.status.' + b.status | transloco"
          />
          <div class="row-actions header-actions">
            <p-button
              icon="pi pi-pencil"
              severity="secondary"
              [text]="true"
              [label]="'common.edit' | transloco"
              [attr.data-testid]="'branch-edit-' + b.code"
              (onClick)="openBranch(b)"
            />
            @if (b.status === 'ACTIVE' && !b.is_main) {
              <p-button
                icon="pi pi-star"
                severity="secondary"
                [text]="true"
                [label]="'admin.branches.makeMain' | transloco"
                [attr.data-testid]="'branch-main-' + b.code"
                (onClick)="makeMain(b)"
              />
            }
            @if (!b.is_main) {
              <p-button
                [icon]="b.status === 'ACTIVE' ? 'pi pi-ban' : 'pi pi-replay'"
                [severity]="b.status === 'ACTIVE' ? 'danger' : 'secondary'"
                [text]="true"
                [label]="
                  (b.status === 'ACTIVE' ? 'admin.branches.deactivate' : 'admin.branches.activate')
                    | transloco
                "
                [attr.data-testid]="'branch-toggle-' + b.code"
                (onClick)="toggleBranch(b)"
              />
            }
          </div>
        </header>
        @if (b.address || b.timezone) {
          <small class="field-hint">
            {{ b.address }}{{ b.address && b.timezone ? ' · ' : '' }}{{ b.timezone }}
          </small>
        }
        @for (r of registersOf(b.id); track r.id) {
          <article class="register">
            <div class="register__head">
              <div>
                <strong>{{ r.name }}</strong> <code>{{ r.code }}</code>
                @if (r.status !== 'ACTIVE') {
                  <app-status-tag
                    [status]="r.status"
                    [label]="'admin.common.status.' + r.status | transloco"
                  />
                }
                <div class="field-hint">
                  {{ 'admin.branches.ticketPrefix' | transloco }}:
                  <code>{{ r.ticket_prefix }}</code> ·
                  {{ 'admin.branches.nextTicket' | transloco }}: {{ r.next_ticket_number }}
                </div>
              </div>
              <div class="row-actions">
                <p-button
                  icon="pi pi-pencil"
                  severity="secondary"
                  [text]="true"
                  [ariaLabel]="'common.edit' | transloco"
                  [pTooltip]="'common.edit' | transloco"
                  [attr.data-testid]="'register-edit-' + r.code"
                  (onClick)="openRegister(b, r)"
                />
                <p-button
                  [icon]="r.status === 'ACTIVE' ? 'pi pi-ban' : 'pi pi-replay'"
                  [severity]="r.status === 'ACTIVE' ? 'danger' : 'secondary'"
                  [text]="true"
                  [ariaLabel]="
                    (r.status === 'ACTIVE'
                      ? 'admin.branches.deactivate'
                      : 'admin.branches.activate'
                    ) | transloco
                  "
                  [pTooltip]="
                    (r.status === 'ACTIVE'
                      ? 'admin.branches.deactivate'
                      : 'admin.branches.activate'
                    ) | transloco
                  "
                  [disabled]="r.status !== 'ACTIVE' && b.status !== 'ACTIVE'"
                  [attr.data-testid]="'register-toggle-' + r.code"
                  (onClick)="toggleRegister(r)"
                />
                <p-button
                  icon="pi pi-sliders-h"
                  severity="secondary"
                  [outlined]="true"
                  [label]="'admin.branches.cash.open' | transloco"
                  [attr.data-testid]="'cash-settings-' + r.code"
                  (onClick)="cashRegister.set(r); cashOpen.set(true)"
                />
                @if (r.status === 'ACTIVE') {
                  <p-button
                    icon="pi pi-link"
                    [label]="'admin.branches.pairing.generate' | transloco"
                    [attr.data-testid]="'pairing-' + r.code"
                    (onClick)="pairRegister.set(r); pairOpen.set(true)"
                  />
                }
              </div>
            </div>
            <p-table [value]="terminalsOf(r.id)" dataKey="id" styleClass="stack-table">
              <ng-template #header>
                <tr>
                  <th>{{ 'admin.branches.terminal.name' | transloco }}</th>
                  <th>{{ 'admin.branches.terminal.platform' | transloco }}</th>
                  <th>{{ 'admin.branches.terminal.version' | transloco }}</th>
                  <th>{{ 'admin.branches.terminal.lastSeen' | transloco }}</th>
                  <th>{{ 'admin.branches.terminal.status' | transloco }}</th>
                  <th></th>
                </tr>
              </ng-template>
              <ng-template #body let-t>
                <tr>
                  <td [attr.data-label]="'admin.branches.terminal.name' | transloco">
                    {{ t.name }}
                  </td>
                  <td [attr.data-label]="'admin.branches.terminal.platform' | transloco">
                    {{ t.platform }}
                  </td>
                  <td [attr.data-label]="'admin.branches.terminal.version' | transloco">
                    {{ t.app_version ?? '—' }}
                  </td>
                  <td [attr.data-label]="'admin.branches.terminal.lastSeen' | transloco">
                    {{ t.last_seen_at ? (t.last_seen_at | dateTz) : '—' }}
                  </td>
                  <td [attr.data-label]="'admin.branches.terminal.status' | transloco">
                    <app-status-tag
                      [status]="t.status === 'REVOKED' ? 'FAILED' : 'ACTIVE'"
                      [label]="'admin.branches.terminal.' + t.status | transloco"
                    />
                  </td>
                  <td>
                    @if (t.status === 'ACTIVE') {
                      <div class="row-actions">
                        <p-button
                          icon="pi pi-pencil"
                          severity="secondary"
                          [text]="true"
                          [ariaLabel]="'admin.branches.terminal.rename' | transloco"
                          [pTooltip]="'admin.branches.terminal.rename' | transloco"
                          (onClick)="openRename(t)"
                        />
                        <p-button
                          icon="pi pi-ban"
                          severity="danger"
                          [text]="true"
                          [label]="'admin.branches.terminal.revoke' | transloco"
                          (onClick)="revoke(t)"
                        />
                      </div>
                    }
                  </td>
                </tr>
              </ng-template>
              <ng-template #emptymessage
                ><tr>
                  <td colspan="100" class="table-empty">
                    <small class="field-hint">{{
                      'admin.branches.terminal.empty' | transloco
                    }}</small>
                  </td>
                </tr></ng-template
              >
            </p-table>
          </article>
        } @empty {
          <small class="field-hint">{{ 'admin.branches.noRegisters' | transloco }}</small>
        }
        @if (b.status === 'ACTIVE') {
          <div class="add-register">
            <p-button
              icon="pi pi-plus"
              severity="secondary"
              [outlined]="true"
              size="small"
              [label]="'admin.branches.addRegister' | transloco"
              [attr.data-testid]="'register-new-' + b.code"
              (onClick)="openRegister(b, null)"
            />
          </div>
        }
      </section>
    }

    <app-cash-settings-dialog [(visible)]="cashOpen" [register]="cashRegister()" />
    <app-pairing-dialog [(visible)]="pairOpen" [register]="pairRegister()" />
    <app-branch-dialog
      [(visible)]="branchOpen"
      [branch]="editingBranch()"
      (saved)="onBranchSaved()"
      (stale)="load()"
    />
    <app-register-dialog
      [(visible)]="registerOpen"
      [branch]="registerBranch()"
      [register]="editingRegister()"
      (saved)="onRegisterSaved($event)"
      (stale)="load()"
    />
    <p-dialog
      [(visible)]="renameOpen"
      [modal]="true"
      [header]="'admin.branches.terminal.rename' | transloco"
      [style]="{ width: '26rem' }"
      [breakpoints]="breakpoints"
      [closable]="!busy()"
      [closeOnEscape]="!busy()"
    >
      <form class="form-stack" (ngSubmit)="rename()" novalidate>
        <div class="form-field">
          <label for="term-name">{{ 'admin.branches.terminal.name' | transloco }}</label>
          <input
            pInputText
            id="term-name"
            name="name"
            [(ngModel)]="renameText"
            maxlength="100"
            required
            data-testid="terminal-name"
          />
        </div>
        <div class="dialog-actions">
          <p-button
            type="button"
            severity="secondary"
            [outlined]="true"
            [label]="'common.cancel' | transloco"
            [disabled]="busy()"
            (onClick)="renameOpen.set(false)"
          />
          <p-button
            type="submit"
            [label]="'common.save' | transloco"
            [disabled]="!renameText().trim()"
            [loading]="busy()"
            data-testid="terminal-rename-save"
          />
        </div>
      </form>
    </p-dialog>
  `,
  styles: `
    .branch {
      margin-bottom: 1rem;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.75rem;
    }
    h2 {
      margin: 0;
      font-size: 1.15rem;
    }
    .header-actions {
      margin-left: auto;
    }
    .add-register {
      margin-top: 1rem;
    }
    .dialog-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
    }
    .register {
      margin-top: 1rem;
      padding-top: 1rem;
      border-top: 1px solid var(--p-content-border-color);
    }
    .register__head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 0.75rem;
      margin-bottom: 0.5rem;
    }
  `,
})
export class BranchesPage implements OnInit {
  private readonly api = inject(BranchesApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);
  private readonly scope = inject(BranchScope);

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);

  protected readonly branches = signal<Branch[]>([]);
  protected readonly registers = signal<Register[]>([]);
  protected readonly terminals = signal<Terminal[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly cashOpen = signal(false);
  protected readonly cashRegister = signal<Register | null>(null);
  protected readonly pairOpen = signal(false);
  protected readonly pairRegister = signal<Register | null>(null);
  protected readonly branchOpen = signal(false);
  protected readonly editingBranch = signal<Branch | null>(null);
  protected readonly registerOpen = signal(false);
  protected readonly registerBranch = signal<Branch | null>(null);
  protected readonly editingRegister = signal<Register | null>(null);
  protected readonly renameOpen = signal(false);
  protected readonly renameText = signal('');
  private renaming: Terminal | null = null;
  /** Only the latest `load()` applies its result: an older refresh never overwrites a newer one. */
  private loadGeneration = 0;

  ngOnInit(): void {
    void this.load();
  }

  protected async load(): Promise<void> {
    const generation = ++this.loadGeneration;
    this.loading.set(true);
    try {
      const [b, r, t] = await Promise.all([
        firstValueFrom(this.api.branches()),
        firstValueFrom(this.api.registers()),
        firstValueFrom(this.api.terminals()),
      ]);
      if (generation !== this.loadGeneration) return;
      this.branches.set(b);
      this.registers.set(r);
      this.terminals.set(t);
      this.error.set(null);
    } catch (e) {
      if (generation === this.loadGeneration) this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      if (generation === this.loadGeneration) this.loading.set(false);
    }
  }

  protected registersOf(branchId: string): Register[] {
    return this.registers().filter((r) => r.branch_id === branchId);
  }

  protected terminalsOf(registerId: string): Terminal[] {
    return this.terminals().filter((t) => t.register_id === registerId);
  }

  protected openBranch(b: Branch | null): void {
    this.editingBranch.set(b);
    this.branchOpen.set(true);
  }

  protected openRegister(b: Branch, r: Register | null): void {
    this.registerBranch.set(b);
    this.editingRegister.set(r);
    this.registerOpen.set(true);
  }

  protected onBranchSaved(): void {
    this.scope.invalidate();
    void this.load();
  }

  protected onRegisterSaved(r: Register): void {
    this.registers.update((l) =>
      l.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [...l, r],
    );
    this.supersedeLoad();
  }

  /** A load started before a local change would bring the old record back: a new load supersedes it. */
  private supersedeLoad(): void {
    if (this.loading()) void this.load();
  }

  protected async makeMain(b: Branch): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('admin.branches.makeMainConfirm', { name: b.name }),
    });
    if (!ok) return;
    // The previous main branch changes too: reload the whole list.
    await this.act(
      () => this.api.makeMainBranch(b),
      () => this.onBranchSaved(),
    );
  }

  protected async toggleBranch(b: Branch): Promise<void> {
    const activate = b.status !== 'ACTIVE';
    if (!activate) {
      const ok = await this.confirm.ask({
        message: this.i18n.translate('admin.branches.deactivateBranchConfirm', { name: b.name }),
        danger: true,
        acceptLabel: this.i18n.translate('admin.branches.deactivate'),
      });
      if (!ok) return;
    }
    await this.act(
      () => this.api.setBranchActive(b, activate),
      (updated) => {
        this.branches.update((l) => l.map((x) => (x.id === updated.id ? updated : x)));
        this.scope.invalidate();
        this.supersedeLoad();
      },
    );
  }

  protected async toggleRegister(r: Register): Promise<void> {
    const activate = r.status !== 'ACTIVE';
    if (!activate) {
      const ok = await this.confirm.ask({
        message: this.i18n.translate('admin.branches.deactivateRegisterConfirm', { name: r.name }),
        danger: true,
        acceptLabel: this.i18n.translate('admin.branches.deactivate'),
      });
      if (!ok) return;
    }
    // The new status applies at once (no pairing code for a register just deactivated). Deactivating also revokes
    // the register's terminals: they show as revoked at once too, even if the tree reload that confirms it fails.
    await this.act(
      () => this.api.setRegisterActive(r, activate),
      (updated) => {
        this.registers.update((l) => l.map((x) => (x.id === updated.id ? updated : x)));
        if (updated.status !== 'ACTIVE')
          this.terminals.update((l) =>
            l.map((t) =>
              t.register_id === updated.id && t.status === 'ACTIVE'
                ? { ...t, status: 'REVOKED' }
                : t,
            ),
          );
        void this.load();
      },
    );
  }

  protected openRename(t: Terminal): void {
    this.renaming = t;
    this.renameText.set(t.name);
    this.renameOpen.set(true);
  }

  protected async rename(): Promise<void> {
    const t = this.renaming;
    const name = this.renameText().trim();
    if (!t || !name) return;
    if (name === t.name) {
      this.renameOpen.set(false);
      return;
    }
    await this.act(
      () => this.api.renameTerminal(t, name),
      (updated) => {
        this.terminals.update((l) => l.map((x) => (x.id === updated.id ? updated : x)));
        this.supersedeLoad();
        if (this.renaming === t) this.renameOpen.set(false);
      },
      // The terminal changed under the dialog: close it so a retry starts from the reloaded terminal.
      () => this.renameOpen.set(false),
    );
  }

  /**
   * Runs one action; a version conflict reloads the page data (and calls `onStale`), other errors become a toast.
   * An error with an unknown outcome (network, 5xx) also reloads, since the change may have been applied.
   */
  private async act<T>(
    call: () => Observable<T>,
    done: (result: T) => void,
    onStale?: () => void,
  ): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      done(await firstValueFrom(call()));
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
    } catch (e) {
      if (isVersionConflict(e)) {
        this.toast.add({ severity: 'warn', summary: this.i18n.translate('admin.common.stale') });
        onStale?.();
        void this.load();
      } else {
        this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
        if (isTransientError(e)) void this.load();
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected async revoke(t: Terminal): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('admin.branches.terminal.revokeConfirm', { name: t.name }),
      danger: true,
      acceptLabel: this.i18n.translate('admin.branches.terminal.revoke'),
    });
    if (!ok) return;
    try {
      const updated = await firstValueFrom(this.api.revokeTerminal(t.id));
      this.terminals.update((l) => l.map((x) => (x.id === t.id ? updated : x)));
      this.supersedeLoad();
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.branches.terminal.revoked'),
        life: 3000,
      });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e) });
      if (isTransientError(e)) void this.load();
    }
  }
}
