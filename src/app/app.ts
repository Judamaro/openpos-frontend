// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { OverrideDialogComponent } from '@core/override/override-dialog.component';
import { OverrideService } from '@core/override/override.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToastModule, OverrideDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <router-outlet />
    @defer (when overrides.prompt() !== null) {
      <app-override-dialog />
    }
    <p-toast position="top-right" />
  `,
})
export class App {
  protected readonly overrides = inject(OverrideService);
}
