// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { catchError, firstValueFrom, of } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { ConfirmService } from '@shared/ui/confirm.service';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { LocalPrinterPanelComponent } from '../components/local-printer-panel.component';
import { PrinterDialogComponent } from '../components/printer-dialog.component';
import { BranchesApi } from '../data/branches.api';
import { Branch } from '../data/models';
import { PrintTemplate, Printer } from '../data/platform.models';
import { PrintingApi } from '../data/printing.api';

/** TIC-01: printers and print templates. */
@Component({
  selector: 'app-printing-page',
  imports: [
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusTagComponent,
    PrinterDialogComponent,
    LocalPrinterPanelComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.printing.title' | transloco"
      [subtitle]="'admin.printing.subtitle' | transloco"
    />
    @if (error()) {
      <p-message severity="error" class="block" data-testid="printing-error">{{
        error()
      }}</p-message>
    }

    <section class="section" aria-labelledby="printers-h">
      <div class="section__head">
        <h2 id="printers-h">{{ 'admin.printing.printers.title' | transloco }}</h2>
        @if (canManage()) {
          <p-button
            type="button"
            icon="pi pi-plus"
            [label]="'admin.printing.printers.create' | transloco"
            data-testid="printer-create"
            (onClick)="openPrinter(null)"
          />
        }
      </div>
      <div class="panel">
        <p-table [value]="printers()" dataKey="id" styleClass="stack-table" [loading]="loading()">
          <ng-template #header>
            <tr>
              <th scope="col">{{ 'admin.printing.printers.name' | transloco }}</th>
              <th scope="col">{{ 'admin.printing.printers.connection' | transloco }}</th>
              <th scope="col">{{ 'admin.printing.printers.address' | transloco }}</th>
              <th scope="col">{{ 'admin.printing.paperWidth' | transloco }}</th>
              <th scope="col">{{ 'admin.common.statusLabel' | transloco }}</th>
              <th scope="col">
                <span class="sr-only">{{ 'common.actions' | transloco }}</span>
              </th>
            </tr>
          </ng-template>
          <ng-template #body let-p>
            <tr data-testid="printer-row">
              <td [attr.data-label]="'admin.printing.printers.name' | transloco">{{ p.name }}</td>
              <td [attr.data-label]="'admin.printing.printers.connection' | transloco">
                {{ 'admin.printing.connections.' + p.connection_type | transloco }}
              </td>
              <td [attr.data-label]="'admin.printing.printers.address' | transloco">
                {{ p.address ?? '—' }}
              </td>
              <td [attr.data-label]="'admin.printing.paperWidth' | transloco">
                {{ p.paper_width }} mm ({{ p.columns }})
              </td>
              <td [attr.data-label]="'admin.common.statusLabel' | transloco">
                <app-status-tag
                  [status]="p.status"
                  [label]="'admin.printing.printers.status.' + p.status | transloco"
                />
              </td>
              <td>
                @if (canManage()) {
                  <div class="row-actions">
                    <p-button
                      icon="pi pi-pencil"
                      [text]="true"
                      severity="secondary"
                      [ariaLabel]="'common.edit' | transloco"
                      (onClick)="openPrinter(p)"
                    />
                    <p-button
                      icon="pi pi-trash"
                      [text]="true"
                      severity="danger"
                      [ariaLabel]="'common.delete' | transloco"
                      (onClick)="deletePrinter(p)"
                    />
                  </div>
                }
              </td>
            </tr>
          </ng-template>
          <ng-template #emptymessage
            ><tr>
              <td colspan="100" class="table-empty">
                @if (!loading()) {
                  <app-empty-state
                    icon="pi-print"
                    [title]="'admin.printing.printers.empty' | transloco"
                  />
                }
              </td></tr
          ></ng-template>
        </p-table>
      </div>
    </section>

    <section class="section" aria-labelledby="local-printer-h">
      <div class="section__head">
        <h2 id="local-printer-h">{{ 'printing.direct.title' | transloco }}</h2>
      </div>
      <app-local-printer-panel [printers]="printers()" [templates]="templates()" />
    </section>

    <section class="section" aria-labelledby="templates-h">
      <div class="section__head">
        <h2 id="templates-h">{{ 'admin.printing.templates.title' | transloco }}</h2>
        @if (canManage()) {
          <p-button
            type="button"
            icon="pi pi-plus"
            [label]="'admin.printing.templates.create' | transloco"
            data-testid="template-create"
            (onClick)="newTemplate()"
          />
        }
      </div>
      <div class="panel">
        <p-table [value]="templates()" dataKey="id" styleClass="stack-table" [loading]="loading()">
          <ng-template #header>
            <tr>
              <th scope="col">{{ 'admin.printing.templates.name' | transloco }}</th>
              <th scope="col">{{ 'admin.printing.templates.type' | transloco }}</th>
              <th scope="col">{{ 'admin.printing.paperWidth' | transloco }}</th>
              <th scope="col">{{ 'admin.printing.templates.default' | transloco }}</th>
              <th scope="col">
                <span class="sr-only">{{ 'common.actions' | transloco }}</span>
              </th>
            </tr>
          </ng-template>
          <ng-template #body let-t>
            <tr data-testid="template-row">
              <td [attr.data-label]="'admin.printing.templates.name' | transloco">{{ t.name }}</td>
              <td [attr.data-label]="'admin.printing.templates.type' | transloco">
                {{ 'admin.printing.templateTypes.' + t.type | transloco }}
              </td>
              <td [attr.data-label]="'admin.printing.paperWidth' | transloco">
                {{ t.paper_width }} mm
              </td>
              <td [attr.data-label]="'admin.printing.templates.default' | transloco">
                @if (t.is_default) {
                  <app-status-tag
                    status="ACTIVE"
                    [label]="'admin.printing.templates.isDefault' | transloco"
                  />
                } @else {
                  —
                }
              </td>
              <td>
                <div class="row-actions">
                  <a
                    pButton
                    [routerLink]="['/admin/printing/templates', t.id]"
                    [text]="true"
                    severity="secondary"
                    [attr.aria-label]="'common.edit' | transloco"
                    data-testid="template-edit"
                  >
                    <i class="pi pi-pencil" aria-hidden="true"></i>
                  </a>
                  @if (canManage()) {
                    @if (!t.is_default) {
                      <p-button
                        icon="pi pi-star"
                        [text]="true"
                        severity="secondary"
                        [ariaLabel]="'admin.printing.templates.setDefault' | transloco"
                        data-testid="template-default"
                        (onClick)="setDefault(t)"
                      />
                    }
                    <p-button
                      icon="pi pi-trash"
                      [text]="true"
                      severity="danger"
                      [ariaLabel]="'common.delete' | transloco"
                      (onClick)="deleteTemplate(t)"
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
                  <app-empty-state
                    icon="pi-file"
                    [title]="'admin.printing.templates.empty' | transloco"
                  />
                }
              </td></tr
          ></ng-template>
        </p-table>
      </div>
    </section>

    <app-printer-dialog
      [(visible)]="printerOpen"
      [printer]="editingPrinter()"
      [branches]="branches()"
      (saved)="reload()"
      (stale)="reload()"
    />
  `,
  styles: `
    .section {
      margin-bottom: 2rem;
    }
    .section__head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
    }
    h2 {
      margin: 0;
      font-size: 1.15rem;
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
export class PrintingPage implements OnInit {
  private readonly api = inject(PrintingApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly auth = inject(AuthStore);
  private readonly confirm = inject(ConfirmService);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);

  protected readonly printers = signal<Printer[]>([]);
  protected readonly templates = signal<PrintTemplate[]>([]);
  protected readonly branches = signal<Branch[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly printerOpen = signal(false);
  protected readonly editingPrinter = signal<Printer | null>(null);
  protected readonly canManage = computed(() =>
    this.auth.hasPermission('settings.printing.manage'),
  );

  ngOnInit(): void {
    void this.reload();
    void firstValueFrom(
      this.branchesApi.branches().pipe(catchError(() => of([] as Branch[]))),
    ).then((b) => this.branches.set(b));
  }

  protected openPrinter(p: Printer | null): void {
    this.editingPrinter.set(p);
    this.printerOpen.set(true);
  }

  protected newTemplate(): void {
    void this.router.navigate(['/admin/printing/templates/new']);
  }

  protected async reload(): Promise<void> {
    this.loading.set(true);
    try {
      const [p, t] = await Promise.all([
        firstValueFrom(this.api.printers()),
        firstValueFrom(this.api.templates()),
      ]);
      this.printers.set(p);
      this.templates.set(t);
      this.error.set(null);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.loading.set(false);
    }
  }

  protected async deletePrinter(p: Printer): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('admin.printing.printers.deleteConfirm', { name: p.name }),
      danger: true,
    });
    if (!ok) return;
    try {
      await firstValueFrom(this.api.deletePrinter(p.id));
      await this.reload();
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }

  protected async deleteTemplate(t: PrintTemplate): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('admin.printing.templates.deleteConfirm', { name: t.name }),
      danger: true,
    });
    if (!ok) return;
    try {
      await firstValueFrom(this.api.deleteTemplate(t.id));
      await this.reload();
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }

  /** Marking a template as default clears the default flag of the others of the same type/width (server side). */
  protected async setDefault(t: PrintTemplate): Promise<void> {
    try {
      await firstValueFrom(this.api.updateTemplate(t.id, { is_default: true }, t.version));
      await this.reload();
    } catch (e) {
      if (isVersionConflict(e)) await this.reload();
      this.error.set(
        isVersionConflict(e)
          ? this.i18n.translate('admin.common.stale')
          : apiErrorMessage(this.i18n, e),
      );
    }
  }
}
