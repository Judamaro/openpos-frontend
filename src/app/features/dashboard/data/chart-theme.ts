// SPDX-License-Identifier: AGPL-3.0-or-later

export interface ChartPalette {
  text: string;
  muted: string;
  border: string;
  /** Panel background (tooltips, slice separators). */
  surface: string;
  /** Categorical series colors. */
  series: string[];
}

const SERIES: readonly [string, string][] = [
  ['--p-primary-500', '#10b981'],
  ['--p-sky-500', '#0ea5e9'],
  ['--p-amber-500', '#f59e0b'],
  ['--p-violet-500', '#8b5cf6'],
  ['--p-rose-500', '#f43f5e'],
  ['--p-teal-500', '#14b8a6'],
  ['--p-orange-500', '#f97316'],
  ['--p-slate-500', '#64748b'],
];

/** Reads the PrimeNG theme CSS variables from `el` (so light/dark follow the active theme). ECharts needs real colors. */
export function readPalette(el: Element): ChartPalette {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    text: v('--p-text-color', '#334155'),
    muted: v('--p-text-muted-color', '#64748b'),
    border: v('--p-content-border-color', '#e2e8f0'),
    surface: v('--p-content-background', '#ffffff'),
    series: SERIES.map(([name, fallback]) => v(name, fallback)),
  };
}
