// SPDX-License-Identifier: AGPL-3.0-or-later
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { defer } from 'rxjs';
import { BranchesApi } from '../data/branches.api';
import { PairingCode, Register } from '../data/models';
import { PairingDialogComponent } from './pairing-dialog.component';

const REGISTER = { id: 'r1', name: 'Caja 1', code: 'C1' } as Register;

@Component({
  imports: [PairingDialogComponent],
  template: `<app-pairing-dialog [(visible)]="visible" [register]="register" />`,
})
class HostComponent {
  visible = signal(false);
  register = REGISTER;
}

describe('PairingDialogComponent', () => {
  let calls: number;

  beforeEach(() => {
    calls = 0;
    const api = {
      createPairingCode: () => {
        calls++;
        const code: PairingCode = {
          code: `CODE${calls}`,
          expires_at: new Date(Date.now() + 600_000).toISOString(),
        };
        // Asynchronous like HTTP: a synchronous mock would turn the old request loop into a hang, not a failure.
        return defer(() => Promise.resolve(code));
      },
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: BranchesApi, useValue: api },
        MessageService,
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
      ],
    });
  });

  it('asks for one code when it opens and keeps showing it', async () => {
    const fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
    expect(calls).toBe(0);

    fixture.componentInstance.visible.set(true);
    await fixture.whenStable();
    await fixture.whenStable();

    // Regression: the effect used to track `busy`, so each finished request asked for another code.
    expect(calls).toBe(1);
    const dialog = fixture.debugElement.children[0].componentInstance as unknown as {
      code: () => PairingCode | null;
      expired: () => boolean;
    };
    expect(dialog.code()?.code).toBe('CODE1');
    expect(dialog.expired()).toBe(false);
  });
});
