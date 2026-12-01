// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthStore } from '@core/auth/auth.store';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { ADMIN_SECTIONS } from '../data/admin-sections';

/** /admin: cards linking to the sections the user may use; later-phase sections appear disabled. */
@Component({
  selector: 'app-admin-home-page',
  imports: [RouterLink, TranslocoPipe, PageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'admin.home.title' | transloco"
      [subtitle]="'admin.home.subtitle' | transloco"
    />
    <div class="cards">
      @for (s of sections(); track s.id) {
        @if (s.route && !s.comingSoon) {
          <a class="card" [routerLink]="s.route" [attr.data-testid]="'admin-card-' + s.id">
            <i class="pi" [class]="s.icon" aria-hidden="true"></i>
            <strong>{{ 'admin.sections.' + s.id + '.title' | transloco }}</strong>
            <span>{{ 'admin.sections.' + s.id + '.description' | transloco }}</span>
          </a>
        } @else {
          <div class="card card--disabled" aria-disabled="true">
            <i class="pi" [class]="s.icon" aria-hidden="true"></i>
            <strong>{{ 'admin.sections.' + s.id + '.title' | transloco }}</strong>
            <span>{{ 'admin.sections.' + s.id + '.description' | transloco }}</span>
            <small>{{ 'admin.home.comingSoon' | transloco }}</small>
          </div>
        }
      }
    </div>
  `,
  styles: `
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
      gap: 1rem;
    }
    .card {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      padding: 1.25rem;
      background: var(--p-content-background);
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
      color: var(--p-text-color);
      text-decoration: none;
    }
    a.card:hover,
    a.card:focus-visible {
      border-color: var(--p-primary-color);
    }
    .card i {
      font-size: 1.5rem;
      color: var(--p-primary-color);
    }
    .card span,
    .card small {
      color: var(--p-text-muted-color);
    }
    .card--disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
  `,
})
export class AdminHomePage {
  private readonly auth = inject(AuthStore);
  protected readonly sections = computed(() =>
    ADMIN_SECTIONS.filter((s) => this.auth.hasPermission(s.permission)),
  );
}
