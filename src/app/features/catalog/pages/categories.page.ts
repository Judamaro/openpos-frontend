// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService, TreeNode } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TagModule } from 'primeng/tag';
import { TreeModule } from 'primeng/tree';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import {
  Category,
  CategoryNode,
  buildCategoryTree,
  canAddChild,
} from '@shared/catalog/category-tree';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { ConfirmService } from '@shared/ui/confirm.service';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { CategoryDialogComponent } from '../components/category-dialog.component';
import { CategoriesApi } from '../data/categories.api';
import { TaxProfile } from '../data/models';
import { TaxesApi } from '../data/taxes.api';

/** Category tree (up to 4 levels). */
@Component({
  selector: 'app-categories-page',
  imports: [
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    TagModule,
    TreeModule,
    EmptyStateComponent,
    PageHeaderComponent,
    CategoryDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'catalog.categories.title' | transloco"
      [subtitle]="'catalog.categories.subtitle' | transloco"
    >
      @if (canManage()) {
        <p-button
          icon="pi pi-plus"
          [label]="'catalog.categories.createRoot' | transloco"
          data-testid="category-create"
          (onClick)="open(null, null)"
        />
      }
    </app-page-header>
    @if (error()) {
      <p-message severity="error">{{ error() }}</p-message>
    }
    <div class="panel">
      @if (!loading() && !items().length && !error()) {
        <app-empty-state
          icon="pi-sitemap"
          [title]="'catalog.categories.empty' | transloco"
          [description]="'catalog.categories.emptyHint' | transloco"
        />
      } @else {
        <p-tree
          [value]="nodes()"
          [loading]="loading()"
          styleClass="category-tree"
          data-testid="category-tree"
        >
          <ng-template #node let-node>
            <div class="cat-row" [attr.data-testid]="'category-row-' + node.label">
              <span
                class="cat-dot"
                [style.background]="node.data.data.color ?? 'transparent'"
                [class.cat-dot--empty]="!node.data.data.color"
                aria-hidden="true"
              ></span>
              <span class="cat-name">{{ node.label }}</span>
              <code class="cat-prefix">{{ node.data.data.code_prefix }}</code>
              @if (node.data.data.tax_profile_id) {
                <small class="field-hint">{{ profileName(node.data.data.tax_profile_id) }}</small>
              }
              @if (node.data.data.status === 'ARCHIVED') {
                <p-tag severity="secondary" [value]="'catalog.status.ARCHIVED' | transloco" />
              }
              @if (canManage()) {
                <span class="cat-actions">
                  <p-button
                    icon="pi pi-plus"
                    [text]="true"
                    severity="secondary"
                    [disabled]="!canAdd(node.data)"
                    [title]="
                      (canAdd(node.data)
                        ? 'catalog.categories.addChild'
                        : 'catalog.categories.depthReached'
                      ) | transloco
                    "
                    [ariaLabel]="'catalog.categories.addChild' | transloco"
                    (onClick)="open(null, node.data.data.id)"
                  />
                  <p-button
                    icon="pi pi-pencil"
                    [text]="true"
                    severity="secondary"
                    [ariaLabel]="'common.edit' | transloco"
                    (onClick)="open(node.data.data, null)"
                  />
                  <p-button
                    icon="pi pi-trash"
                    [text]="true"
                    severity="danger"
                    [ariaLabel]="'common.delete' | transloco"
                    (onClick)="remove(node.data.data)"
                  />
                </span>
              }
            </div>
          </ng-template>
        </p-tree>
      }
    </div>
    <app-category-dialog
      [(visible)]="dialogOpen"
      [category]="editing()"
      [parentId]="newParent()"
      [categories]="items()"
      [profiles]="profiles()"
      (saved)="reload()"
      (stale)="reload()"
    />
  `,
  styles: `
    .cat-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
      min-height: 2.25rem;
    }
    .cat-dot {
      width: 0.75rem;
      height: 0.75rem;
      border-radius: 50%;
      flex: none;
    }
    .cat-dot--empty {
      border: 1px dashed var(--p-content-border-color);
    }
    .cat-name {
      font-weight: 500;
    }
    .cat-prefix {
      color: var(--p-text-muted-color);
    }
    .cat-actions {
      margin-left: auto;
      display: inline-flex;
    }
  `,
})
export class CategoriesPage implements OnInit {
  private readonly api = inject(CategoriesApi);
  private readonly taxes = inject(TaxesApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(MessageService);

  protected readonly items = signal<Category[]>([]);
  protected readonly profiles = signal<TaxProfile[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<Category | null>(null);
  protected readonly newParent = signal<string | null>(null);

  protected readonly canManage = computed(() =>
    this.auth.hasPermission('catalog.categories.manage'),
  );
  protected readonly nodes = computed<TreeNode[]>(() => {
    const map = (n: CategoryNode): TreeNode => ({
      key: n.data.id,
      label: n.data.name,
      data: n,
      expanded: true,
      children: n.children.map(map),
    });
    return buildCategoryTree(this.items()).map(map);
  });

  ngOnInit(): void {
    void this.reload();
    if (this.auth.hasPermission('settings.taxes.manage'))
      firstValueFrom(this.taxes.profiles())
        .then((p) => this.profiles.set(p))
        .catch(() => undefined);
  }

  protected canAdd(n: CategoryNode): boolean {
    return canAddChild(n);
  }

  protected profileName(id: string): string {
    return this.profiles().find((p) => p.id === id)?.name ?? '';
  }

  protected open(category: Category | null, parentId: string | null): void {
    this.editing.set(category);
    this.newParent.set(parentId);
    this.dialogOpen.set(true);
  }

  protected async remove(c: Category): Promise<void> {
    const ok = await this.confirm.ask({
      message: this.i18n.translate('catalog.categories.deleteConfirm', { name: c.name }),
      danger: true,
    });
    if (!ok) return;
    try {
      await firstValueFrom(this.api.delete(c.id));
      await this.reload();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: apiErrorMessage(this.i18n, e), life: 6000 });
    }
  }

  protected async reload(): Promise<void> {
    this.loading.set(true);
    try {
      this.items.set(await firstValueFrom(this.api.list()));
      this.error.set(null);
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    } finally {
      this.loading.set(false);
    }
  }
}
