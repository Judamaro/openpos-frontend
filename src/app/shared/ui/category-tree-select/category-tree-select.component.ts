// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  forwardRef,
  input,
  signal,
} from '@angular/core';
import { ControlValueAccessor, FormsModule, NG_VALUE_ACCESSOR } from '@angular/forms';
import { TreeNode } from 'primeng/api';
import { TreeSelectModule } from 'primeng/treeselect';
import { CategoryLike, CategoryNode, buildCategoryTree } from '@shared/catalog/category-tree';

/**
 * Single-select category picker (`p-treeselect`) fed with the flat `GET /categories` list.
 * Model value: category id or `null`. Reusable by the POS category filter.
 *
 * @example <app-category-tree-select [categories]="cats()" [(ngModel)]="categoryId" />
 */
@Component({
  selector: 'app-category-tree-select',
  imports: [FormsModule, TreeSelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => CategoryTreeSelectComponent),
      multi: true,
    },
  ],
  template: `
    <p-treeselect
      [options]="nodes()"
      [ngModel]="selectedNode()"
      (ngModelChange)="onSelect($event)"
      selectionMode="single"
      [showClear]="true"
      [filter]="true"
      [placeholder]="placeholder()"
      [inputId]="inputId()"
      [disabled]="disabled()"
      appendTo="body"
      styleClass="w-full"
      (onBlur)="onTouched()"
    />
  `,
  styles: `
    :host {
      display: block;
    }
    :host ::ng-deep .p-treeselect {
      width: 100%;
    }
  `,
})
export class CategoryTreeSelectComponent<
  T extends CategoryLike = CategoryLike,
> implements ControlValueAccessor {
  readonly categories = input<readonly T[]>([]);
  /** Ids that cannot be chosen (e.g. the category being edited and its descendants). */
  readonly disabledIds = input<ReadonlySet<string>>(new Set());
  /** Nodes deeper than this are not selectable (used to cap the parent picker). */
  readonly maxSelectableDepth = input<number>(Number.POSITIVE_INFINITY);
  readonly placeholder = input('');
  readonly inputId = input<string | undefined>(undefined);

  protected readonly disabled = signal(false);
  private readonly value = signal<string | null>(null);

  protected readonly nodes = computed<TreeNode[]>(() => {
    const blocked = this.disabledIds();
    const max = this.maxSelectableDepth();
    const map = (n: CategoryNode<T>): TreeNode => ({
      key: n.data.id,
      label: n.data.name,
      data: n.path,
      expanded: true,
      selectable: !blocked.has(n.data.id) && n.depth <= max,
      children: n.children.map(map),
    });
    return buildCategoryTree(this.categories()).map(map);
  });

  protected readonly selectedNode = computed<TreeNode | null>(() => {
    const id = this.value();
    if (!id) return null;
    const find = (list: TreeNode[]): TreeNode | null => {
      for (const n of list) {
        if (n.key === id) return n;
        const hit = find(n.children ?? []);
        if (hit) return hit;
      }
      return null;
    };
    return find(this.nodes());
  });

  private onChange: (v: string | null) => void = () => undefined;
  protected onTouched: () => void = () => undefined;

  writeValue(v: string | null): void {
    this.value.set(v ?? null);
  }
  registerOnChange(fn: (v: string | null) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(d: boolean): void {
    this.disabled.set(d);
  }

  protected onSelect(node: TreeNode | null): void {
    const id = node?.key ?? null;
    this.value.set(id);
    this.onChange(id);
  }
}
