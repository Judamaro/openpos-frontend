// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import {
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { FluidModule } from 'primeng/fluid';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { catchError, firstValueFrom, of } from 'rxjs';
import { AuthStore } from '@core/auth/auth.store';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { FieldErrorComponent } from '@shared/forms/field-error.component';
import { applyApiErrors } from '@shared/forms/form-error-mapper';
import { PageHeaderComponent } from '@shared/ui/page-header/page-header.component';
import { BranchesApi } from '../data/branches.api';
import { Register } from '../data/models';
import {
  PAPER_WIDTHS,
  PaperWidth,
  PrintTemplate,
  Printer,
  TEMPLATE_TYPES,
  TemplatePreview,
  TemplateType,
} from '../data/platform.models';
import { PrintingApi } from '../data/printing.api';
import { referenceFor } from '../data/template-reference';
import { templateErrorPosition, offsetOf } from '../data/template-error';

const STARTER_BODY = `{{#center}}{{#bold}}{{business.legal_name}}{{/bold}}{{/center}}
{{rule}}
{{#cols}}Ticket|{{ticket_number}}{{/cols}}
{{#lines}}
{{name}}
{{#cols}}{{quantity}} x {{unit_price}}|{{total}}{{/cols}}
{{/lines}}
{{rule}}
{{#bold}}{{#cols}}TOTAL|{{symbol}}{{total}}{{/cols}}{{/bold}}
{{cut}}
`;

/** TIC-01: Mustache template editor with a variable reference and a server-side preview of the saved template. */
@Component({
  selector: 'app-print-template-editor-page',
  imports: [
    FormsModule,
    ReactiveFormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonModule,
    FluidModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    ToggleSwitchModule,
    FieldErrorComponent,
    PageHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      [title]="
        (isNew() ? 'admin.printing.editor.titleNew' : 'admin.printing.editor.title') | transloco
      "
      [subtitle]="'admin.printing.editor.subtitle' | transloco"
    >
      <a pButton routerLink="/admin/printing" [outlined]="true" severity="secondary">
        <i class="pi pi-arrow-left" aria-hidden="true"></i>
        {{ 'common.back' | transloco }}
      </a>
    </app-page-header>
    @if (error()) {
      <p-message severity="error" class="block" data-testid="template-error">{{
        error()
      }}</p-message>
    }
    <p-fluid>
      <form [formGroup]="form" (ngSubmit)="save()" novalidate>
        <div class="panel form-grid">
          <div class="form-field">
            <label for="tp-name">{{ 'admin.printing.templates.name' | transloco }}</label>
            <input
              pInputText
              id="tp-name"
              formControlName="name"
              maxlength="120"
              data-testid="template-name"
            />
            <app-field-error [control]="form.controls.name" />
          </div>
          <div class="form-field">
            <label for="tp-type">{{ 'admin.printing.templates.type' | transloco }}</label>
            <p-select
              inputId="tp-type"
              formControlName="type"
              [options]="typeOptions()"
              optionLabel="label"
              optionValue="value"
              appendTo="body"
            />
          </div>
          <div class="form-field">
            <label for="tp-paper">{{ 'admin.printing.paperWidth' | transloco }}</label>
            <p-select
              inputId="tp-paper"
              formControlName="paper_width"
              [options]="paperOptions"
              optionLabel="label"
              optionValue="value"
              appendTo="body"
            />
          </div>
          <div class="form-field">
            <label for="tp-register">{{ 'admin.printing.templates.register' | transloco }}</label>
            <p-select
              inputId="tp-register"
              formControlName="register_id"
              [options]="registers()"
              optionLabel="name"
              optionValue="id"
              [showClear]="true"
              [placeholder]="'admin.printing.templates.allRegisters' | transloco"
              appendTo="body"
            />
          </div>
          <div class="switch-row">
            <p-toggleswitch inputId="tp-default" formControlName="is_default" />
            <label for="tp-default">{{ 'admin.printing.templates.default' | transloco }}</label>
          </div>
        </div>

        <div class="editor">
          <div class="panel editor__main">
            <label for="tp-body">{{ 'admin.printing.editor.body' | transloco }}</label>
            <textarea
              #bodyArea
              id="tp-body"
              class="code"
              rows="22"
              spellcheck="false"
              wrap="off"
              formControlName="body"
              data-testid="template-body"
              [attr.aria-describedby]="'tp-body-hint'"
            ></textarea>
            <small id="tp-body-hint" class="field-hint">{{
              'admin.printing.editor.hint' | transloco
            }}</small>
            <app-field-error [control]="form.controls.body" />
          </div>
          <aside class="panel reference" aria-labelledby="ref-h" data-testid="template-reference">
            <h2 id="ref-h">{{ 'admin.printing.reference.title' | transloco }}</h2>
            <p class="field-hint">{{ 'admin.printing.reference.hint' | transloco }}</p>
            @for (g of reference(); track g.id) {
              <h3>{{ 'admin.printing.reference.groups.' + g.id | transloco }}</h3>
              <ul>
                @for (v of g.items; track v.id) {
                  <li>
                    <button
                      type="button"
                      class="var"
                      [title]="'admin.printing.reference.items.' + v.id | transloco"
                      (click)="insert(v.snippet)"
                    >
                      <code>{{ v.snippet }}</code>
                      <span>{{ 'admin.printing.reference.items.' + v.id | transloco }}</span>
                    </button>
                  </li>
                }
              </ul>
            }
          </aside>
        </div>

        <div class="actions">
          <p-button
            type="button"
            icon="pi pi-eye"
            severity="secondary"
            [outlined]="true"
            [label]="'admin.printing.editor.preview' | transloco"
            [loading]="previewing()"
            [disabled]="!canManage()"
            data-testid="template-preview"
            (onClick)="preview()"
          />
          <p-button
            type="submit"
            icon="pi pi-save"
            [label]="'common.save' | transloco"
            [loading]="busy()"
            [disabled]="!canManage()"
            data-testid="template-save"
          />
        </div>
      </form>
    </p-fluid>

    @if (previewData(); as p) {
      <section class="panel preview" aria-labelledby="pv-h" data-testid="template-preview-result">
        <div class="preview__head">
          <h2 id="pv-h">{{ 'admin.printing.editor.previewTitle' | transloco }}</h2>
          @if (printers().length) {
            <p-select
              [options]="printers()"
              optionLabel="name"
              optionValue="id"
              [showClear]="true"
              [ngModel]="previewPrinter()"
              (ngModelChange)="previewPrinter.set($event)"
              [ariaLabel]="'admin.printing.editor.previewPrinter' | transloco"
              [placeholder]="'admin.printing.editor.previewPrinter' | transloco"
              appendTo="body"
            />
          }
        </div>
        <pre class="ticket" [style.width.ch]="p.columns + 4">{{ p.text }}</pre>
      </section>
    }
  `,
  styles: `
    .block {
      display: block;
      margin-bottom: 1rem;
    }
    .switch-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .editor {
      display: grid;
      grid-template-columns: 1fr;
      gap: 1rem;
      margin: 1rem 0;
      @media (min-width: 992px) {
        grid-template-columns: minmax(0, 2fr) minmax(16rem, 1fr);
      }
    }
    .editor__main {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }
    .code {
      width: 100%;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.9rem;
      line-height: 1.4;
      tab-size: 2;
      padding: 0.75rem;
      color: var(--p-inputtext-color);
      background: var(--p-inputtext-background);
      border: 1px solid var(--p-inputtext-border-color);
      border-radius: var(--p-inputtext-border-radius);
      resize: vertical;
    }
    .code:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: 1px;
    }
    .reference {
      max-height: 38rem;
      overflow: auto;
    }
    .reference h2 {
      margin: 0 0 0.25rem;
      font-size: 1.05rem;
    }
    .reference h3 {
      margin: 0.75rem 0 0.25rem;
      font-size: 0.9rem;
      color: var(--p-text-muted-color);
    }
    .reference ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .var {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.1rem;
      width: 100%;
      padding: 0.3rem 0.4rem;
      background: none;
      border: 0;
      border-radius: 0.35rem;
      color: var(--p-text-color);
      text-align: left;
      cursor: pointer;
    }
    .var:hover,
    .var:focus-visible {
      background: var(--p-content-hover-background);
    }
    .var code {
      font-size: 0.8rem;
      overflow-wrap: anywhere;
    }
    .var span {
      font-size: 0.8rem;
      color: var(--p-text-muted-color);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      justify-content: flex-end;
    }
    .preview {
      margin-top: 1rem;
    }
    .preview__head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .preview h2 {
      margin: 0;
      font-size: 1.05rem;
    }
    /* A ticket is always black on white, in both themes. */
    .ticket {
      max-width: 100%;
      margin: 0.75rem 0 0;
      padding: 0.75rem;
      overflow-x: auto;
      background: #fff;
      color: #000;
      border: 1px dashed #666;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.85rem;
    }
  `,
})
export class PrintTemplateEditorPage implements OnInit {
  private readonly api = inject(PrintingApi);
  private readonly branchesApi = inject(BranchesApi);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);
  private readonly i18n = inject(TranslocoService);

  /** Route param `:id`; "new" creates. */
  readonly id = input<string>('new');
  private readonly bodyArea = viewChild<ElementRef<HTMLTextAreaElement>>('bodyArea');

  protected readonly template = signal<PrintTemplate | null>(null);
  protected readonly registers = signal<Register[]>([]);
  protected readonly printers = signal<Printer[]>([]);
  protected readonly busy = signal(false);
  protected readonly previewing = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly previewData = signal<TemplatePreview | null>(null);
  protected readonly previewPrinter = signal<string | null>(null);
  protected readonly isNew = computed(() => this.id() === 'new');
  protected readonly canManage = computed(() =>
    this.auth.hasPermission('settings.printing.manage'),
  );
  protected readonly paperOptions = PAPER_WIDTHS.map((value) => ({ value, label: `${value} mm` }));
  protected readonly typeOptions = computed(() =>
    TEMPLATE_TYPES.map((value) => ({
      value,
      label: this.i18n.translate(`admin.printing.templateTypes.${value}`),
    })),
  );

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(120)],
    }),
    type: new FormControl<TemplateType>('RECEIPT', { nonNullable: true }),
    paper_width: new FormControl<PaperWidth>(80, { nonNullable: true }),
    register_id: new FormControl<string | null>(null),
    is_default: new FormControl(false, { nonNullable: true }),
    body: new FormControl(STARTER_BODY, { nonNullable: true, validators: [Validators.required] }),
  });

  protected readonly typeValue = signal<TemplateType>('RECEIPT');
  protected readonly reference = computed(() => referenceFor(this.typeValue()));

  ngOnInit(): void {
    this.form.controls.type.valueChanges.subscribe((t) => this.typeValue.set(t));
    void firstValueFrom(
      this.branchesApi.registers().pipe(catchError(() => of([] as Register[]))),
    ).then((r) => this.registers.set(r));
    void firstValueFrom(this.api.printers().pipe(catchError(() => of([] as Printer[])))).then((p) =>
      this.printers.set(p),
    );
    if (!this.isNew()) void this.load();
  }

  private async load(): Promise<void> {
    try {
      this.apply(await firstValueFrom(this.api.template(this.id())));
    } catch (e) {
      this.error.set(apiErrorMessage(this.i18n, e));
    }
  }

  private apply(t: PrintTemplate): void {
    this.template.set(t);
    this.typeValue.set(t.type);
    this.form.reset({
      name: t.name,
      type: t.type,
      paper_width: t.paper_width,
      register_id: t.register_id,
      is_default: t.is_default,
      body: t.body,
    });
    this.form.controls.type.disable();
  }

  /** Inserts a snippet at the cursor of the code area. */
  protected insert(snippet: string): void {
    const el = this.bodyArea()?.nativeElement;
    const ctrl = this.form.controls.body;
    if (!el) {
      ctrl.setValue(ctrl.value + snippet);
      return;
    }
    const start = el.selectionStart ?? ctrl.value.length;
    const end = el.selectionEnd ?? start;
    ctrl.setValue(ctrl.value.slice(0, start) + snippet + ctrl.value.slice(end));
    ctrl.markAsDirty();
    el.focus();
    const pos = start + snippet.length;
    queueMicrotask(() => el.setSelectionRange(pos, pos));
  }

  /** Persists the form; returns the saved template or null when it failed (errors are shown). */
  private async persist(): Promise<PrintTemplate | null> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return null;
    const v = this.form.getRawValue();
    this.error.set(null);
    try {
      const existing = this.template();
      if (existing) {
        const body = {
          name: v.name.trim(),
          body: v.body,
          is_default: v.is_default,
          paper_width: v.paper_width,
          register_id: v.register_id,
        };
        const saved = await firstValueFrom(
          this.api.updateTemplate(existing.id, body, existing.version),
        );
        this.apply(saved);
        return saved;
      }
      const saved = await firstValueFrom(
        this.api.createTemplate({
          type: v.type,
          name: v.name.trim(),
          body: v.body,
          is_default: v.is_default,
          paper_width: v.paper_width,
          register_id: v.register_id,
        }),
      );
      this.apply(saved);
      await this.router.navigate(['/admin/printing/templates', saved.id], { replaceUrl: true });
      return saved;
    } catch (e) {
      this.handleError(e);
      return null;
    }
  }

  private handleError(e: unknown): void {
    if (isVersionConflict(e)) {
      this.error.set(this.i18n.translate('admin.common.stale'));
      if (!this.isNew()) void this.load();
      return;
    }
    if (isApiError(e) && e.code === 'TEMPLATE_INVALID') {
      const pos = templateErrorPosition(e);
      this.error.set(
        pos
          ? this.i18n.translate('admin.printing.editor.invalidAt', pos)
          : apiErrorMessage(this.i18n, e),
      );
      this.focusPosition(pos);
      return;
    }
    if (isApiError(e)) {
      const { unmapped } = applyApiErrors(this.form, e);
      if (unmapped.length || !e.fieldErrors.length) this.error.set(apiErrorMessage(this.i18n, e));
      return;
    }
    this.error.set(apiErrorMessage(this.i18n, e));
  }

  private focusPosition(pos: { line: number; column: number } | null): void {
    const el = this.bodyArea()?.nativeElement;
    if (!el || !pos) return;
    const at = offsetOf(this.form.controls.body.value, pos.line, pos.column);
    el.focus();
    el.setSelectionRange(at, at);
  }

  protected async save(): Promise<void> {
    if (this.busy() || !this.canManage()) return;
    this.busy.set(true);
    try {
      if (await this.persist()) {
        this.toast.add({
          severity: 'success',
          summary: this.i18n.translate('admin.common.saved'),
          life: 3000,
        });
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** The server renders the SAVED template, so unsaved edits are saved first. */
  protected async preview(): Promise<void> {
    if (this.previewing() || !this.canManage()) return;
    this.previewing.set(true);
    try {
      let t = this.template();
      if (!t || this.form.dirty) t = await this.persist();
      if (!t) return;
      this.previewData.set(
        await firstValueFrom(this.api.preview(t.id, this.previewPrinter() ?? undefined)),
      );
    } catch (e) {
      this.handleError(e);
    } finally {
      this.previewing.set(false);
    }
  }
}
