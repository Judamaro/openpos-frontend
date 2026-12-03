// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import {
  DirectPrintError,
  DirectPrinter,
  LocalPrinterConfig,
  findOutEndpoint,
  matchesKey,
  testPage,
} from './direct-printer';

const CONFIG: LocalPrinterConfig = {
  printer_id: 'p1',
  printer_name: 'Caja 1',
  connection: 'USB',
  paper_width: 80,
  device: { vendorId: 0x0416, productId: 0x5011, serialNumber: null, label: 'POS-80' },
};

function fakeUsbDevice(overrides: Record<string, unknown> = {}) {
  return {
    vendorId: 0x0416,
    productId: 0x5011,
    opened: false,
    configuration: {
      interfaces: [
        {
          interfaceNumber: 0,
          claimed: false,
          alternate: {
            interfaceClass: 7,
            endpoints: [
              { endpointNumber: 1, direction: 'in', type: 'bulk' },
              { endpointNumber: 2, direction: 'out', type: 'bulk' },
            ],
          },
        },
      ],
    },
    open: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    selectConfiguration: vi.fn().mockResolvedValue(undefined),
    claimInterface: vi.fn().mockResolvedValue(undefined),
    releaseInterface: vi.fn().mockResolvedValue(undefined),
    transferOut: vi.fn().mockResolvedValue({ status: 'ok' }),
    ...overrides,
  };
}

function fakePort(info: object = { usbVendorId: 0x0416, usbProductId: 0x5011 }) {
  const write = vi.fn().mockResolvedValue(undefined);
  const close = vi.fn().mockResolvedValue(undefined);
  const releaseLock = vi.fn();
  const port = {
    getInfo: () => info,
    open: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    writable: { getWriter: () => ({ write, close, releaseLock }) },
  };
  return { port, write, close, releaseLock };
}

function setNavigator(key: 'usb' | 'serial', value: unknown): void {
  Object.defineProperty(navigator, key, { value, configurable: true });
}

describe('direct printer helpers', () => {
  it('findOutEndpoint prefers the printer-class interface and its bulk OUT endpoint', () => {
    const device = {
      configuration: {
        interfaces: [
          {
            interfaceNumber: 0,
            claimed: false,
            alternate: {
              interfaceClass: 255,
              endpoints: [{ endpointNumber: 5, direction: 'out' as const, type: 'bulk' as const }],
            },
          },
          {
            interfaceNumber: 1,
            claimed: false,
            alternate: {
              interfaceClass: 7,
              endpoints: [{ endpointNumber: 3, direction: 'out' as const, type: 'bulk' as const }],
            },
          },
        ],
      },
    };
    expect(findOutEndpoint(device)).toEqual({ iface: 1, endpoint: 3 });
    expect(findOutEndpoint({ configuration: null })).toBeNull();
  });

  it('matchesKey compares vendor/product and the serial number when known', () => {
    const key = { vendorId: 1, productId: 2, serialNumber: 'A', label: '' };
    expect(matchesKey(key, { vendorId: 1, productId: 2, serialNumber: 'A' })).toBe(true);
    expect(matchesKey(key, { vendorId: 1, productId: 2, serialNumber: 'B' })).toBe(false);
    expect(matchesKey({ ...key, serialNumber: null }, { vendorId: 1, productId: 2 })).toBe(true);
    expect(matchesKey(key, { vendorId: 1, productId: 3 })).toBe(false);
  });

  it('testPage starts with ESC @, strips accents and ends with a cut', () => {
    const bytes = testPage('Prueba', ['Impresión']);
    expect([...bytes.slice(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...bytes.slice(-4)]).toEqual([0x1d, 0x56, 0x42, 0x00]);
    expect(new TextDecoder().decode(bytes)).toContain('Impresion');
  });
});

describe('DirectPrinter', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });
  afterEach(() => {
    setNavigator('usb', undefined);
    setNavigator('serial', undefined);
  });

  it('keeps the config per browser and forgets it', () => {
    const p = TestBed.inject(DirectPrinter);
    p.save(CONFIG);
    expect(JSON.parse(localStorage.getItem('openpos.printer')!)).toEqual(CONFIG);
    expect(p.enabled()).toBe(true);
    p.forget();
    expect(localStorage.getItem('openpos.printer')).toBeNull();
    expect(p.config()).toBeNull();
  });

  it('sends USB bytes in chunks to the bulk OUT endpoint and releases the device', async () => {
    const device = fakeUsbDevice();
    setNavigator('usb', { getDevices: vi.fn().mockResolvedValue([device]) });
    const p = TestBed.inject(DirectPrinter);
    p.save(CONFIG);

    await p.send(new Uint8Array(20 * 1024));

    expect(device.open).toHaveBeenCalled();
    expect(device.claimInterface).toHaveBeenCalledWith(0);
    expect(device.transferOut).toHaveBeenCalledTimes(2);
    expect(device.transferOut.mock.calls[0][0]).toBe(2);
    expect(device.releaseInterface).toHaveBeenCalledWith(0);
    expect(device.close).toHaveBeenCalled();
  });

  it('fails with deviceMissing when the linked USB device is not connected', async () => {
    setNavigator('usb', { getDevices: vi.fn().mockResolvedValue([]) });
    const p = TestBed.inject(DirectPrinter);
    p.save(CONFIG);
    await expect(p.send(new Uint8Array([1]))).rejects.toMatchObject({ code: 'deviceMissing' });
  });

  it('fails with unsupported when the browser has no WebUSB', async () => {
    const p = TestBed.inject(DirectPrinter);
    p.save(CONFIG);
    await expect(p.send(new Uint8Array([1]))).rejects.toBeInstanceOf(DirectPrintError);
    await expect(p.send(new Uint8Array([1]))).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('writes to the serial port at the configured baud rate', async () => {
    const { port, write, close, releaseLock } = fakePort();
    setNavigator('serial', { getPorts: vi.fn().mockResolvedValue([port]) });
    const p = TestBed.inject(DirectPrinter);
    p.save({ ...CONFIG, connection: 'SERIAL', baud_rate: 19200 });

    await p.send(new Uint8Array([1, 2, 3]));

    expect(port.open).toHaveBeenCalledWith({ baudRate: 19200 });
    expect(write).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]));
    // The writer is closed (flushed) before its lock is released and the port closed.
    expect(close.mock.invocationCallOrder[0]).toBeLessThan(releaseLock.mock.invocationCallOrder[0]);
    expect(releaseLock.mock.invocationCallOrder[0]).toBeLessThan(
      port.close.mock.invocationCallOrder[0],
    );
  });

  it('asks for a new link when the saved serial ids match several ports', async () => {
    setNavigator('serial', {
      getPorts: vi.fn().mockResolvedValue([fakePort().port, fakePort().port]),
    });
    const p = TestBed.inject(DirectPrinter);
    p.save({ ...CONFIG, connection: 'SERIAL' });
    await expect(p.send(new Uint8Array([1]))).rejects.toMatchObject({ code: 'relink' });
  });

  it('never guesses a serial port without USB ids after a reload', async () => {
    const { port } = fakePort({});
    setNavigator('serial', { getPorts: vi.fn().mockResolvedValue([port]) });
    const p = TestBed.inject(DirectPrinter);
    p.save({
      ...CONFIG,
      connection: 'SERIAL',
      device: { vendorId: null, productId: null, label: 'Serial' },
    });
    await expect(p.send(new Uint8Array([1]))).rejects.toMatchObject({ code: 'relink' });
    expect(port.open).not.toHaveBeenCalled();
  });

  it('writes to the exact serial port picked in this tab, even among twins', async () => {
    const picked = fakePort();
    const twin = fakePort();
    setNavigator('serial', {
      requestPort: vi.fn().mockResolvedValue(picked.port),
      getPorts: vi.fn().mockResolvedValue([twin.port, picked.port]),
    });
    const p = TestBed.inject(DirectPrinter);
    const device = await p.pick('SERIAL');
    p.save({ ...CONFIG, connection: 'SERIAL', device });

    await p.send(new Uint8Array([7]));

    expect(picked.write).toHaveBeenCalled();
    expect(twin.port.open).not.toHaveBeenCalled();
  });

  it('refuses to link a USB device without serial number when a twin is granted', async () => {
    const chosen = fakeUsbDevice();
    setNavigator('usb', {
      requestDevice: vi.fn().mockResolvedValue(chosen),
      getDevices: vi.fn().mockResolvedValue([chosen, fakeUsbDevice()]),
    });
    const p = TestBed.inject(DirectPrinter);
    await expect(p.pick('USB')).rejects.toMatchObject({ code: 'ambiguous' });
  });

  it('fails instead of picking one of two USB twins after a reload', async () => {
    setNavigator('usb', {
      getDevices: vi.fn().mockResolvedValue([fakeUsbDevice(), fakeUsbDevice()]),
    });
    const p = TestBed.inject(DirectPrinter);
    p.save(CONFIG);
    await expect(p.send(new Uint8Array([1]))).rejects.toMatchObject({ code: 'relink' });
  });
});
