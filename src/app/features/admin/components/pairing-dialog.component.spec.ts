// SPDX-License-Identifier: AGPL-3.0-or-later
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { defer } from 'rxjs';
import { BranchesApi } from '../data/branches.api';
import { PairingCode, Register } from '../data/models';
import { PairingDialogComponent } from './pairing-dialog.component';

const CAJA_1 = { id: 'r1', name: 'Caja 1', code: 'C1' } as Register;
const CAJA_2 = { id: 'r2', name: 'Caja 2', code: 'C2' } as Register;

@Component({
  imports: [PairingDialogComponent],
  template: `<app-pairing-dialog [(visible)]="visible" [register]="register()" />`,
})
class HostComponent {
  visible = signal(false);
  register = signal<Register | null>(CAJA_1);
}

interface DialogView {
  code: () => PairingCode | null;
  expired: () => boolean;
  busy: () => boolean;
}

describe('PairingDialogComponent', () => {
  /** One entry per request: the register asked for and the function that answers it. */
  let requests: { registerId: string; answer: () => void }[];

  beforeEach(() => {
    requests = [];
    const api = {
      createPairingCode: (registerId: string) =>
        // Asynchronous like HTTP (a synchronous mock would turn a request loop into a hang, not a failure),
        // and answered on demand so a test can choose the order of the responses.
        defer(
          () =>
            new Promise<PairingCode>((resolve) =>
              requests.push({
                registerId,
                answer: () =>
                  resolve({
                    code: `CODE-${registerId}`,
                    expires_at: new Date(Date.now() + 600_000).toISOString(),
                  }),
              }),
            ),
        ),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: BranchesApi, useValue: api },
        MessageService,
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
      ],
    });
  });

  async function setup() {
    const fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
    const dialog = fixture.debugElement.children[0].componentInstance as unknown as DialogView;
    const settle = async () => {
      await Promise.resolve();
      await fixture.whenStable();
    };
    return { host: fixture.componentInstance, dialog, settle };
  }

  it('asks for one code when it opens and keeps showing it', async () => {
    const { host, dialog, settle } = await setup();
    expect(requests.length).toBe(0);

    host.visible.set(true);
    await settle();
    requests[0].answer();
    await settle();

    // Regression: the effect used to track `busy`, so each finished request asked for another code.
    expect(requests.length).toBe(1);
    expect(dialog.code()?.code).toBe('CODE-r1');
    expect(dialog.expired()).toBe(false);
    expect(dialog.busy()).toBe(false);
  });

  it('drops the code of a register that is no longer selected and asks for the current one', async () => {
    const { host, dialog, settle } = await setup();
    host.visible.set(true);
    await settle();
    host.register.set(CAJA_2);
    await settle();

    expect(requests.map((r) => r.registerId)).toEqual(['r1', 'r2']);
    requests[0].answer(); // the late answer for Caja 1
    await settle();
    expect(dialog.code()).toBeNull();
    expect(dialog.busy()).toBe(true);

    requests[1].answer();
    await settle();
    expect(dialog.code()?.code).toBe('CODE-r2');
    expect(dialog.busy()).toBe(false);
  });

  it('ignores an answer that arrives after the dialog closed', async () => {
    const { host, dialog, settle } = await setup();
    host.visible.set(true);
    await settle();
    host.visible.set(false);
    await settle();

    requests[0].answer();
    await settle();
    expect(dialog.code()).toBeNull();
    expect(dialog.busy()).toBe(false);
  });
});
