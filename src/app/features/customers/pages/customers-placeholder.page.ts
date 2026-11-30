// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { EmptyStateComponent } from '@shared/ui/empty-state/empty-state.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';

/** Placeholder until the customers feature is implemented. */
@Component({
  selector: 'app-customers-placeholder',
  imports: [TranslocoPipe, PageHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header [title]="'features.customers' | transloco" />
    <app-empty-state icon="pi-wrench" [title]="'common.comingSoon' | transloco" />
  `,
})
export class CustomersPlaceholderPage {}
