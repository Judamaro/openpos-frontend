// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { CheckboxModule } from 'primeng/checkbox';
import { TooltipModule } from 'primeng/tooltip';
import { PermissionInfo } from '../data/models';
import {
  PermissionGroup,
  groupPermissions,
  groupState,
  toggleGroup,
  togglePermission,
} from '../data/permission-matrix';

/** Permission matrix grouped by module: a checkbox per permission, select-all per module, sensitive ones flagged. */
@Component({
  selector: 'app-permission-matrix',
  imports: [FormsModule, TranslocoPipe, CheckboxModule, TooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="matrix" data-testid="permission-matrix">
      @for (g of groups(); track g.module) {
        <section class="group">
          <header>
            <p-checkbox
              [binary]="true"
              [ngModel]="state(g) === 'all'"
              [indeterminate]="state(g) === 'some'"
              [disabled]="readonly()"
              [inputId]="'mod-' + g.module"
              [attr.data-testid]="'mod-' + g.module"
              (onChange)="selected.set(toggleAll(g))"
            />
            <label [for]="'mod-' + g.module">{{ moduleLabel(g.module) | transloco }}</label>
            <small class="count">{{ count(g) }}/{{ g.permissions.length }}</small>
          </header>
          <ul>
            @for (p of g.permissions; track p.code) {
              <li>
                <p-checkbox
                  [binary]="true"
                  [ngModel]="selected().has(p.code)"
                  [disabled]="readonly()"
                  [inputId]="'perm-' + p.code"
                  [attr.data-testid]="'perm-' + p.code"
                  (onChange)="selected.set(toggle(p.code))"
                />
                <label [for]="'perm-' + p.code">
                  <code>{{ p.code }}</code>
                  @if (p.is_sensitive) {
                    <i
                      class="pi pi-exclamation-triangle sensitive"
                      [pTooltip]="'admin.roles.sensitiveHint' | transloco"
                      tooltipPosition="top"
                      [attr.aria-label]="'admin.roles.sensitive' | transloco"
                    ></i>
                  }
                  <small>{{ p.description }}</small>
                </label>
              </li>
            }
          </ul>
        </section>
      }
    </div>
  `,
  styles: `
    .matrix {
      display: grid;
      gap: 0.75rem;
      grid-template-columns: repeat(auto-fill, minmax(20rem, 1fr));
    }
    .group {
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      padding: 0.75rem;
    }
    header {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-weight: 600;
      margin-bottom: 0.5rem;
    }
    .count {
      margin-left: auto;
      color: var(--p-text-muted-color);
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    li {
      display: flex;
      gap: 0.5rem;
      align-items: flex-start;
    }
    li label {
      display: flex;
      flex-direction: column;
      cursor: pointer;
    }
    li small {
      color: var(--p-text-muted-color);
    }
    .sensitive {
      color: var(--app-warn-text);
      margin-left: 0.25rem;
    }
  `,
})
export class PermissionMatrixComponent {
  readonly catalog = input<PermissionInfo[]>([]);
  readonly selected = model<ReadonlySet<string>>(new Set());
  readonly readonly = input(false);

  protected readonly groups = computed(() => groupPermissions(this.catalog()));

  protected state(g: PermissionGroup) {
    return groupState(this.selected(), g);
  }
  protected count(g: PermissionGroup): number {
    return g.permissions.filter((p) => this.selected().has(p.code)).length;
  }
  protected toggle(code: string) {
    return togglePermission(this.selected(), code);
  }
  protected toggleAll(g: PermissionGroup) {
    return toggleGroup(this.selected(), g);
  }
  protected moduleLabel(module: string): string {
    return `admin.roles.modules.${module}`;
  }
}
