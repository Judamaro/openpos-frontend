// SPDX-License-Identifier: AGPL-3.0-or-later
import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

/** A unit of measure as people read it: `unit` is translated, the symbols (kg, g, lb...) are the same everywhere. */
@Pipe({ name: 'uom', pure: false })
export class UomPipe implements PipeTransform {
  private readonly i18n = inject(TranslocoService);

  transform(uom: string | null | undefined): string {
    return uom === 'unit' ? this.i18n.translate('common.unit') : (uom ?? '');
  }
}
