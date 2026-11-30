// SPDX-License-Identifier: AGPL-3.0-or-later
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { SelectModule } from 'primeng/select';
import { LANGS, Lang, LanguageService } from './language.service';

@Component({
  selector: 'app-language-selector',
  imports: [SelectModule, FormsModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-select
      [options]="options"
      optionLabel="label"
      optionValue="value"
      [ngModel]="language.lang()"
      (ngModelChange)="language.use($event)"
      [ariaLabel]="'common.language' | transloco"
      size="small"
    />
  `,
})
export class LanguageSelectorComponent {
  protected readonly language = inject(LanguageService);
  protected readonly options: { label: string; value: Lang }[] = LANGS.map((l) => ({
    label: l === 'es' ? 'Español' : 'English',
    value: l,
  }));
}
