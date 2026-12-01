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
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { ColorPickerModule } from 'primeng/colorpicker';
import { DialogModule } from 'primeng/dialog';
import { FluidModule } from 'primeng/fluid';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import {
  Category,
  MAX_CATEGORY_DEPTH,
  buildCategoryTree,
  flattenCategoryTree,
  subtreeHeight,
  subtreeIds,
} from '@shared/catalog/category-tree';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { CategoryTreeSelectComponent } from '@shared/ui/category-tree-select/category-tree-select.component';
import { uuid7 } from '@shared/util/uuid7';
import { CategoriesApi } from '../data/categories.api';
import { ItemStatus, TaxProfile, UpdateCategoryRequest } from '../data/models';
import { mapSaveError } from '../data/save-error';

/** Create / edit / move a category (CAT-01). For a new one, `parentId` pre-selects the parent. */
@Component({
  selector: 'app-category-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    ColorPickerModule,
    DialogModule,
    FluidModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    ToggleSwitchModule,
    CategoryTreeSelectComponent,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="(category() ? 'catalog.categories.edit' : 'catalog.categories.create') | transloco"
      [style]="{ width: '36rem' }"
      [breakpoints]="breakpoints"
    >
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="category-error">{{ error() }}</p-message>
          }
          <div class="form-field">
            <label for="cat-name">{{ 'catalog.categories.name' | transloco }}</label>
            <input
              pInputText
              id="cat-name"
              formControlName="name"
              maxlength="100"
              data-testid="category-name"
            />
            <app-field-error [control]="form.controls.name" />
          </div>
          <div class="form-field">
            <label for="cat-parent">{{ 'catalog.categories.parent' | transloco }}</label>
            <app-category-tree-select
              inputId="cat-parent"
              formControlName="parent_id"
              [categories]="categories()"
              [disabledIds]="blockedIds()"
              [maxSelectableDepth]="maxParentDepth()"
              [placeholder]="'catalog.categories.noParent' | transloco"
            />
            <small class="field-hint">{{
              'catalog.categories.maxDepth' | transloco: { n: maxDepth }
            }}</small>
            <app-field-error [control]="form.controls.parent_id" />
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="cat-prefix">{{ 'catalog.categories.codePrefix' | transloco }}</label>
              <input pInputText id="cat-prefix" formControlName="code_prefix" maxlength="10" />
              <small class="field-hint">{{
                'catalog.categories.codePrefixHint' | transloco
              }}</small>
              <app-field-error [control]="form.controls.code_prefix" />
            </div>
            <div class="form-field">
              <label for="cat-order">{{ 'catalog.categories.sortOrder' | transloco }}</label>
              <p-inputnumber
                inputId="cat-order"
                formControlName="sort_order"
                [min]="0"
                [useGrouping]="false"
              />
            </div>
          </div>
          <div class="form-field">
            <label for="cat-tax">{{ 'catalog.categories.taxProfile' | transloco }}</label>
            <p-select
              inputId="cat-tax"
              formControlName="tax_profile_id"
              [options]="profiles()"
              optionLabel="name"
              optionValue="id"
              [showClear]="true"
              [placeholder]="'catalog.categories.inheritTax' | transloco"
              appendTo="body"
            />
            <app-field-error [control]="form.controls.tax_profile_id" />
          </div>
          <div class="form-field">
            <label for="cat-color">{{ 'catalog.categories.color' | transloco }}</label>
            <div class="color-row">
              <p-colorpicker
                inputId="cat-color"
                formControlName="color"
                format="hex"
                appendTo="body"
              />
              @if (form.controls.color.value) {
                <code>#{{ form.controls.color.value }}</code>
                <p-button
                  type="button"
                  icon="pi pi-times"
                  [text]="true"
                  severity="secondary"
                  [ariaLabel]="'common.remove' | transloco"
                  (onClick)="form.controls.color.setValue(null)"
                />
              }
            </div>
          </div>
          @if (category()) {
            <div class="switch-row">
              <p-toggleswitch inputId="cat-active" formControlName="active" />
              <label for="cat-active">{{ 'catalog.categories.active' | transloco }}</label>
            </div>
          }
          <div class="actions">
            <span class="spacer"></span>
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              (onClick)="visible.set(false)"
            />
            <p-button
              type="submit"
              [label]="'common.save' | transloco"
              [loading]="busy()"
              data-testid="category-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .switch-row,
    .actions,
    .color-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class CategoryDialogComponent {
  private readonly api = inject(CategoriesApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly category = input<Category | null>(null);
  /** Parent preselected when creating a child. */
  readonly parentId = input<string | null>(null);
  readonly categories = input<Category[]>([]);
  readonly profiles = input<TaxProfile[]>([]);
  readonly saved = output<Category>();
  readonly stale = output<void>();

  protected readonly maxDepth = MAX_CATEGORY_DEPTH;
  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  /** Descendants (and itself) cannot be chosen as parent when editing. */
  protected readonly blockedIds = computed<ReadonlySet<string>>(() => {
    const c = this.category();
    return c ? subtreeIds(this.categories(), c.id) : new Set<string>();
  });
  /** Deepest allowed parent level: leaves room for the edited category's own subtree. */
  protected readonly maxParentDepth = computed(() => {
    const c = this.category();
    if (!c) return MAX_CATEGORY_DEPTH - 1;
    const node = flattenCategoryTree(buildCategoryTree(this.categories())).find(
      (n) => n.data.id === c.id,
    );
    return MAX_CATEGORY_DEPTH - (node ? subtreeHeight(node) : 1);
  });

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    parent_id: new FormControl<string | null>(null),
    code_prefix: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(10)] }),
    sort_order: new FormControl<number | null>(0),
    tax_profile_id: new FormControl<string | null>(null),
    /** Hex without `#` (what `p-colorpicker` emits). */
    color: new FormControl<string | null>(null),
    active: new FormControl(true, { nonNullable: true }),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      const c = this.category();
      this.error.set(null);
      this.form.reset({
        name: c?.name ?? '',
        parent_id: c ? c.parent_id : this.parentId(),
        code_prefix: c?.code_prefix ?? '',
        sort_order: c?.sort_order ?? 0,
        tax_profile_id: c?.tax_profile_id ?? null,
        color: c?.color ? c.color.replace(/^#/, '') : null,
        active: (c?.status ?? 'ACTIVE') === 'ACTIVE',
      });
    });
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    const existing = this.category();
    const color = v.color ? `#${v.color.replace(/^#/, '')}` : null;
    this.busy.set(true);
    this.error.set(null);
    try {
      let result: Category;
      if (existing) {
        const body: UpdateCategoryRequest = {};
        if (v.name.trim() !== existing.name) body.name = v.name.trim();
        if (v.parent_id !== existing.parent_id) body.parent_id = v.parent_id;
        if (v.code_prefix.trim() && v.code_prefix.trim() !== existing.code_prefix)
          body.code_prefix = v.code_prefix.trim();
        if (v.tax_profile_id !== existing.tax_profile_id) body.tax_profile_id = v.tax_profile_id;
        if ((v.sort_order ?? 0) !== existing.sort_order) body.sort_order = v.sort_order ?? 0;
        if ((color?.toLowerCase() ?? null) !== (existing.color?.toLowerCase() ?? null))
          body.color = color;
        const status: ItemStatus = v.active ? 'ACTIVE' : 'ARCHIVED';
        if (status !== existing.status) body.status = status;
        if (!Object.keys(body).length) {
          this.visible.set(false);
          return;
        }
        result = await firstValueFrom(this.api.update(existing.id, body, existing.version));
      } else {
        result = await firstValueFrom(
          this.api.create({
            id: uuid7(),
            name: v.name.trim(),
            parent_id: v.parent_id,
            code_prefix: v.code_prefix.trim() || null,
            tax_profile_id: v.tax_profile_id,
            sort_order: v.sort_order ?? 0,
            color,
          }),
        );
      }
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
      this.saved.emit(result);
      this.visible.set(false);
    } catch (e) {
      const r = mapSaveError(this.form, e, this.i18n, { CATEGORY_DEPTH_EXCEEDED: 'parent_id' });
      this.error.set(r.banner);
      if (r.stale) this.stale.emit();
    } finally {
      this.busy.set(false);
    }
  }
}
