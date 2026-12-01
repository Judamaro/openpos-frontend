// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TextareaModule } from 'primeng/textarea';
import { firstValueFrom, map, startWith } from 'rxjs';
import { OverrideService } from '@core/override/override.service';
import { apiErrorMessage } from '@shared/forms/api-error-message';
import { MoneyPipe } from '@shared/pipes/money.pipe';
import { BranchScope } from '@shared/state/branch-scope';
import { BranchSelectComponent } from '@shared/ui/branch-select/branch-select.component';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { VariantPickerComponent } from '@shared/ui/variant-picker/variant-picker.component';
import { VariantOption } from '@shared/ui/variant-picker/variant-search';
import { StockErrorComponent } from '../components/stock-error.component';
import {
  LineDraft,
  LineSign,
  buildAdjustmentRequest,
  estimateTotal,
  forcedSign,
  hasIssues,
  validateAdjustment,
} from '../data/adjustment-form';
import { approvalInfo, insufficientStockItems } from '../data/adjustment-errors';
import { SubmitAttempt } from '@shared/util/submit-attempt';
import { InventoryApi } from '../data/inventory.api';
import { AdjustmentReason, InsufficientStockItem } from '../data/models';

type LineGroup = FormGroup<{
  variantId: FormControl<string>;
  sku: FormControl<string>;
  name: FormControl<string>;
  sign: FormControl<LineSign>;
  quantity: FormControl<string>;
  unitCost: FormControl<string | null>;
}>;

/** INV-01: new stock adjustment (draft or posted). */
@Component({
  selector: 'app-adjustment-form-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    SelectButtonModule,
    TextareaModule,
    MoneyPipe,
    BranchSelectComponent,
    MoneyInputComponent,
    PageHeaderComponent,
    StockErrorComponent,
    VariantPickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="'inventory.adjustments.new' | transloco"
      [subtitle]="'inventory.adjustments.newSubtitle' | transloco"
    >
      <p-button
        routerLink="/inventory/adjustments"
        severity="secondary"
        [outlined]="true"
        icon="pi pi-arrow-left"
        [label]="'inventory.adjustments.back' | transloco"
      />
    </app-page-header>

    <div class="toolbar"><app-branch-select /></div>

    <app-stock-error [message]="error()" [items]="insufficient()" />

    <p-fluid>
      <form [formGroup]="form" class="form-stack panel" (ngSubmit)="submit(false)" novalidate>
        <div class="form-grid">
          <div class="form-field">
            <label for="adj-reason">{{ 'inventory.adjustments.reason' | transloco }}</label>
            <p-select
              inputId="adj-reason"
              formControlName="reason_code"
              [options]="reasons()"
              optionLabel="name"
              optionValue="code"
              [placeholder]="'inventory.adjustments.reasonPlaceholder' | transloco"
              appendTo="body"
              data-testid="adj-reason"
            />
            @if (submitted() && issues().form.includes('reason_required')) {
              <small class="field-error" role="alert" data-testid="adj-reason-error">{{
                'inventory.adjustments.issues.reason_required' | transloco
              }}</small>
            }
            @if (reason(); as r) {
              <small class="field-hint">{{
                'inventory.direction.' + r.direction | transloco
              }}</small>
            }
          </div>
          <div class="form-field">
            <label for="adj-note">
              {{ 'inventory.adjustments.note' | transloco }}
              @if (reason()?.requires_note) {
                <span aria-hidden="true"> *</span>
              }
            </label>
            <textarea
              pTextarea
              id="adj-note"
              formControlName="note"
              rows="2"
              maxlength="500"
              data-testid="adj-note"
            ></textarea>
            @if (reason()?.requires_note) {
              <small class="field-hint">{{
                'inventory.adjustments.noteRequired' | transloco: { n: noteMin }
              }}</small>
            }
            @if (submitted() && issues().form.includes('note_required')) {
              <small class="field-error" role="alert" data-testid="adj-note-error">{{
                'inventory.adjustments.issues.note_required' | transloco: { n: noteMin }
              }}</small>
            }
          </div>
        </div>

        <section class="lines">
          <h2>{{ 'inventory.adjustments.lines' | transloco }}</h2>
          <app-variant-picker [branchId]="scope.branchId()" (picked)="addLine($event)" />
          @if (submitted() && issues().form.includes('lines_required')) {
            <small class="field-error" role="alert" data-testid="adj-lines-error">{{
              'inventory.adjustments.issues.lines_required' | transloco
            }}</small>
          }
          <div formArrayName="lines" class="line-list">
            @for (g of lines.controls; track g.controls.variantId.value; let i = $index) {
              <div class="line panel" [formGroupName]="i" [attr.data-testid]="'adj-line-' + i">
                <div class="line__item">
                  <code>{{ g.controls.sku.value }}</code>
                  <span>{{ g.controls.name.value }}</span>
                </div>
                <p-selectbutton
                  [options]="signOptions"
                  optionLabel="label"
                  optionValue="value"
                  formControlName="sign"
                  [allowEmpty]="false"
                  [disabled]="forced() !== null"
                  [attr.data-testid]="'adj-sign-' + i"
                />
                <div class="form-field line__qty">
                  <label [for]="'adj-qty-' + i">{{
                    'inventory.adjustments.quantity' | transloco
                  }}</label>
                  <input
                    pInputText
                    [id]="'adj-qty-' + i"
                    inputmode="decimal"
                    formControlName="quantity"
                    class="num"
                    [attr.data-testid]="'adj-qty-' + i"
                  />
                </div>
                <div class="form-field line__cost">
                  <label [for]="'adj-cost-' + i">{{
                    'inventory.adjustments.unitCost' | transloco
                  }}</label>
                  <app-money-input
                    [inputId]="'adj-cost-' + i"
                    formControlName="unitCost"
                    [placeholder]="'inventory.adjustments.avgCost' | transloco"
                  />
                </div>
                <p-button
                  type="button"
                  icon="pi pi-trash"
                  [text]="true"
                  severity="danger"
                  [ariaLabel]="'common.remove' | transloco"
                  [attr.data-testid]="'adj-remove-' + i"
                  (onClick)="removeLine(i)"
                />
                @for (issue of lineIssues(i); track issue) {
                  <small class="field-error line__issue" role="alert">{{
                    'inventory.adjustments.issues.' + issue | transloco
                  }}</small>
                }
              </div>
            }
          </div>
        </section>

        <div class="total" data-testid="adj-total">
          <span>{{ 'inventory.adjustments.estimate' | transloco }}</span>
          <strong>{{ estimate().total | money }}</strong>
          @if (estimate().uncosted) {
            <small class="field-hint">{{
              'inventory.adjustments.estimateNote' | transloco: { n: estimate().uncosted }
            }}</small>
          }
        </div>

        <div class="actions">
          <p-button
            type="button"
            severity="secondary"
            [outlined]="true"
            [label]="'inventory.adjustments.saveDraft' | transloco"
            [loading]="busy()"
            data-testid="adj-save-draft"
            (onClick)="submit(false)"
          />
          <p-button
            type="button"
            [label]="'inventory.adjustments.publish' | transloco"
            icon="pi pi-check"
            [loading]="busy()"
            data-testid="adj-publish"
            (onClick)="submit(true)"
          />
        </div>
      </form>
    </p-fluid>
  `,
  styles: `
    .field-error {
      color: var(--app-danger-text);
    }
    .line-list {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      margin-top: 0.75rem;
    }
    .line {
      display: grid;
      grid-template-columns: 1fr;
      gap: 0.75rem;
      align-items: end;
      @media (min-width: 992px) {
        grid-template-columns: minmax(10rem, 2fr) auto minmax(6rem, 1fr) minmax(8rem, 1fr) auto;
      }
    }
    .line__item {
      display: flex;
      flex-direction: column;
    }
    .line__issue {
      grid-column: 1 / -1;
    }
    .num {
      text-align: right;
    }
    .total {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      align-items: baseline;
      justify-content: flex-end;
      font-size: 1.1rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 0.5rem;
    }
    h2 {
      font-size: 1.1rem;
      margin: 0 0 0.5rem;
    }
  `,
})
export class AdjustmentFormPage implements OnInit {
  private readonly api = inject(InventoryApi);
  private readonly overrides = inject(OverrideService);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);
  protected readonly scope = inject(BranchScope);

  protected readonly noteMin = 10;
  protected readonly signOptions = [
    { label: '+', value: 1 as LineSign },
    { label: '−', value: -1 as LineSign },
  ];
  protected readonly reasons = signal<AdjustmentReason[]>([]);
  protected readonly busy = signal(false);
  protected readonly submitted = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly insufficient = signal<InsufficientStockItem[]>([]);

  private readonly attempt = new SubmitAttempt();

  protected readonly form = new FormGroup({
    reason_code: new FormControl<string | null>(null),
    note: new FormControl('', { nonNullable: true }),
    lines: new FormArray<LineGroup>([]),
  });
  protected get lines(): FormArray<LineGroup> {
    return this.form.controls.lines;
  }

  private readonly value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  protected readonly reason = computed(() => {
    const code = this.value().reason_code;
    return this.reasons().find((r) => r.code === code);
  });
  protected readonly forced = computed(() => forcedSign(this.reason()?.direction));
  protected readonly drafts = computed<LineDraft[]>(() =>
    this.value().lines.map((l) => ({
      variantId: l.variantId,
      sign: l.sign,
      quantity: l.quantity,
      unitCost: l.unitCost,
    })),
  );
  protected readonly issues = computed(() =>
    validateAdjustment(this.reason(), this.value().note, this.drafts()),
  );
  protected readonly estimate = computed(() => estimateTotal(this.drafts()));

  constructor() {
    // Any edit starts a new logical submission (new id and Idempotency-Key).
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.attempt.reset());
    // A reason that fixes the direction forces the sign of every line.
    effect(() => {
      const sign = this.forced();
      if (sign === null) return;
      for (const g of this.lines.controls)
        if (g.controls.sign.value !== sign) g.controls.sign.setValue(sign);
    });
    this.form.controls.reason_code.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.error.set(null);
      this.insufficient.set([]);
    });
  }

  ngOnInit(): void {
    this.scope.ensureLoaded();
    firstValueFrom(this.api.reasons())
      .then((r) => this.reasons.set(r))
      .catch((e) => this.error.set(apiErrorMessage(this.i18n, e)));
  }

  protected lineIssues(i: number): string[] {
    const all = this.issues().lines[i] ?? [];
    return this.submitted() ? all : all.filter((x) => x === 'direction_mismatch');
  }

  protected addLine(v: VariantOption): void {
    if (v.track_stock === false) {
      this.toast.add({
        severity: 'warn',
        summary: this.i18n.translate('apiErrors.NOT_TRACKED'),
        life: 5000,
      });
      return;
    }
    if (this.lines.controls.some((g) => g.controls.variantId.value === v.id)) {
      this.toast.add({
        severity: 'info',
        summary: this.i18n.translate('inventory.adjustments.issues.duplicate'),
        life: 3000,
      });
      return;
    }
    this.lines.push(
      new FormGroup({
        variantId: new FormControl(v.id, { nonNullable: true }),
        sku: new FormControl(v.sku, { nonNullable: true }),
        name: new FormControl(v.display_name, { nonNullable: true }),
        sign: new FormControl<LineSign>(this.forced() ?? 1, { nonNullable: true }),
        quantity: new FormControl('', { nonNullable: true }),
        unitCost: new FormControl<string | null>(null),
      }),
    );
  }

  protected removeLine(i: number): void {
    this.lines.removeAt(i);
  }

  protected async submit(post: boolean): Promise<void> {
    this.submitted.set(true);
    this.error.set(null);
    this.insufficient.set([]);
    const v = this.form.getRawValue();
    const drafts = this.drafts();
    if (this.busy() || hasIssues(validateAdjustment(this.reason(), v.note, drafts))) return;
    const { id, key } = this.attempt.get();
    const body = buildAdjustmentRequest({
      id,
      branchId: this.scope.branchId(),
      reasonCode: v.reason_code as string,
      note: v.note,
      lines: drafts,
      post,
    });
    this.busy.set(true);
    try {
      // The same Idempotency-Key is sent on the override retry (one logical operation).
      const created = await firstValueFrom(
        this.overrides.run((token) => this.api.createAdjustment(body, key, token), {
          permission: 'inventory.adjust.approve',
          context: { adjustment_id: id },
        }),
      );
      this.attempt.reset();
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate(
          post ? 'inventory.adjustments.published' : 'inventory.adjustments.draftSaved',
        ),
        life: 3000,
      });
      await this.router.navigate(['/inventory/adjustments', created.id]);
    } catch (e) {
      this.attempt.failed(e);
      this.insufficient.set(insufficientStockItems(e));
      const approval = approvalInfo(e);
      this.error.set(
        approval
          ? this.i18n.translate('inventory.errors.approvalRequired', approval)
          : apiErrorMessage(this.i18n, e),
      );
    } finally {
      this.busy.set(false);
    }
  }
}
