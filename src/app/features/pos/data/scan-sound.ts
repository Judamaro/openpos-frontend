// SPDX-License-Identifier: AGPL-3.0-or-later

const SOUND_KEY = 'openpos.pos.scanSound';

/** Whether a scan that adds nothing is also heard (default on), kept per browser. */
export function readScanSound(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== '0';
  } catch {
    return true;
  }
}

export function writeScanSound(on: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
}

let audio: AudioContext | null = null;

/**
 * Two short low tones: the beep of the scanner only says that it read the code, and the cashier is looking at the goods,
 * not at the screen. Silent where the browser has no audio or does not allow it.
 */
export function playScanError(): void {
  if (!readScanSound() || typeof AudioContext !== 'function') return;
  try {
    const ctx = (audio ??= new AudioContext());
    void ctx.resume().catch(() => undefined);
    for (const start of [0, 0.18]) {
      const at = ctx.currentTime + start;
      const tone = ctx.createOscillator();
      const volume = ctx.createGain();
      tone.type = 'square';
      tone.frequency.value = 220;
      volume.gain.setValueAtTime(0.12, at);
      volume.gain.exponentialRampToValueAtTime(0.001, at + 0.14);
      tone.connect(volume).connect(ctx.destination);
      tone.start(at);
      tone.stop(at + 0.15);
    }
  } catch {
    /* no audio device */
  }
}
