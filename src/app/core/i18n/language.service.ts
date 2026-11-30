// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

export const LANGS = ['es', 'en'] as const;
export type Lang = (typeof LANGS)[number];
const STORAGE_KEY = 'openpos.lang';

@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly transloco = inject(TranslocoService);
  readonly lang = signal<Lang>('es');

  /** Applies the persisted choice (default `es`). Called at app start. */
  init(): void {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    this.use(LANGS.includes(stored as Lang) ? (stored as Lang) : 'es', false);
  }

  use(lang: Lang, persist = true): void {
    this.transloco.setActiveLang(lang);
    this.lang.set(lang);
    this.doc().documentElement.lang = lang;
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, lang);
      } catch {
        /* ignore */
      }
    }
  }

  private doc() {
    return document;
  }
}
