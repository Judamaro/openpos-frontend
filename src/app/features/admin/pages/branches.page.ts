// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { firstValueFrom } from 'rxjs';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { ConfirmService } from '@shared/ui/confirm.service';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { CashSettingsDialogComponent } from '../components/cash-settings-dialog.component';
import { PairingDialogComponent } from '../components/pairing-dialog.component';
import { BranchesApi } from '../data/branches.api';
import { Branch, Register, Terminal } from '../data/models';

/** CFG-04: branches -> registers -> terminals (read-only tree) + cash settings, pairing codes and revoke. */
@Component({
  selector: 'app-branches-page',
  imports: [
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    TagModule,
    DateTzPipe,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
    CashSettingsDialogComponent,
    PairingDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.branches.title' | transloco"
      [subtitle]="'admin.branches.subtitle' | transloco"
    />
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
        </header>
        @if (b.address) {
          <small class="field-hint">{{ b.address }}</small>
        }
        @for (r of registersOf(b.id); track r.id) {
          <article class="register">
            <div class="register__head">
              <div>
                <strong>{{ r.name }}</strong> <code>{{ r.code }}</code>
                <div class="field-hint">
                  {{ 'admin.branches.ticketPrefix' | transloco }}:
                  <code>{{ r.ticket_prefix }}</code> ·
                  {{ 'admin.branches.nextTicket' | transloco }}: {{ r.next_ticket_number }}
                </div>
              </div>
              <div class="row-actions">
                <p-button
                  icon="pi pi-sliders-h"
                  severity="secondary"
                  [outlined]="true"
                  [label]="'admin.branches.cash.open' | transloco"
                  [attr.data-testid]="'cash-settings-' + r.code"
                  (onClick)="cashRegister.set(r); cashOpen.set(true)"
                />
                <p-button
                  icon="pi pi-link"
                  [label]="'admin.branches.pairing.generate' | transloco"
                  [attr.data-testid]="'pairing-' + r.code"
                  (onClick)="pairRegister.set(r); pairOpen.set(true)"
                />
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
      </section>
    }

    <app-cash-settings-dialog [(visible)]="cashOpen" [register]="cashRegister()" />
    <app-pairing-dialog [(visible)]="pairOpen" [register]="pairRegister()" />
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

  protected readonly branches = signal<Branch[]>([]);
  protected readonly registers = signal<Register[]>([]);
  protected readonly terminals = signal<Terminal[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly cashOpen = signal(false);
  protected readonly cashRegister = signal<Register | null>(null);
  protected readonly pairOpen = signal(false);
  protected readonly pairRegister = signal<Register | null>(null);

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    try {
      const [b, r, t] = await Promise.all([
        firstValueFrom(this.api.branches()),
        firstValueFrom(this.api.registers()),
        firstValueFrom(this.api.terminals()),
      ]);
      this.branches.set(b);
      this.registers.set(r);
      this.terminals.set(t);
      this.error.set(null);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.loading.set(false);
    }
  }

  protected registersOf(branchId: string): Register[] {
    return this.registers().filter((r) => r.branch_id === branchId);
  }

  protected terminalsOf(registerId: string): Terminal[] {
    return this.terminals().filter((t) => t.register_id === registerId);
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
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.branches.terminal.revoked'),
        life: 3000,
      });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e) });
    }
  }
}
