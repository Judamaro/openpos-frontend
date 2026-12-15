// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { ModifierGroup } from '../data/models';
import { ModifiersApi } from '../data/modifiers.api';
import { ModifierGroupDialogComponent } from './modifier-group-dialog.component';

const group = (version = 3, name = 'Adiciones'): ModifierGroup => ({
  id: 'g1',
  name,
  min_select: 0,
  max_select: 2,
  status: 'ACTIVE',
  version,
  options: [
    {
      id: 'o1',
      name: 'Queso',
      price_delta: '2000.0000',
      consumes_variant_id: null,
      consumes_quantity: null,
      sort_order: 1,
      status: 'ACTIVE',
    },
  ],
});

interface View {
  form: FormGroup;
  submit: () => Promise<void>;
  error: () => string | null;
}

describe('ModifierGroupDialogComponent', () => {
  function setup(api: Record<string, ReturnType<typeof vi.fn>>) {
    TestBed.configureTestingModule({
      providers: [
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        { provide: ModifiersApi, useValue: api },
        { provide: MessageService, useValue: { add: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(ModifierGroupDialogComponent);
    fixture.componentRef.setInput('group', group());
    fixture.componentRef.setInput('visible', true);
    fixture.detectChanges();
    return fixture.componentInstance as unknown as View;
  }

  it('opens with the option ids and prices, and sends nothing when nothing changed', async () => {
    const api = { update: vi.fn() };
    const cmp = setup(api);
    expect(cmp.form.getRawValue().options).toEqual([
      expect.objectContaining({ id: 'o1', name: 'Queso', price_delta: '2000.0000' }),
    ]);
    await cmp.submit();
    expect(api.update).not.toHaveBeenCalled();
  });

  it('after a version conflict shows the server copy and saves with its version', async () => {
    const api = {
      update: vi
        .fn()
        .mockReturnValueOnce(
          throwError(() => new ApiError({ status: 412, code: 'VERSION_MISMATCH' })),
        )
        .mockReturnValue(of(group(5))),
      get: vi.fn(() => of(group(4, 'Extras'))),
    };
    const cmp = setup(api);
    cmp.form.get('max_select')?.setValue(3);
    await cmp.submit();
    expect(api.update.mock.calls[0][2]).toBe(3);
    expect(cmp.form.get('name')?.value).toBe('Extras');
    expect(cmp.error()).toBeTruthy();
    cmp.form.get('max_select')?.setValue(3);
    await cmp.submit();
    expect(api.update.mock.calls[1][2]).toBe(4);
  });
});
