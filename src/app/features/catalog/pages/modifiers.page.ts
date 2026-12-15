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
import { MessageModule } from 'primeng/message';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { ModifierGroup, activeOptions, ruleKey } from '@shared/catalog/modifiers';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { ConfirmService } from '@shared/ui/confirm.service';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { isZero } from '@shared/util/decimal';
import { ModifierGroupDialogComponent } from '../components/modifier-group-dialog.component';
import { ModifiersApi } from '../data/modifiers.api';

type StatusFilter = 'active' | 'archived';

/** Modifier groups (CAT-05): extras and choices the cashier picks when selling a product. */
@Component({
  selector: 'app-modifiers-page',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    SelectButtonModule,
    TableModule,
    EmptyStateComponent,
    ModifierGroupDialogComponent,
    MoneyPipe,
    PageHeaderComponent,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'catalog.modifiers.title' | transloco"
      [subtitle]="'catalog.modifiers.subtitle' | transloco"
    >
      @if (canManage()) {
        <p-button
          icon="pi pi-plus"
          [label]="'catalog.modifiers.create' | transloco"
          data-testid="modifier-group-create"
          (onClick)="open(null)"
        />
      }
    </app-page-header>

    <div class="toolbar">
      <p-selectbutton
        [options]="statusOptions()"
        optionLabel="label"
        optionValue="value"
        [allowEmpty]="false"
        [ngModel]="status()"
        (ngModelChange)="onStatus($event)"
        [ariaLabel]="'catalog.modifiers.status' | transloco"
        data-testid="modifier-status-filter"
      />
    </div>

    @if (error()) {
      <p-message severity="error">{{ error() }}</p-message>
    }
    <div class="panel">
      @if (!loading() && !items().length && !error()) {
        <app-empty-state
          icon="pi-list-check"
          [title]="
            (status() === 'active' ? 'catalog.modifiers.empty' : 'catalog.modifiers.emptyArchived')
              | transloco
          "
          [description]="status() === 'active' ? ('catalog.modifiers.emptyHint' | transloco) : ''"
        />
      } @else {
        <p-table
          [value]="items()"
          dataKey="id"
          styleClass="stack-table"
          [loading]="loading()"
          data-testid="modifier-table"
        >
          <ng-template #header>
            <tr>
              <th>{{ 'catalog.modifiers.name' | transloco }}</th>
              <th>{{ 'catalog.modifiers.rule' | transloco }}</th>
              <th>{{ 'catalog.modifiers.options' | transloco }}</th>
              <th>{{ 'catalog.modifiers.status' | transloco }}</th>
              @if (canManage()) {
                <th>
                  <span class="sr-only">{{ 'common.actions' | transloco }}</span>
                </th>
              }
            </tr>
          </ng-template>
          <ng-template #body let-g>
            <tr [attr.data-testid]="'modifier-row-' + g.name">
              <td [attr.data-label]="'catalog.modifiers.name' | transloco">
                <strong>{{ g.name }}</strong>
              </td>
              <td [attr.data-label]="'catalog.modifiers.rule' | transloco">
                {{ rule(g) }}
              </td>
              <td [attr.data-label]="'catalog.modifiers.options' | transloco">
                <span class="opts">
                  @for (o of active(g); track o.id) {
                    <span class="opt">
                      {{ o.name }}
                      @if (!zero(o.price_delta)) {
                        <small class="muted">+{{ o.price_delta | money }}</small>
                      }
                      @if (o.consumes_variant_id) {
                        <i
                          class="pi pi-box muted"
                          [title]="'catalog.modifiers.consumesTitle' | transloco"
                          aria-hidden="true"
                        ></i>
                      }
                    </span>
                  }
                </span>
              </td>
              <td [attr.data-label]="'catalog.modifiers.status' | transloco">
                <app-status-tag
                  [status]="g.status"
                  [label]="'catalog.status.' + g.status | transloco"
                />
              </td>
              @if (canManage()) {
                <td class="row-actions">
                  @if (g.status === 'ACTIVE') {
                    <p-button
                      icon="pi pi-pencil"
                      [text]="true"
                      severity="secondary"
                      [ariaLabel]="'common.edit' | transloco"
                      data-testid="modifier-edit"
                      (onClick)="open(g)"
                    />
                    <p-button
                      icon="pi pi-inbox"
                      [text]="true"
                      severity="secondary"
                      [ariaLabel]="'catalog.modifiers.archive' | transloco"
                      [title]="'catalog.modifiers.archive' | transloco"
                      data-testid="modifier-archive"
                      (onClick)="archive(g)"
                    />
                  } @else {
                    <p-button
                      icon="pi pi-replay"
                      [text]="true"
                      severity="secondary"
                      [label]="'catalog.modifiers.restore' | transloco"
                      data-testid="modifier-restore"
                      (onClick)="restore(g)"
                    />
                  }
                </td>
              }
            </tr>
          </ng-template>
        </p-table>
      }
    </div>

    <app-modifier-group-dialog
      [(visible)]="dialogOpen"
      [group]="editing()"
      (saved)="reload()"
      (stale)="reload()"
    />
  `,
  styles: `
    .opts {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 0.75rem;
    }
    .opt {
      display: inline-flex;
      gap: 0.25rem;
      align-items: baseline;
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    .row-actions {
      text-align: right;
      white-space: nowrap;
    }
  `,
})
export class ModifiersPage implements OnInit {
  private readonly api = inject(ModifiersApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(MessageService);

  protected readonly items = signal<ModifierGroup[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly status = signal<StatusFilter>('active');
  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<ModifierGroup | null>(null);

  protected readonly canManage = computed(() => this.auth.hasPermission('catalog.products.update'));
  protected readonly statusOptions = computed(() =>
    (['active', 'archived'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`catalog.modifiers.filter.${value}`),
    })),
  );
  /** Guards against an older list answer overwriting a newer one when the filter changes quickly. */
  private read = 0;

  ngOnInit(): void {
    void this.reload();
  }

  protected active(g: ModifierGroup) {
    return activeOptions(g);
  }

  protected zero(v: string): boolean {
    return isZero(v);
  }

  /** "Pick 1", "Up to 3", "1 to 2"... */
  protected rule(g: ModifierGroup): string {
    return this.i18n.translate(`catalog.modifiers.rules.${ruleKey(g)}`, {
      min: g.min_select,
      max: g.max_select,
    });
  }

  protected onStatus(s: StatusFilter): void {
    this.status.set(s);
    void this.reload();
  }

  protected open(g: ModifierGroup | null): void {
    this.editing.set(g);
    this.dialogOpen.set(true);
  }

  protected async archive(g: ModifierGroup): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('catalog.modifiers.archiveConfirm', { name: g.name }),
      danger: true,
    });
    if (!ok) return;
    await this.act(() => this.api.archive(g.id));
  }

  protected restore(g: ModifierGroup): Promise<void> {
    return this.act(() => this.api.restore(g.id));
  }

  private async act(call: () => ReturnType<ModifiersApi['archive']>): Promise<void> {
    try {
      await firstValueFrom(call());
      await this.reload();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
    }
  }

  protected async reload(): Promise<void> {
    const n = ++this.read;
    this.loading.set(true);
    try {
      const list = await firstValueFrom(this.api.list(this.status()));
      if (n !== this.read) return;
      this.items.set(list);
      this.error.set(null);
    } catch (e) {
      if (n === this.read) this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      if (n === this.read) this.loading.set(false);
    }
  }
}
