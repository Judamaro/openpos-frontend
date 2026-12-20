// SPDX-License-Identifier: AGPL-3.0-or-later

export interface ScannerConfig {
  /** Max milliseconds between two keys of the same burst (barcode scanners type at < 50 ms/key). */
  maxGapMs: number;
  /** Shortest code accepted (a few quick keystrokes followed by Enter are not a scan). */
  minLength: number;
  /** Key that ends the code. */
  terminator: string;
}

export const DEFAULT_SCANNER_CONFIG: ScannerConfig = {
  maxGapMs: 50,
  minLength: 4,
  terminator: 'Enter',
};

/**
 * Pure state machine that tells scanner bursts from human typing by inter-key timing: a printable key arriving
 * more than `maxGapMs` after the previous one restarts the buffer, so slow typing never reaches `minLength`
 * inside one burst. The terminator ends the code; shorter buffers are discarded.
 */
export class ScannerDetector {
  private buffer = '';
  private last = 0;

  constructor(private readonly config: ScannerConfig = DEFAULT_SCANNER_CONFIG) {}

  /** Feeds one key (`KeyboardEvent.key`) with its timestamp in ms. Returns the scanned code, or null. */
  feed(key: string, timeMs: number): string | null {
    if (key === this.config.terminator) {
      const code = this.buffer;
      this.reset();
      return code.length >= this.config.minLength ? code : null;
    }
    if (key.length !== 1) return null; // Shift, F-keys, arrows...: ignored, do not break the burst
    if (this.buffer && timeMs - this.last > this.config.maxGapMs) this.buffer = '';
    this.buffer += key;
    this.last = timeMs;
    return null;
  }

  /** The printable keys of the burst in progress (at least the last one typed). */
  get burst(): string {
    return this.buffer;
  }

  /** True while the buffer holds a burst that has already reached the minimum length. */
  get looksLikeScan(): boolean {
    return this.buffer.length >= this.config.minLength;
  }

  reset(): void {
    this.buffer = '';
    this.last = 0;
  }
}
