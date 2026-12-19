// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  firstValueFrom,
  of,
  switchMap,
} from 'rxjs';
import { isApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { CustomerSearchResult, DOCUMENT_TYPES } from '@shared/customers/customer.models';
import { CustomersApi } from '@shared/customers/customers.api';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { uuid7 } from '@shared/util/uuid7';
import { arrowTarget } from './list-keys';
import { PendingCustomer, asCustomer } from '../state/pos.store';

/** CLI-01 quick customer: search by name, document, phone or e-mail, or create one with just a name. */
@Component({
  selector: 'app-customer-dialog',
  imports: [
    FormsModule,
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [closeAriaLabel]="'common.close' | transloco"
      [(visible)]="visible"
      [modal]="true"
      [header]="'pos.customer.title' | transloco"
      [style]="{ width: '32rem' }"
      [breakpoints]="breakpoints"
      data-testid="customer-dialog"
    >
      @if (!creating()) {
        <div class="form-stack">
          @if (canSearch()) {
            <input
              #box
              pInputText
              type="search"
              autocomplete="off"
              [placeholder]="'pos.customer.searchPlaceholder' | transloco"
              [attr.aria-label]="'pos.customer.searchPlaceholder' | transloco"
              [ngModel]="query()"
              (ngModelChange)="query.set($event)"
              (keydown.enter)="onEnter($event)"
              (keydown.arrowdown)="$event.preventDefault(); focusRow(0)"
              data-testid="customer-search"
            />
            @if (loading()) {
              <p class="muted">{{ 'common.loading' | transloco }}</p>
            } @else if (query().trim().length >= 2 && results().length === 0) {
              <p class="muted" data-testid="customer-none">{{ 'pos.customer.none' | transloco }}</p>
            }
            <ul class="results" data-testid="customer-results">
              @for (c of results(); track c.id) {
                <li>
                  <button
                    #row
                    (keydown)="onResultsKey($event, box)"
                    type="button"
                    class="row"
                    (click)="choose(c)"
                  >
                    <strong>{{ c.full_name }}</strong>
                    <span class="muted">
                      {{ c.document_type ? c.document_type + ' ' : ''
                      }}{{ c.document_number ?? '' }}
                      {{ c.phone_e164 ?? '' }}
                    </span>
                  </button>
                </li>
              }
            </ul>
          }
          <div class="actions">
            @if (canCreate()) {
              <p-button
                type="button"
                icon="pi pi-user-plus"
                [label]="'pos.customer.new' | transloco"
                severity="secondary"
                [outlined]="true"
                data-testid="customer-new"
                (onClick)="startCreate()"
              />
            }
            @if (removable()) {
              <p-button
                type="button"
                icon="pi pi-user-minus"
                [label]="'pos.customer.remove' | transloco"
                severity="secondary"
                [outlined]="true"
                data-testid="customer-remove"
                (onClick)="remove()"
              />
            }
            <span class="spacer"></span>
            <p-button
              type="button"
              severity="secondary"
              [text]="true"
              [label]="'common.close' | transloco"
              (onClick)="visible.set(false)"
            />
          </div>
        </div>
      } @else {
        <form [formGroup]="form" (ngSubmit)="create()" class="form-stack" novalidate>
          @if (error(); as e) {
            <p-message severity="error" data-testid="customer-error">{{ e }}</p-message>
          }
          @if (duplicateId(); as id) {
            <p-button
              type="button"
              [label]="'pos.customer.useExisting' | transloco"
              severity="warn"
              data-testid="customer-use-existing"
              (onClick)="useExisting(id)"
            />
          }
          <div class="form-field">
            <label for="cu-name">{{ 'pos.customer.fullName' | transloco }} *</label>
            <input
              pInputText
              id="cu-name"
              formControlName="full_name"
              maxlength="200"
              data-testid="customer-name"
            />
            <app-field-error [control]="form.controls.full_name" />
          </div>
          <div class="two">
            <div class="form-field">
              <label for="cu-dt">{{ 'pos.customer.docType' | transloco }}</label>
              <p-select
                inputId="cu-dt"
                [options]="docTypes"
                formControlName="document_type"
                [showClear]="true"
                appendTo="body"
              />
              <app-field-error [control]="form.controls.document_type" />
            </div>
            <div class="form-field">
              <label for="cu-dn">{{ 'pos.customer.docNumber' | transloco }}</label>
              <input
                pInputText
                id="cu-dn"
                formControlName="document_number"
                data-testid="customer-doc"
              />
              <app-field-error [control]="form.controls.document_number" />
            </div>
          </div>
          <div class="two">
            <div class="form-field">
              <label for="cu-ph">{{ 'pos.customer.phone' | transloco }}</label>
              <input pInputText id="cu-ph" formControlName="phone" inputmode="tel" />
              <app-field-error [control]="form.controls.phone" />
            </div>
            <div class="form-field">
              <label for="cu-em">{{ 'pos.customer.email' | transloco }}</label>
              <input pInputText id="cu-em" formControlName="email" type="email" />
              <app-field-error [control]="form.controls.email" />
            </div>
          </div>
          <div class="actions">
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              (onClick)="creating.set(false)"
            />
            <p-button
              type="submit"
              [label]="'pos.customer.create' | transloco"
              [loading]="saving()"
              data-testid="customer-create"
            />
          </div>
        </form>
      }
    </p-dialog>
  `,
  styles: `
    .muted {
      color: var(--p-text-muted-color);
      margin: 0;
      font-size: 0.85rem;
    }
    .results {
      list-style: none;
      margin: 0;
      padding: 0;
      max-height: 16rem;
      overflow-y: auto;
    }
    .row {
      font: inherit;
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.1rem;
      padding: 0.5rem 0.25rem;
      border: 0;
      border-bottom: 1px solid var(--p-content-border-color);
      background: transparent;
      color: var(--p-text-color);
      cursor: pointer;
      text-align: left;
    }
    .row:hover,
    .row:focus-visible {
      background: color-mix(in srgb, var(--p-primary-color) 10%, transparent);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }
    .spacer {
      flex: 1;
    }
    .two {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.75rem;
    }
  `,
})
export class CustomerDialogComponent {
  private readonly api = inject(CustomersApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  /** The sale has an identified customer, so it can go back to "Consumidor final". */
  readonly removable = input(false);
  /** The customer picked, or null to take the current one off the sale. */
  readonly chosen = output<PendingCustomer | null>();

  private readonly rows = viewChildren<ElementRef<HTMLButtonElement>>('row');
  /** What the results on screen were searched with. */
  private searchedFor = '';

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly docTypes: string[] = [...DOCUMENT_TYPES];
  protected readonly query = signal('');
  protected readonly results = signal<CustomerSearchResult[]>([]);
  protected readonly loading = signal(false);
  protected readonly creating = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly duplicateId = signal<string | null>(null);

  protected readonly canSearch = computed(() => this.auth.hasPermission('customers.read'));
  protected readonly canCreate = computed(() => this.auth.hasPermission('customers.create'));

  protected readonly form = new FormGroup({
    full_name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    document_type: new FormControl<string | null>(null),
    document_number: new FormControl('', { nonNullable: true }),
    phone: new FormControl('', { nonNullable: true }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.email] }),
  });

  constructor() {
    toObservable(this.query)
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        switchMap((q) => {
          const term = q.trim();
          if (term.length < 2 || !this.canSearch()) {
            this.results.set([]);
            return of(null);
          }
          this.loading.set(true);
          return this.api.search(term).pipe(catchError(() => of([] as CustomerSearchResult[])));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((list) => {
        this.loading.set(false);
        this.searchedFor = this.query().trim();
        if (list) this.results.set(list);
      });

    effect(() => {
      if (!this.visible()) return;
      untracked(() => {
        this.query.set('');
        this.results.set([]);
        this.creating.set(false);
        this.error.set(null);
        this.duplicateId.set(null);
      });
    });
  }

  /** Enter takes the only customer found; with several, it goes to the first one to choose with the arrows. */
  protected onEnter(e: Event): void {
    e.preventDefault();
    if (this.loading() || this.searchedFor !== this.query().trim()) return;
    const list = this.results();
    if (list.length === 1) this.choose(list[0]);
    else this.focusRow(0);
  }

  protected focusRow(i: number): void {
    this.rows()[i]?.nativeElement.focus();
  }

  protected onResultsKey(e: KeyboardEvent, box: HTMLInputElement): void {
    const rows = this.rows().map((r) => r.nativeElement);
    const to = arrowTarget(rows, rows.indexOf(e.target as HTMLButtonElement), e.key);
    if (to === null) return;
    e.preventDefault();
    if (to < 0) box.focus();
    else this.focusRow(to);
  }

  protected choose(c: CustomerSearchResult): void {
    this.chosen.emit(asCustomer(c));
    this.visible.set(false);
  }

  protected remove(): void {
    this.chosen.emit(null);
    this.visible.set(false);
  }

  protected startCreate(): void {
    this.form.reset({ full_name: this.query().trim() });
    this.error.set(null);
    this.duplicateId.set(null);
    this.creating.set(true);
  }

  protected useExisting(id: string): void {
    this.chosen.emit({ id, name: this.form.controls.full_name.value, isSystem: false });
    this.visible.set(false);
  }

  protected async create(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const type = v.document_type && v.document_number.trim() ? v.document_type : null;
    this.saving.set(true);
    this.error.set(null);
    this.duplicateId.set(null);
    try {
      const c = await firstValueFrom(
        this.api.create({
          id: uuid7(),
          type: type === 'NIT' ? 'COMPANY' : 'PERSON',
          full_name: v.full_name.trim(),
          document_type: type,
          document_number: type ? v.document_number.trim() : null,
          phone: v.phone.trim() || null,
          email: v.email.trim() || null,
        }),
      );
      this.chosen.emit({ id: c.id, name: c.full_name, isSystem: false });
      this.visible.set(false);
    } catch (e) {
      if (isApiError(e) && e.code === 'CUSTOMER_DUPLICATE') {
        this.duplicateId.set(e.extra<string>('existing_id') ?? null);
      }
      if (!isApiError(e) || applyApiErrors(this.form, e).mapped.length === 0) {
        this.error.set(apiErrorMessage(this.i18n, e));
      }
    } finally {
      this.saving.set(false);
    }
  }
}
