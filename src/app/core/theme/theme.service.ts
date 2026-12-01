// SPDX-License-Identifier: AGPL-3.0-or-later
import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { DARK_MODE_CLASS } from './openpos-preset';

export type ThemeMode = 'light' | 'dark' | 'system';
const STORAGE_KEY = 'openpos.theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly doc = inject(DOCUMENT);
  private readonly media =
    this.doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)') ?? null;

  readonly mode = signal<ThemeMode>(this.read());
  private readonly systemDark = signal(this.media?.matches ?? false);
  readonly isDark = computed(() =>
    this.mode() === 'system' ? this.systemDark() : this.mode() === 'dark',
  );

  constructor() {
    this.media?.addEventListener('change', (e) => this.systemDark.set(e.matches));
    effect(() => this.doc.documentElement.classList.toggle(DARK_MODE_CLASS, this.isDark()));
  }

  set(mode: ThemeMode): void {
    this.mode.set(mode);
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      /* ignore */
    }
  }

  /** light -> dark -> system -> light */
  cycle(): void {
    const next: Record<ThemeMode, ThemeMode> = { light: 'dark', dark: 'system', system: 'light' };
    this.set(next[this.mode()]);
  }

  private read(): ThemeMode {
    try {
      const v = localStorage.getItem(STORAGE_KEY);
      return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
    } catch {
      return 'system';
    }
  }
}
