// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TableModule } from 'primeng/table';
import { CursorList } from '@shared/state/cursor-list';
import { StatusTagComponent } from '@shared/ui/status-tag/status-tag.component';
import { ImportsApi } from '../data/imports.api';
import { ImportRow, ImportRowStatus } from '../data/models';

const PAGE = 50;

/** Display name of a row: the `name` value of the file, if any. */
export function importRowName(r: Pick<ImportRow, 'values'>): string {
  const name = r.values?.['name'];
  return typeof name === 'string' ? name : '';
}

/** CAT-03: row-by-row validation result of an import job, filterable by status (available until it is applied). */
@Component({
  selector: 'app-import-rows',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    MessageModule,
    SelectButtonModule,
    TableModule,
    StatusTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <h3>{{ 'catalog.import.rows.title' | transloco }}</h3>
      <p-selectbutton
        [options]="filterOptions()"
        optionLabel="label"
        optionValue="value"
        [ngModel]="status()"
        (ngModelChange)="status.set($event)"
        [allowEmpty]="false"
        [ariaLabel]="'catalog.import.rows.filter' | transloco"
        data-testid="import-rows-filter"
      />
    </div>
    @if (list.error()) {
      <p-message severity="error">
        <span>{{ 'admin.common.loadError' | transloco }}</span>
        <p-button
          size="small"
          severity="secondary"
          [text]="true"
          [label]="'catalog.import.rows.retry' | transloco"
          data-testid="import-rows-retry"
          (onClick)="list.reset()"
        />
      </p-message>
    }
    <p-table
      [value]="list.items()"
      dataKey="row"
      styleClass="stack-table"
      [loading]="list.loading()"
      data-testid="import-rows"
    >
      <ng-template #header>
        <tr>
          <th class="num">{{ 'catalog.import.rows.row' | transloco }}</th>
          <th>SKU</th>
          <th>{{ 'catalog.import.rows.name' | transloco }}</th>
          <th>{{ 'catalog.import.rows.status' | transloco }}</th>
          <th>{{ 'catalog.import.rows.action' | transloco }}</th>
          <th>{{ 'catalog.import.rows.issues' | transloco }}</th>
        </tr>
      </ng-template>
      <ng-template #body let-r>
        <tr [attr.data-testid]="'import-row-' + r.row">
          <td class="num" [attr.data-label]="'catalog.import.rows.row' | transloco">{{ r.row }}</td>
          <td data-label="SKU">
            @if (r.sku) {
              <code>{{ r.sku }}</code>
            } @else {
              —
            }
          </td>
          <td [attr.data-label]="'catalog.import.rows.name' | transloco">{{ name(r) }}</td>
          <td [attr.data-label]="'catalog.import.rows.status' | transloco">
            <app-status-tag
              [status]="r.status"
              [label]="'catalog.import.rows.statuses.' + r.status | transloco"
            />
          </td>
          <td [attr.data-label]="'catalog.import.rows.action' | transloco">
            {{ 'catalog.import.rows.actions.' + r.action | transloco }}
          </td>
          <td [attr.data-label]="'catalog.import.rows.issues' | transloco">
            @if (r.issues.length) {
              <ul class="issues">
                @for (i of r.issues; track $index) {
                  <li [class.warn]="i.severity === 'WARNING'">
                    @if (i.column) {
                      <strong>{{ i.column }}:</strong>
                    }
                    {{ i.message }}
                  </li>
                }
              </ul>
            } @else {
              —
            }
          </td>
        </tr>
      </ng-template>
      <ng-template #emptymessage
        ><tr>
          <td colspan="100" class="table-empty">
            @if (list.empty()) {
              {{ 'catalog.import.rows.empty' | transloco }}
            }
          </td>
        </tr></ng-template
      >
    </p-table>
    @if (list.hasMore()) {
      <div class="more">
        <p-button
          severity="secondary"
          [outlined]="true"
          [label]="'common.loadMore' | transloco"
          [loading]="list.loading()"
          data-testid="import-rows-more"
          (onClick)="list.loadMore()"
        />
      </div>
    }
  `,
  styles: `
    .head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
    }
    h3 {
      margin: 0;
      font-size: 1rem;
    }
    .issues {
      margin: 0;
      padding-left: 1rem;
      color: var(--app-danger-text);
    }
    .issues .warn {
      color: var(--p-text-muted-color);
    }
  `,
})
export class ImportRowsComponent {
  private readonly api = inject(ImportsApi);
  private readonly i18n = inject(TranslocoService);
  private readonly lang = toSignal(this.i18n.langChanges$, {
    initialValue: this.i18n.getActiveLang(),
  });

  readonly jobId = input.required<string>();
  /** Filter to start with: the rows that need attention when there are any. */
  readonly initialStatus = input<ImportRowStatus | 'ALL'>('ALL');

  protected readonly status = signal<ImportRowStatus | 'ALL'>('ALL');
  protected readonly name = importRowName;

  protected readonly filterOptions = computed(() => {
    this.lang();
    return (['ALL', 'ERROR', 'WARNING', 'VALID'] as const).map((value) => ({
      value,
      label: this.i18n.translate(`catalog.import.rows.filters.${value}`),
    }));
  });

  protected readonly list = new CursorList<ImportRow>((cursor) => {
    const s = this.status();
    return this.api.rows(this.jobId(), {
      status: s === 'ALL' ? null : s,
      cursor,
      limit: PAGE,
    });
  });

  constructor() {
    effect(() => {
      const initial = this.initialStatus();
      untracked(() => this.status.set(initial));
    });
    effect(() => {
      this.jobId();
      this.status();
      untracked(() => this.list.reset());
    });
  }
}
