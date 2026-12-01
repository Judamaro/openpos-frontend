// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';

export const LANGS = ['es', 'en'] as const;
export type Lang = (typeof LANGS)[number];
const STORAGE_KEY = 'openpos.lang';

@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly transloco = inject(TranslocoService);
  readonly lang = signal<Lang>('es');

  /**
   * Applies the persisted choice (default `es`) and resolves once its translations are loaded. Called at app start
   * and awaited, so code that calls `translate()` while building the first screen never gets raw keys.
   */
  init(): Promise<void> {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    const lang = LANGS.includes(stored as Lang) ? (stored as Lang) : 'es';
    this.use(lang, false);
    return firstValueFrom(this.transloco.load(lang)).then(
      () => undefined,
      () => undefined, // a failed load must not block start-up; the pipes retry and show keys meanwhile
    );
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
