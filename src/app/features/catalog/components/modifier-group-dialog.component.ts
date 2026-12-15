// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { FluidModule } from 'primeng/fluid';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { firstValueFrom, map, startWith } from 'rxjs';
import { MODIFIER_LIMITS, ModifierGroup } from '@shared/catalog/modifiers';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { MoneyInputComponent } from '@shared/ui/money-input/money-input.component';
import { VariantPickerComponent } from '@shared/ui/variant-picker/variant-picker.component';
import { VariantOption } from '@shared/ui/variant-picker/variant-search';
import { uuid7 } from '@shared/util/uuid7';
import {
  GroupFormValue,
  OptionRow,
  consumedQuantity,
  groupShapeProblem,
  nonNegativeMoney,
  toCreateRequest,
  toGroupForm,
  toUpdateRequest,
} from '../data/modifier-group-form';
import { ModifiersApi } from '../data/modifiers.api';
import { mapSaveError } from '../data/save-error';

type OptionForm = FormGroup<{
  id: FormControl<string | null>;
  name: FormControl<string>;
  price_delta: FormControl<string | null>;
  consumes_variant_id: FormControl<string | null>;
  consumes_quantity: FormControl<string>;
}>;

/** Creates or edits a modifier group and its options (CAT-05). */
@Component({
  selector: 'app-modifier-group-dialog',
  imports: [
    ReactiveFormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    FieldErrorComponent,
    MoneyInputComponent,
    VariantPickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="(base() ? 'catalog.modifiers.edit' : 'catalog.modifiers.create') | transloco"
      [closable]="!busy()"
      [closeOnEscape]="!busy()"
      [style]="{ width: '46rem' }"
      [breakpoints]="breakpoints"
      data-testid="modifier-group-dialog"
    >
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="modifier-group-error">{{ error() }}</p-message>
          }
          <div class="form-field">
            <label for="mg-name">{{ 'catalog.modifiers.name' | transloco }}</label>
            <input
              pInputText
              id="mg-name"
              formControlName="name"
              [maxlength]="limits.name"
              [placeholder]="'catalog.modifiers.namePlaceholder' | transloco"
              data-testid="modifier-group-name"
            />
            <app-field-error [control]="form.controls.name" />
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="mg-min">{{ 'catalog.modifiers.minSelect' | transloco }}</label>
              <p-inputnumber
                inputId="mg-min"
                formControlName="min_select"
                [min]="0"
                [max]="limits.options"
                [useGrouping]="false"
                data-testid="modifier-group-min"
              />
              <small class="field-hint">{{ 'catalog.modifiers.minHint' | transloco }}</small>
              <app-field-error [control]="form.controls.min_select" />
            </div>
            <div class="form-field">
              <label for="mg-max">{{ 'catalog.modifiers.maxSelect' | transloco }}</label>
              <p-inputnumber
                inputId="mg-max"
                formControlName="max_select"
                [min]="1"
                [max]="limits.options"
                [useGrouping]="false"
                data-testid="modifier-group-max"
              />
              <small class="field-hint">{{ 'catalog.modifiers.maxHint' | transloco }}</small>
              <app-field-error [control]="form.controls.max_select" />
            </div>
          </div>

          <fieldset class="options" formArrayName="options" data-testid="modifier-options">
            <legend>{{ 'catalog.modifiers.options' | transloco }}</legend>
            @for (row of options.controls; track row; let i = $index; let last = $last) {
              <div class="option" [formGroupName]="i" [attr.data-testid]="'modifier-option-' + i">
                <div class="option__main">
                  <div class="form-field option__name">
                    <label [for]="'mo-name-' + i" class="sr-only">{{
                      'catalog.modifiers.optionName' | transloco
                    }}</label>
                    <input
                      pInputText
                      [id]="'mo-name-' + i"
                      formControlName="name"
                      [maxlength]="limits.name"
                      [placeholder]="'catalog.modifiers.optionName' | transloco"
                      data-testid="modifier-option-name"
                    />
                    <app-field-error [control]="row.controls.name" />
                  </div>
                  <div class="form-field option__price">
                    <label [for]="'mo-price-' + i" class="sr-only">{{
                      'catalog.modifiers.priceDelta' | transloco
                    }}</label>
                    <app-money-input
                      [inputId]="'mo-price-' + i"
                      formControlName="price_delta"
                      [placeholder]="'catalog.modifiers.priceDelta' | transloco"
                      data-testid="modifier-option-price"
                    />
                    <app-field-error [control]="row.controls.price_delta" />
                  </div>
                  <span class="option__tools">
                    <p-button
                      type="button"
                      icon="pi pi-arrow-up"
                      [text]="true"
                      severity="secondary"
                      [disabled]="i === 0"
                      [ariaLabel]="'catalog.modifiers.moveUp' | transloco"
                      (onClick)="move(i, -1)"
                    />
                    <p-button
                      type="button"
                      icon="pi pi-arrow-down"
                      [text]="true"
                      severity="secondary"
                      [disabled]="last"
                      [ariaLabel]="'catalog.modifiers.moveDown' | transloco"
                      (onClick)="move(i, 1)"
                    />
                    <p-button
                      type="button"
                      icon="pi pi-trash"
                      [text]="true"
                      severity="danger"
                      [ariaLabel]="'catalog.modifiers.removeOption' | transloco"
                      data-testid="modifier-option-remove"
                      (onClick)="removeOption(i)"
                    />
                  </span>
                </div>
                @if (row.controls.consumes_variant_id.value; as vid) {
                  <div class="option__consumes" data-testid="modifier-option-consumes">
                    <i class="pi pi-box" aria-hidden="true"></i>
                    <span class="consumes__label">{{
                      labels()[vid] ?? ('catalog.modifiers.linkedIngredient' | transloco)
                    }}</span>
                    <label [for]="'mo-qty-' + i">{{
                      'catalog.modifiers.consumesQty' | transloco
                    }}</label>
                    <input
                      pInputText
                      class="consumes__qty"
                      [id]="'mo-qty-' + i"
                      inputmode="decimal"
                      autocomplete="off"
                      formControlName="consumes_quantity"
                      data-testid="modifier-option-qty"
                    />
                    <p-button
                      type="button"
                      icon="pi pi-times"
                      [text]="true"
                      severity="secondary"
                      size="small"
                      [ariaLabel]="'catalog.modifiers.unlink' | transloco"
                      (onClick)="unlink(row)"
                    />
                  </div>
                  <app-field-error [control]="row.controls.consumes_quantity" />
                  <app-field-error [control]="row.controls.consumes_variant_id" />
                } @else if (linking() === row) {
                  <div class="option__consumes">
                    <app-variant-picker
                      class="consumes__picker"
                      [catalog]="true"
                      [placeholder]="'catalog.modifiers.pickIngredient' | transloco"
                      (picked)="link(row, $event)"
                    />
                    <p-button
                      type="button"
                      [label]="'common.cancel' | transloco"
                      [text]="true"
                      size="small"
                      (onClick)="linking.set(null)"
                    />
                  </div>
                } @else {
                  <p-button
                    type="button"
                    icon="pi pi-box"
                    [label]="'catalog.modifiers.consumes' | transloco"
                    [text]="true"
                    size="small"
                    severity="secondary"
                    styleClass="consumes__add"
                    data-testid="modifier-option-link"
                    (onClick)="linking.set(row)"
                  />
                }
              </div>
            }
            @if (options.length < limits.options) {
              <p-button
                type="button"
                icon="pi pi-plus"
                [label]="'catalog.modifiers.addOption' | transloco"
                [text]="true"
                [fluid]="false"
                data-testid="modifier-option-add"
                (onClick)="addOption()"
              />
            }
            <small class="field-hint">{{
              'catalog.modifiers.optionsHint' | transloco: { n: limits.options }
            }}</small>
          </fieldset>

          @if (shape(); as p) {
            <p-message severity="warn" data-testid="modifier-group-shape">{{
              'catalog.modifiers.shape.' + p | transloco: { n: limits.options }
            }}</p-message>
          }

          <div class="actions">
            <span class="spacer"></span>
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              [disabled]="busy()"
              (onClick)="visible.set(false)"
            />
            <p-button
              type="submit"
              [label]="'common.save' | transloco"
              [loading]="busy()"
              [disabled]="!!shape()"
              data-testid="modifier-group-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .options {
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-border-radius-md, 8px);
      padding: 0.75rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      margin: 0;
    }
    legend {
      padding: 0 0.25rem;
      font-weight: 600;
    }
    .option {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      padding-bottom: 0.5rem;
      border-bottom: 1px dashed var(--p-content-border-color);
    }
    .option__main {
      display: flex;
      gap: 0.5rem;
      align-items: flex-start;
      flex-wrap: wrap;
    }
    .option__name {
      flex: 2 1 12rem;
    }
    .option__price {
      flex: 1 1 8rem;
    }
    .option__tools {
      display: inline-flex;
    }
    .option__consumes {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
      font-size: 0.9rem;
    }
    .consumes__label {
      font-weight: 500;
    }
    .consumes__qty {
      width: 7rem;
      text-align: right;
    }
    .consumes__picker {
      flex: 1 1 14rem;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .spacer {
      flex: 1;
    }
  `,
})
export class ModifierGroupDialogComponent {
  private readonly api = inject(ModifiersApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly group = input<ModifierGroup | null>(null);
  readonly saved = output<ModifierGroup>();
  readonly stale = output<void>();

  protected readonly limits = MODIFIER_LIMITS;
  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The option row whose ingredient picker is open. */
  protected readonly linking = signal<OptionForm | null>(null);
  /**
   * The group being edited: the input when the dialog opens, replaced by the server's copy after a version conflict so
   * the next save carries the current version.
   */
  protected readonly base = signal<ModifierGroup | null>(null);
  /** Names of the variants linked in this session (the API gives only their id). */
  protected readonly labels = signal<Record<string, string>>({});

  protected readonly options = new FormArray<OptionForm>([]);
  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(MODIFIER_LIMITS.name)],
    }),
    min_select: new FormControl<number | null>(0, [Validators.required, Validators.min(0)]),
    max_select: new FormControl<number | null>(1, [Validators.required, Validators.min(1)]),
    options: this.options,
  });

  protected readonly shape = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => groupShapeProblem(this.form.getRawValue() as GroupFormValue)),
    ),
    { initialValue: null },
  );

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      const g = this.group();
      untracked(() => {
        this.base.set(g);
        this.reset(toGroupForm(g));
      });
    });
  }

  private reset(v: GroupFormValue): void {
    this.error.set(null);
    this.linking.set(null);
    // The group is reset before the rows are added: resetting it afterwards would reset the rows too (ids and prices
    // back to null), and the save would then archive the options and create new ones.
    this.options.clear({ emitEvent: false });
    this.form.reset(
      { name: v.name, min_select: v.min_select, max_select: v.max_select },
      { emitEvent: false },
    );
    v.options.forEach((o) => this.options.push(this.row(o), { emitEvent: false }));
    if (!v.options.length) this.options.push(this.row(null), { emitEvent: false });
    this.form.updateValueAndValidity();
  }

  private row(o: OptionRow | null): OptionForm {
    const g: OptionForm = new FormGroup({
      id: new FormControl<string | null>(o?.id ?? null),
      name: new FormControl(o?.name ?? '', {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(MODIFIER_LIMITS.name)],
      }),
      price_delta: new FormControl<string | null>(o?.price_delta ?? null, [nonNegativeMoney]),
      consumes_variant_id: new FormControl<string | null>(o?.consumes_variant_id ?? null),
      consumes_quantity: new FormControl(o?.consumes_quantity ?? '', { nonNullable: true }),
    });
    this.syncQuantityValidator(g);
    return g;
  }

  /** The consumed quantity is required only while an ingredient is linked. */
  private syncQuantityValidator(g: OptionForm): void {
    const q = g.controls.consumes_quantity;
    q.setValidators(g.controls.consumes_variant_id.value ? [consumedQuantity] : []);
    q.updateValueAndValidity({ emitEvent: false });
  }

  protected addOption(): void {
    this.options.push(this.row(null));
  }

  protected removeOption(i: number): void {
    if (this.linking() === this.options.at(i)) this.linking.set(null);
    this.options.removeAt(i);
  }

  protected move(i: number, dir: -1 | 1): void {
    const row = this.options.at(i);
    this.options.removeAt(i, { emitEvent: false });
    this.options.insert(i + dir, row);
  }

  protected link(row: OptionForm, v: VariantOption): void {
    this.labels.update((l) => ({ ...l, [v.id]: `${v.display_name} (${v.sku})` }));
    row.controls.consumes_variant_id.setValue(v.id);
    if (!row.controls.consumes_quantity.value) row.controls.consumes_quantity.setValue('1');
    this.syncQuantityValidator(row);
    this.linking.set(null);
  }

  protected unlink(row: OptionForm): void {
    row.controls.consumes_variant_id.setValue(null);
    row.controls.consumes_quantity.setValue('');
    this.syncQuantityValidator(row);
  }

  /**
   * Someone else saved the group meanwhile: the form shows the server's copy (the draft is dropped rather than sent with
   * the new version over changes it never saw). If it cannot be read, the dialog closes and the list reloads.
   */
  private async reloadAfterConflict(id: string): Promise<void> {
    try {
      const fresh = await firstValueFrom(this.api.get(id));
      this.base.set(fresh);
      this.reset(toGroupForm(fresh));
    } catch {
      this.visible.set(false);
    }
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    const v = this.form.getRawValue() as GroupFormValue;
    if (this.form.invalid || groupShapeProblem(v) || this.busy()) return;
    const existing = this.base();
    this.busy.set(true);
    this.error.set(null);
    try {
      let result: ModifierGroup;
      if (existing) {
        const body = toUpdateRequest(existing, v);
        if (!body) {
          this.visible.set(false);
          return;
        }
        result = await firstValueFrom(this.api.update(existing.id, body, existing.version));
      } else {
        result = await firstValueFrom(this.api.create(toCreateRequest(uuid7(), v)));
      }
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
      this.saved.emit(result);
      this.visible.set(false);
    } catch (e) {
      const r = mapSaveError(this.form, e, this.i18n);
      if (r.stale && existing) await this.reloadAfterConflict(existing.id);
      this.error.set(r.banner);
      if (r.stale) this.stale.emit();
    } finally {
      this.busy.set(false);
    }
  }
}
