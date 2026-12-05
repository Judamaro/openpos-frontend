// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { BranchesApi } from '../data/branches.api';
import { Branch } from '../data/models';
import { BranchDialogComponent } from './branch-dialog.component';

const branch: Branch = {
  id: 'b1',
  code: 'CENTRO',
  name: 'Centro',
  address: null,
  phone: null,
  timezone: null,
  fiscal_establishment_code: null,
  status: 'ACTIVE',
  is_main: true,
  version: 3,
};

interface View {
  form: FormGroup;
  error: () => string | null;
  submit: () => Promise<void>;
}

describe('BranchDialogComponent', () => {
  function setup(api: Record<string, ReturnType<typeof vi.fn>>, editing: Branch | null) {
    TestBed.configureTestingModule({
      providers: [
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        MessageService,
        { provide: BranchesApi, useValue: api },
      ],
    });
    const fixture = TestBed.createComponent(BranchDialogComponent);
    fixture.componentRef.setInput('branch', editing);
    fixture.componentRef.setInput('visible', true);
    fixture.detectChanges();
    return fixture.componentInstance as unknown as View;
  }

  it('creates a branch with the code in upper case', async () => {
    const createBranch = vi.fn(() => of(branch));
    const view = setup({ createBranch }, null);
    view.form.patchValue({ code: 'norte', name: 'Norte' });
    await view.submit();
    expect(createBranch).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'NORTE', name: 'Norte', address: null }),
    );
  });

  it('rejects a code outside the backend format', async () => {
    const createBranch = vi.fn();
    const view = setup({ createBranch }, null);
    view.form.patchValue({ code: 'n', name: 'Norte' });
    await view.submit();
    expect(createBranch).not.toHaveBeenCalled();
  });

  it('edits only the changed fields with the branch version, code locked', async () => {
    const updateBranch = vi.fn(() => of(branch));
    const view = setup({ updateBranch }, branch);
    expect(view.form.controls['code'].disabled).toBe(true);
    view.form.patchValue({ phone: '601 555' });
    await view.submit();
    expect(updateBranch).toHaveBeenCalledWith('b1', { phone: '601 555' }, 3);
  });

  it('after a version conflict the opening cannot save again until reopened', async () => {
    const updateBranch = vi.fn(() => throwError(() => new ApiError({ status: 412 })));
    const view = setup({ updateBranch }, branch);
    view.form.patchValue({ phone: '601' });
    await view.submit();
    await view.submit();
    expect(updateBranch).toHaveBeenCalledTimes(1);
  });

  it('pins BRANCH_CODE_TAKEN to the code field', async () => {
    const createBranch = vi.fn(() =>
      throwError(() => new ApiError({ status: 409, code: 'BRANCH_CODE_TAKEN', detail: 'taken' })),
    );
    const view = setup({ createBranch }, null);
    view.form.patchValue({ code: 'CENTRO', name: 'Otra' });
    await view.submit();
    expect(view.form.controls['code'].errors).toBeTruthy();
    expect(view.error()).toBeNull();
  });
});
