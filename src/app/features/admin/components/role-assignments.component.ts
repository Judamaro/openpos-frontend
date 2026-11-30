// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { Branch, Role, RoleAssignmentInput } from '../data/models';

/** Edits the role assignments of a user: role + optional branch scope (null = all branches). */
@Component({
  selector: 'app-role-assignments',
  imports: [FormsModule, TranslocoPipe, ButtonModule, SelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rows" data-testid="role-assignments">
      @for (a of value(); track $index; let i = $index) {
        <div class="row">
          <p-select
            [ngModel]="a.role_id"
            (ngModelChange)="patch(i, { role_id: $event })"
            [options]="roles()"
            optionLabel="name"
            optionValue="id"
            [placeholder]="'admin.users.role' | transloco"
            [disabled]="disabled()"
            [attr.data-testid]="'role-select-' + i"
            [ariaLabel]="'admin.users.role' | transloco"
            appendTo="body"
          />
          @if (branches().length) {
            <p-select
              [ngModel]="a.branch_id"
              (ngModelChange)="patch(i, { branch_id: $event })"
              [options]="branchOptions()"
              optionLabel="label"
              optionValue="id"
              [disabled]="disabled()"
              [ariaLabel]="'admin.users.branchScope' | transloco"
              appendTo="body"
            />
          }
          @if (!disabled()) {
            <p-button
              type="button"
              icon="pi pi-trash"
              severity="danger"
              [text]="true"
              [ariaLabel]="'common.remove' | transloco"
              (onClick)="remove(i)"
            />
          }
        </div>
      } @empty {
        <small class="field-hint">{{ 'admin.users.noRoles' | transloco }}</small>
      }
      @if (!disabled()) {
        <div>
          <p-button
            type="button"
            icon="pi pi-plus"
            severity="secondary"
            [outlined]="true"
            size="small"
            [label]="'admin.users.addRole' | transloco"
            data-testid="add-role"
            (onClick)="add()"
          />
        </div>
      }
    </div>
  `,
  styles: `
    .rows {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .row {
      display: grid;
      grid-template-columns: 1fr 1fr auto;
      gap: 0.5rem;
      align-items: center;
    }
    @media (max-width: 767px) {
      .row {
        grid-template-columns: 1fr auto;
      }
    }
  `,
})
export class RoleAssignmentsComponent {
  readonly value = model<RoleAssignmentInput[]>([]);
  readonly roles = input<Role[]>([]);
  readonly branches = input<Branch[]>([]);
  readonly disabled = input(false);

  protected readonly branchOptions = computed(() => [
    { id: null as string | null, label: '—' },
    ...this.branches().map((b) => ({ id: b.id as string | null, label: b.name })),
  ]);

  protected add(): void {
    this.value.update((v) => [...v, { role_id: '', branch_id: null }]);
  }

  protected remove(i: number): void {
    this.value.update((v) => v.filter((_, idx) => idx !== i));
  }

  protected patch(i: number, p: Partial<RoleAssignmentInput>): void {
    this.value.update((v) => v.map((a, idx) => (idx === i ? { ...a, ...p } : a)));
  }
}
