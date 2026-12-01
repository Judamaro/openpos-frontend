// SPDX-License-Identifier: AGPL-3.0-or-later
/** Whole seconds left until `expiresAt` (never negative). */
export function remainingSeconds(expiresAt: string, now: number = Date.now()): number {
  const t = Date.parse(expiresAt);
  return Number.isNaN(t) ? 0 : Math.max(0, Math.ceil((t - now) / 1000));
}

/** `mm:ss` countdown label. */
export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}
