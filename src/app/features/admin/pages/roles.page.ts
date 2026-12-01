// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { AuthStore } from '@core/auth/auth.store';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { RoleEditorDialogComponent } from '../components/role-editor-dialog.component';
import { Role } from '../data/models';
import { RolesStore } from '../state/roles.store';

/** CFG-02: roles list and editor with permission matrix. */
@Component({
  selector: 'app-roles-page',
  imports: [
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TableModule,
    TagModule,
    EmptyStateComponent,
    PageHeaderComponent,
    RoleEditorDialogComponent,
  ],
  providers: [RolesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.roles.title' | transloco"
      [subtitle]="'admin.roles.subtitle' | transloco"
    >
      @if (canManage()) {
        <p-button
          icon="pi pi-plus"
          [label]="'admin.roles.create' | transloco"
          data-testid="role-create"
          (onClick)="open(null)"
        />
      }
    </app-page-header>

    @if (store.failed()) {
      <p-message severity="error">{{ 'admin.common.loadError' | transloco }}</p-message>
    }

    <div class="panel">
      <p-table
        [value]="store.roles()"
        dataKey="id"
        styleClass="stack-table"
        [loading]="store.loading()"
      >
        <ng-template #header>
          <tr>
            <th>{{ 'admin.roles.name' | transloco }}</th>
            <th>{{ 'admin.roles.code' | transloco }}</th>
            <th>{{ 'admin.roles.permissions' | transloco }}</th>
            <th>{{ 'admin.roles.userCount' | transloco }}</th>
            <th></th>
          </tr>
        </ng-template>
        <ng-template #body let-r>
          <tr [attr.data-testid]="'role-row-' + r.code">
            <td [attr.data-label]="'admin.roles.name' | transloco">
              {{ r.name }}
              @if (r.is_system) {
                <p-tag severity="info" [value]="'admin.roles.system' | transloco" />
              }
            </td>
            <td [attr.data-label]="'admin.roles.code' | transloco">
              <code>{{ r.code }}</code>
            </td>
            <td [attr.data-label]="'admin.roles.permissions' | transloco">
              {{ r.permissions.length }}
            </td>
            <td [attr.data-label]="'admin.roles.userCount' | transloco">{{ r.user_count }}</td>
            <td>
              <div class="row-actions">
                <p-button
                  [icon]="canManage() && r.code !== 'admin' ? 'pi pi-pencil' : 'pi pi-eye'"
                  [text]="true"
                  severity="secondary"
                  [ariaLabel]="'common.edit' | transloco"
                  (onClick)="open(r)"
                />
              </div>
            </td>
          </tr>
        </ng-template>
        <ng-template #emptymessage
          ><tr>
            <td colspan="100" class="table-empty">
              @if (!store.loading()) {
                <app-empty-state icon="pi-shield" [title]="'admin.roles.empty' | transloco" />
              }
            </td></tr
        ></ng-template>
      </p-table>
    </div>

    <app-role-editor-dialog
      [(visible)]="editorOpen"
      [role]="editing()"
      [roles]="store.roles()"
      [catalog]="store.catalog()"
      (saved)="reload()"
      (deleted)="reload()"
    />
  `,
})
export class RolesPage implements OnInit {
  protected readonly store = inject(RolesStore);
  private readonly auth = inject(AuthStore);

  protected readonly editorOpen = signal(false);
  protected readonly editing = signal<Role | null>(null);
  protected readonly canManage = computed(() => this.auth.hasPermission('roles.manage'));

  ngOnInit(): void {
    void this.store.load();
  }

  protected open(role: Role | null): void {
    this.editing.set(role);
    this.editorOpen.set(true);
  }

  protected reload(): void {
    void this.store.load();
  }
}
