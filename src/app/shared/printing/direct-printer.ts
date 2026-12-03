// SPDX-License-Identifier: AGPL-3.0-or-later
import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';

/**
 * TIC-01: raw ESC/POS printing from the browser. The backend renders the ticket as ESC/POS bytes for a printer
 * (paper width, codepage, logo); this service sends them to a thermal printer attached to this computer with
 * WebUSB (USB) or Web Serial (serial, USB-serial and Bluetooth SPP ports). Both need Chrome or Edge and a secure
 * context (HTTPS or localhost). The chosen printer and device are kept per browser, because the device belongs to
 * this machine, not to the user.
 */

/** The connections this browser can drive directly. */
export type DirectConnection = 'USB' | 'SERIAL';
export const SERIAL_BAUD_RATES = [9600, 19200, 38400, 57600, 115200] as const;

/** The device as the browser identifies it, to find it again without asking (`getDevices()` / `getPorts()`). */
export interface DeviceKey {
  vendorId: number | null;
  productId: number | null;
  serialNumber?: string | null;
  label: string;
}

/** The printer this browser prints to directly (`localStorage['openpos.printer']`). */
export interface LocalPrinterConfig {
  printer_id: string;
  printer_name: string;
  connection: DirectConnection;
  paper_width: number;
  device: DeviceKey;
  baud_rate?: number;
}

const STORAGE_KEY = 'openpos.printer';
const USB_CHUNK = 16 * 1024;
const PRINTER_CLASS = 7;

// ---- Minimal WebUSB / Web Serial typings (no @types package in this project) ----
interface UsbEndpoint {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous';
}
interface UsbAlternate {
  interfaceClass: number;
  endpoints: UsbEndpoint[];
}
interface UsbInterface {
  interfaceNumber: number;
  claimed: boolean;
  alternate: UsbAlternate;
}
interface UsbDevice {
  vendorId: number;
  productId: number;
  serialNumber?: string;
  productName?: string;
  manufacturerName?: string;
  opened: boolean;
  configuration: { interfaces: UsbInterface[] } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  releaseInterface(n: number): Promise<void>;
  transferOut(endpoint: number, data: BufferSource): Promise<{ status: string }>;
}
interface Usb {
  getDevices(): Promise<UsbDevice[]>;
  requestDevice(o: { filters: object[] }): Promise<UsbDevice>;
}
interface SerialPortLike {
  getInfo(): { usbVendorId?: number; usbProductId?: number };
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  writable: WritableStream<Uint8Array> | null;
}
interface Serial {
  getPorts(): Promise<SerialPortLike[]>;
  requestPort(o?: object): Promise<SerialPortLike>;
}
type NavigatorWithDevices = Navigator & { usb?: Usb; serial?: Serial };

/** A failure the UI can translate: `code` maps to `printing.direct.errors.<code>`. */
export class DirectPrintError extends Error {
  constructor(
    readonly code:
      | 'unsupported'
      | 'notConfigured'
      | 'deviceMissing'
      | 'ambiguous'
      | 'relink'
      | 'noEndpoint'
      | 'cancelled'
      | 'io',
    message?: string,
  ) {
    super(message ?? code);
  }
}

function read(): LocalPrinterConfig | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as LocalPrinterConfig) : null;
  } catch {
    return null;
  }
}

function hex(n: number | null | undefined): string {
  return n == null ? '----' : n.toString(16).padStart(4, '0');
}

/** The bulk OUT endpoint to write to, preferring the printer-class interface. */
export function findOutEndpoint(
  device: Pick<UsbDevice, 'configuration'>,
): { iface: number; endpoint: number } | null {
  const interfaces = [...(device.configuration?.interfaces ?? [])].sort(
    (a, b) =>
      Number(b.alternate.interfaceClass === PRINTER_CLASS) -
      Number(a.alternate.interfaceClass === PRINTER_CLASS),
  );
  for (const i of interfaces) {
    const out = i.alternate.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');
    if (out) return { iface: i.interfaceNumber, endpoint: out.endpointNumber };
  }
  return null;
}

/** True when the device is the one the config names. */
export function matchesKey(
  key: DeviceKey,
  ids: { vendorId?: number | null; productId?: number | null; serialNumber?: string | null },
): boolean {
  if (key.vendorId !== (ids.vendorId ?? null) || key.productId !== (ids.productId ?? null)) {
    return false;
  }
  return !key.serialNumber || key.serialNumber === (ids.serialNumber ?? null);
}

/** Small ESC/POS test page: init, text, feed and partial cut. */
export function testPage(title: string, lines: string[]): Uint8Array {
  const enc = new TextEncoder();
  const text = [title, ...lines, new Date().toLocaleString(), ''].join('\n');
  // ESC @ (init), ESC a 1 (center), text, ESC d 4 (feed 4 lines), GS V 66 0 (cut with feed).
  return new Uint8Array([
    0x1b,
    0x40,
    0x1b,
    0x61,
    0x01,
    ...enc.encode(text.normalize('NFD').replace(/[̀-ͯ]/g, '')),
    0x1b,
    0x64,
    0x04,
    0x1d,
    0x56,
    0x42,
    0x00,
  ]);
}

/** The device object the user picked in this tab, bound to the key it was saved with. */
interface SessionDevice {
  key: DeviceKey;
  usb?: UsbDevice;
  port?: SerialPortLike;
}

@Injectable({ providedIn: 'root' })
export class DirectPrinter {
  private readonly win = inject(DOCUMENT).defaultView;
  private readonly nav = this.win?.navigator as NavigatorWithDevices | undefined;
  private readonly state = signal<LocalPrinterConfig | null>(read());
  /**
   * The exact device picked in this tab. Bytes go to it while it stays granted; after a reload the saved key must
   * resolve to exactly one granted device, otherwise the send fails and asks for a new link.
   */
  private session: SessionDevice | null = null;

  /** The printer of this browser, or null to print through the browser dialog. */
  readonly config = this.state.asReadonly();
  readonly enabled = computed(() => !!this.state());

  constructor() {
    // Another tab linked or forgot the printer: follow it.
    this.win?.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY || e.key === null) this.state.set(read());
    });
  }

  supports(connection: DirectConnection): boolean {
    const secure = this.nav ? globalThis.isSecureContext !== false : false;
    return secure && (connection === 'USB' ? !!this.nav?.usb : !!this.nav?.serial);
  }

  /** Asks the user to pick the device (needs a user gesture). Rejects with `cancelled` when the chooser is closed. */
  async pick(connection: DirectConnection): Promise<DeviceKey> {
    if (!this.supports(connection)) throw new DirectPrintError('unsupported');
    try {
      if (connection === 'USB') {
        const d = await this.nav!.usb!.requestDevice({ filters: [] });
        const key: DeviceKey = {
          vendorId: d.vendorId,
          productId: d.productId,
          serialNumber: d.serialNumber || null,
          label:
            [d.manufacturerName, d.productName].filter(Boolean).join(' ') ||
            `USB ${hex(d.vendorId)}:${hex(d.productId)}`,
        };
        // Without a serial number the key cannot tell this device from a twin: refuse rather than guess later.
        const twins = (await this.nav!.usb!.getDevices()).filter((x) => matchesKey(key, x));
        if (!key.serialNumber && twins.some((x) => x !== d)) {
          throw new DirectPrintError('ambiguous');
        }
        this.session = { key, usb: d };
        return key;
      }
      const p = await this.nav!.serial!.requestPort();
      const info = p.getInfo();
      const key: DeviceKey = {
        vendorId: info.usbVendorId ?? null,
        productId: info.usbProductId ?? null,
        label:
          info.usbVendorId != null
            ? `Serial ${hex(info.usbVendorId)}:${hex(info.usbProductId)}`
            : 'Serial',
      };
      this.session = { key, port: p };
      return key;
    } catch (e) {
      if (e instanceof DirectPrintError) throw e;
      if (e instanceof DOMException && e.name === 'NotFoundError') {
        throw new DirectPrintError('cancelled');
      }
      throw new DirectPrintError('io', e instanceof Error ? e.message : String(e));
    }
  }

  save(config: LocalPrinterConfig): void {
    this.state.set(config);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      /* storage unavailable: kept for this session only */
    }
  }

  forget(): void {
    this.state.set(null);
    this.session = null;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }

  /** Sends raw bytes to the configured device. */
  async send(bytes: Uint8Array, config = this.state()): Promise<void> {
    if (!config) throw new DirectPrintError('notConfigured');
    if (!this.supports(config.connection)) throw new DirectPrintError('unsupported');
    try {
      // The session device counts only for the key it was picked with (a relink in between makes a new key).
      const session = this.session?.key === config.device ? this.session : null;
      if (config.connection === 'USB') await this.sendUsb(config.device, session?.usb, bytes);
      else await this.sendSerial(config.device, session?.port, bytes, config.baud_rate ?? 9600);
    } catch (e) {
      if (e instanceof DirectPrintError) throw e;
      throw new DirectPrintError('io', e instanceof Error ? e.message : String(e));
    }
  }

  private async sendUsb(
    key: DeviceKey,
    picked: UsbDevice | undefined,
    bytes: Uint8Array,
  ): Promise<void> {
    const devices = await this.nav!.usb!.getDevices();
    const device = picked && devices.includes(picked) ? picked : this.only(devices, key, (d) => d);
    if (!device.opened) await device.open();
    let claimed: number | null = null;
    try {
      if (!device.configuration) await device.selectConfiguration(1);
      const target = findOutEndpoint(device);
      if (!target) throw new DirectPrintError('noEndpoint');
      await device.claimInterface(target.iface);
      claimed = target.iface;
      for (let i = 0; i < bytes.length; i += USB_CHUNK) {
        const r = await device.transferOut(target.endpoint, bytes.slice(i, i + USB_CHUNK));
        if (r.status !== 'ok') throw new DirectPrintError('io', `USB transfer ${r.status}`);
      }
    } finally {
      if (claimed !== null) await device.releaseInterface(claimed).catch(() => undefined);
      await device.close().catch(() => undefined);
    }
  }

  private async sendSerial(
    key: DeviceKey,
    picked: SerialPortLike | undefined,
    bytes: Uint8Array,
    baudRate: number,
  ): Promise<void> {
    const ports = await this.nav!.serial!.getPorts();
    let port: SerialPortLike;
    if (picked && ports.includes(picked)) {
      port = picked;
    } else {
      // A port without USB ids (a native COM/tty port) cannot be recognised after a reload.
      if (key.vendorId == null) throw new DirectPrintError('relink');
      port = this.only(ports, key, (p) => {
        const info = p.getInfo();
        return { vendorId: info.usbVendorId, productId: info.usbProductId };
      });
    }
    await port.open({ baudRate });
    try {
      const writer = port.writable!.getWriter();
      try {
        await writer.write(bytes);
        // close() resolves once everything buffered has been written to the port.
        await writer.close();
      } finally {
        try {
          writer.releaseLock();
        } catch {
          /* already released */
        }
      }
    } finally {
      await port.close().catch(() => undefined);
    }
  }

  /** The single granted device the key names: none → `deviceMissing`, several → `relink` (never a guess). */
  private only<T>(
    items: T[],
    key: DeviceKey,
    ids: (x: T) => {
      vendorId?: number | null;
      productId?: number | null;
      serialNumber?: string | null;
    },
  ): T {
    const matches = items.filter((x) => matchesKey(key, ids(x)));
    if (matches.length === 0) throw new DirectPrintError('deviceMissing');
    if (matches.length > 1) throw new DirectPrintError('relink');
    return matches[0];
  }
}
