// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { SelectModule } from 'primeng/select';
import { BranchScope } from '@shared/state/branch-scope';

/** Toolbar branch selector; renders nothing unless the user can see several branches. */
@Component({
  selector: 'app-branch-select',
  imports: [FormsModule, SelectModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (scope.canChoose()) {
      <p-select
        [options]="scope.branches()"
        optionLabel="name"
        optionValue="id"
        [ngModel]="scope.branchId()"
        (ngModelChange)="scope.select($event)"
        [ariaLabel]="'inventory.branch' | transloco"
        appendTo="body"
        data-testid="branch-select"
      />
    }
  `,
})
export class BranchSelectComponent implements OnInit {
  protected readonly scope = inject(BranchScope);
  ngOnInit(): void {
    this.scope.ensureLoaded();
  }
}
