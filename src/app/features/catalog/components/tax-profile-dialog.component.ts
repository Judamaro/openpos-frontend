// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import {
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { firstValueFrom } from 'rxjs';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { DIALOG_BREAKPOINTS } from '@shared/ui/dialog';
import { TaxProfile, TaxRate, TaxStatus, UpdateTaxProfileRequest } from '../data/models';
import { mapSaveError } from '../data/save-error';
import { formatRate, moveItem } from '../data/tax-format';
import { TaxesApi } from '../data/taxes.api';

/** Create / edit a tax profile with its ordered rates (the order matters for compound taxes). */
@Component({
  selector: 'app-tax-profile-dialog',
  imports: [
    ReactiveFormsModule,
    FormsModule,
    TranslocoPipe,
    ButtonModule,
    DialogModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    ToggleSwitchModule,
    FieldErrorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [(visible)]="visible"
      [modal]="true"
      [header]="
        (profile() ? 'catalog.taxes.profiles.edit' : 'catalog.taxes.profiles.create') | transloco
      "
      [style]="{ width: '38rem' }"
      [breakpoints]="breakpoints"
    >
      <p-fluid>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-stack" novalidate>
          @if (error()) {
            <p-message severity="error" data-testid="profile-error">{{ error() }}</p-message>
          }
          <div class="form-field">
            <label for="profile-name">{{ 'catalog.taxes.profiles.name' | transloco }}</label>
            <input
              pInputText
              id="profile-name"
              formControlName="name"
              maxlength="100"
              data-testid="profile-name"
            />
            <app-field-error [control]="form.controls.name" />
          </div>

          <div class="form-field">
            <label for="profile-add-rate">{{ 'catalog.taxes.profiles.rates' | transloco }}</label>
            <small class="field-hint">{{ 'catalog.taxes.profiles.ratesHint' | transloco }}</small>
            <ol class="rate-list" data-testid="profile-rates">
              @for (
                r of selected();
                track r.id;
                let i = $index;
                let first = $first;
                let last = $last
              ) {
                <li>
                  <span class="rate-list__label">
                    <strong>{{ i + 1 }}.</strong> {{ r.name }}
                    <small class="field-hint">{{ fmt(r) }}</small>
                  </span>
                  <p-button
                    type="button"
                    icon="pi pi-arrow-up"
                    [text]="true"
                    severity="secondary"
                    [disabled]="first"
                    [ariaLabel]="'catalog.taxes.profiles.moveUp' | transloco"
                    (onClick)="move(i, -1)"
                  />
                  <p-button
                    type="button"
                    icon="pi pi-arrow-down"
                    [text]="true"
                    severity="secondary"
                    [disabled]="last"
                    [ariaLabel]="'catalog.taxes.profiles.moveDown' | transloco"
                    (onClick)="move(i, 1)"
                  />
                  <p-button
                    type="button"
                    icon="pi pi-times"
                    [text]="true"
                    severity="danger"
                    [ariaLabel]="'common.remove' | transloco"
                    (onClick)="removeRate(r.id)"
                  />
                </li>
              }
            </ol>
            @if (!selected().length) {
              <small class="field-hint">{{ 'catalog.taxes.profiles.noRates' | transloco }}</small>
            }
            @if (available().length) {
              <p-select
                inputId="profile-add-rate"
                [options]="available()"
                optionLabel="label"
                optionValue="id"
                [ngModelOptions]="{ standalone: true }"
                [ngModel]="null"
                (ngModelChange)="addRate($event)"
                [placeholder]="'catalog.taxes.profiles.addRate' | transloco"
                appendTo="body"
                data-testid="profile-add-rate"
              />
            }
          </div>

          <div class="switch-row">
            <p-toggleswitch inputId="profile-default" formControlName="is_default" />
            <label for="profile-default">{{ 'catalog.taxes.profiles.default' | transloco }}</label>
          </div>
          @if (profile()) {
            <div class="switch-row">
              <p-toggleswitch inputId="profile-active" formControlName="active" />
              <label for="profile-active">{{ 'catalog.taxes.rates.active' | transloco }}</label>
            </div>
          }
          <div class="actions">
            <span class="spacer"></span>
            <p-button
              type="button"
              severity="secondary"
              [outlined]="true"
              [label]="'common.cancel' | transloco"
              (onClick)="visible.set(false)"
            />
            <p-button
              type="submit"
              [label]="'common.save' | transloco"
              [loading]="busy()"
              data-testid="profile-save"
            />
          </div>
        </form>
      </p-fluid>
    </p-dialog>
  `,
  styles: `
    .switch-row,
    .actions {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .spacer {
      flex: 1;
    }
    .rate-list {
      list-style: none;
      margin: 0.25rem 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .rate-list li {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.25rem 0.5rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: var(--p-content-border-radius);
    }
    .rate-list__label {
      flex: 1;
    }
  `,
})
export class TaxProfileDialogComponent {
  private readonly api = inject(TaxesApi);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  readonly visible = model(false);
  readonly profile = input<TaxProfile | null>(null);
  /** All rates (active and inactive); inactive ones are only listed when already in the profile. */
  readonly rates = input<TaxRate[]>([]);
  readonly saved = output<TaxProfile>();
  readonly stale = output<void>();

  protected readonly breakpoints = DIALOG_BREAKPOINTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly rateIds = signal<string[]>([]);

  protected readonly selected = computed(() => {
    const byId = new Map(this.rates().map((r) => [r.id, r]));
    return this.rateIds()
      .map((id) => byId.get(id))
      .filter((r): r is TaxRate => !!r);
  });
  protected readonly available = computed(() => {
    const used = new Set(this.rateIds());
    return this.rates()
      .filter((r) => r.status === 'ACTIVE' && !used.has(r.id))
      .map((r) => ({
        id: r.id,
        label: `${r.name} (${formatRate(r.rate, r.type)})${r.valid_from || r.valid_to ? ` ${r.valid_from ?? '…'} → ${r.valid_to ?? '…'}` : ''}`,
      }));
  });

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    is_default: new FormControl(false, { nonNullable: true }),
    active: new FormControl(true, { nonNullable: true }),
  });

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      const p = this.profile();
      this.error.set(null);
      this.rateIds.set(
        p ? [...p.rates].sort((a, b) => a.sequence - b.sequence).map((r) => r.rate_id) : [],
      );
      this.form.reset({
        name: p?.name ?? '',
        is_default: p?.is_default ?? false,
        active: (p?.status ?? 'ACTIVE') === 'ACTIVE',
      });
    });
  }

  protected fmt(r: TaxRate): string {
    return formatRate(r.rate, r.type);
  }
  protected move(index: number, delta: number): void {
    this.rateIds.update((l) => moveItem(l, index, delta));
  }
  protected removeRate(id: string): void {
    this.rateIds.update((l) => l.filter((x) => x !== id));
  }
  protected addRate(id: string | null): void {
    if (id) this.rateIds.update((l) => [...l, id]);
  }

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    const existing = this.profile();
    const rateIds = this.rateIds();
    this.busy.set(true);
    this.error.set(null);
    try {
      let result: TaxProfile;
      if (existing) {
        const body: UpdateTaxProfileRequest = {};
        if (v.name.trim() !== existing.name) body.name = v.name.trim();
        const current = [...existing.rates]
          .sort((a, b) => a.sequence - b.sequence)
          .map((r) => r.rate_id);
        if (current.join() !== rateIds.join()) body.rate_ids = rateIds;
        if (v.is_default !== existing.is_default) body.is_default = v.is_default;
        const status: TaxStatus = v.active ? 'ACTIVE' : 'INACTIVE';
        if (status !== existing.status) body.status = status;
        if (!Object.keys(body).length) {
          this.visible.set(false);
          return;
        }
        result = await firstValueFrom(this.api.updateProfile(existing.id, body, existing.version));
      } else {
        result = await firstValueFrom(
          this.api.createProfile({
            name: v.name.trim(),
            rate_ids: rateIds,
            is_default: v.is_default,
          }),
        );
      }
      this.toast.add({
        severity: 'success',
        summary: this.i18n.translate('admin.common.saved'),
        life: 3000,
      });
      this.saved.emit(result);
      this.visible.set(false);
    } catch (e) {
      const r = mapSaveError(this.form, e, this.i18n, { DEFAULT_PROFILE_REQUIRED: 'is_default' });
      this.error.set(r.banner);
      if (r.stale) this.stale.emit();
    } finally {
      this.busy.set(false);
    }
  }
}
