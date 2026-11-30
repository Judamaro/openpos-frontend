// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, computed, signal } from '@angular/core';

const STORAGE_KEY = 'openpos.device';

export interface DeviceInfo {
  device_token: string;
  terminal_id: string | null;
  register_id: string | null;
  branch_id: string | null;
}

function read(): DeviceInfo | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as DeviceInfo) : null;
  } catch {
    return null;
  }
}

/**
 * Paired-terminal info persisted in `localStorage['openpos.device']`.
 * The device token is returned only once by `POST /setup` or `POST /terminals/pair`. F1 adds heartbeat and idle lock.
 */
@Injectable({ providedIn: 'root' })
export class TerminalStore {
  private readonly info = signal<DeviceInfo | null>(read());

  readonly deviceToken = computed(() => this.info()?.device_token ?? null);
  readonly terminalId = computed(() => this.info()?.terminal_id ?? null);
  readonly registerId = computed(() => this.info()?.register_id ?? null);
  readonly branchId = computed(() => this.info()?.branch_id ?? null);
  readonly isPaired = computed(() => !!this.info());

  set(info: DeviceInfo): void {
    this.info.set(info);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(info));
    } catch {
      /* ignore */
    }
  }

  clear(): void {
    this.info.set(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
}
