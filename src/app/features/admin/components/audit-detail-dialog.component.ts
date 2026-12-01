// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { DateTzPipe } from '@shared/pipes/date-tz.pipe';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { diffEntry, formatJson } from '../data/audit-query';
import { AuditEntry } from '../data/platform.models';

/** SEG-01: one audit entry with who/when/where and the before/after diff. */
@Component({
  selector: 'app-audit-detail-dialog',
  imports: [TranslocoPipe, ButtonModule, DialogModule, DateTzPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="'admin.audit.detail.title' | transloco"
      [style]="{ width: '52rem' }"
      [breakpoints]="breakpoints"
      data-testid="audit-detail"
    >
      @if (entry(); as e) {
        <dl class="meta">
          <dt>{{ 'admin.audit.cols.when' | transloco }}</dt>
          <dd>{{ e.created_at | dateTz: 'datetime-seconds' }}</dd>
          <dt>{{ 'admin.audit.cols.action' | transloco }}</dt>
          <dd>
            <code>{{ e.action }}</code>
          </dd>
          <dt>{{ 'admin.audit.cols.actor' | transloco }}</dt>
          <dd>{{ actorName() }}</dd>
          @if (e.authorized_by) {
            <dt>{{ 'admin.audit.detail.authorizedBy' | transloco }}</dt>
            <dd>
              <code>{{ e.authorized_by }}</code>
            </dd>
          }
          <dt>{{ 'admin.audit.cols.entity' | transloco }}</dt>
          <dd>{{ e.entity_type ?? '—' }} {{ e.entity_id ?? '' }}</dd>
          <dt>IP</dt>
          <dd>{{ e.ip ?? '—' }}</dd>
          @if (e.request_id) {
            <dt>{{ 'admin.audit.detail.requestId' | transloco }}</dt>
            <dd>
              <code>{{ e.request_id }}</code>
            </dd>
          }
          <dt>#</dt>
          <dd>{{ e.seq }}</dd>
        </dl>
        <h3>{{ 'admin.audit.detail.changes' | transloco }}</h3>
        @if (rows().length) {
          <div class="diff-wrap">
            <table class="diff" data-testid="audit-diff">
              <thead>
                <tr>
                  <th scope="col">{{ 'admin.audit.detail.field' | transloco }}</th>
                  <th scope="col">{{ 'admin.audit.detail.before' | transloco }}</th>
                  <th scope="col">{{ 'admin.audit.detail.after' | transloco }}</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.key) {
                  <tr [class]="'diff--' + r.kind">
                    <th scope="row">{{ r.key }}</th>
                    <td>
                      <pre>{{ json(r.before) }}</pre>
                    </td>
                    <td>
                      <pre>{{ json(r.after) }}</pre>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="muted">{{ 'admin.audit.detail.noChanges' | transloco }}</p>
        }
        <details>
          <summary>{{ 'admin.audit.detail.hashes' | transloco }}</summary>
          <p class="hash">prev: {{ e.prev_hash }}</p>
          <p class="hash">hash: {{ e.hash }}</p>
        </details>
      }
      <ng-template #footer>
        <p-button
          type="button"
          severity="secondary"
          [outlined]="true"
          [label]="'common.close' | transloco"
          (onClick)="visible.set(false)"
        />
      </ng-template>
    </p-dialog>
  `,
  styles: `
    .meta {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 0.25rem 1rem;
      margin: 0 0 1rem;
    }
    dt {
      color: var(--p-text-muted-color);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    h3 {
      margin: 0 0 0.5rem;
      font-size: 1rem;
    }
    .diff-wrap {
      overflow-x: auto;
    }
    .diff {
      width: 100%;
      border-collapse: collapse;
    }
    .diff th,
    .diff td {
      text-align: left;
      vertical-align: top;
      padding: 0.35rem 0.5rem;
      border-bottom: 1px solid var(--p-content-border-color);
    }
    .diff pre {
      margin: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      font-size: 0.85rem;
    }
    .diff--added td:last-child {
      background: color-mix(in srgb, var(--p-green-500) 18%, transparent);
    }
    .diff--removed td:nth-child(2) {
      background: color-mix(in srgb, var(--p-red-500) 18%, transparent);
    }
    .diff--changed td {
      background: color-mix(in srgb, var(--p-yellow-500) 14%, transparent);
    }
    .muted {
      color: var(--p-text-muted-color);
    }
    .hash {
      font-family: monospace;
      font-size: 0.8rem;
      overflow-wrap: anywhere;
      margin: 0.25rem 0;
    }
  `,
})
export class AuditDetailDialogComponent {
  readonly visible = model(false);
  readonly entry = input<AuditEntry | null>(null);
  /** Resolved name of the actor (or the id when unknown). */
  readonly actorName = input('—');

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly rows = computed(() => {
    const e = this.entry();
    return e ? diffEntry(e.before, e.after) : [];
  });
  protected readonly json = formatJson;
}
