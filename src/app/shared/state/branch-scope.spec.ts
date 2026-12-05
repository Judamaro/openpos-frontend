// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { Subject, throwError } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { AuthStore } from '@core/auth/auth.store';
import { BranchOption, BranchScope } from './branch-scope';

type Page = { data: BranchOption[] };
const b = (id: string, status = 'ACTIVE'): BranchOption => ({ id, code: id, name: id, status });

describe('BranchScope', () => {
  function setup(get: ReturnType<typeof vi.fn>) {
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: { get } },
        { provide: AuthStore, useValue: { hasPermission: () => true, branchId: () => 'main' } },
      ],
    });
    return TestBed.inject(BranchScope);
  }

  it('applies only the latest load', () => {
    const calls: Subject<Page>[] = [];
    const scope = setup(
      vi.fn(() => {
        const s = new Subject<Page>();
        calls.push(s);
        return s;
      }),
    );
    scope.ensureLoaded();
    calls[0].next({ data: [b('main'), b('a')] });
    calls[0].complete();
    scope.invalidate();
    scope.invalidate();
    calls[2].next({ data: [b('main'), b('new')] });
    calls[1].next({ data: [b('main'), b('old')] });
    expect(scope.branches().map((x) => x.id)).toEqual(['main', 'new']);
  });

  it('refreshes after a failed refresh once it was loaded', () => {
    const ok = new Subject<Page>();
    const get = vi
      .fn()
      .mockReturnValueOnce(ok)
      .mockReturnValueOnce(throwError(() => new Error('down')))
      .mockReturnValueOnce(new Subject<Page>());
    const scope = setup(get);
    scope.invalidate(); // never loaded: stays lazy
    expect(get).not.toHaveBeenCalled();
    scope.ensureLoaded();
    ok.next({ data: [b('main')] });
    ok.complete();
    scope.invalidate(); // fails
    scope.invalidate(); // still refreshes
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('a branch change retries after a failed first load', () => {
    const second = new Subject<Page>();
    const get = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(second);
    const scope = setup(get);
    scope.ensureLoaded();
    scope.invalidate();
    second.next({ data: [b('main'), b('new')] });
    expect(get).toHaveBeenCalledTimes(2);
    expect(scope.branches().map((x) => x.id)).toEqual(['main', 'new']);
  });

  it('a branch change during the first load replaces that load', () => {
    const calls: Subject<Page>[] = [];
    const scope = setup(
      vi.fn(() => {
        const s = new Subject<Page>();
        calls.push(s);
        return s;
      }),
    );
    scope.ensureLoaded();
    scope.invalidate();
    calls[1].next({ data: [b('main'), b('new')] });
    calls[0].next({ data: [b('main')] });
    expect(scope.branches().map((x) => x.id)).toEqual(['main', 'new']);
  });

  it('keeps a chosen branch listed after it was deactivated', () => {
    const calls: Subject<Page>[] = [];
    const scope = setup(
      vi.fn(() => {
        const s = new Subject<Page>();
        calls.push(s);
        return s;
      }),
    );
    scope.ensureLoaded();
    calls[0].next({ data: [b('main'), b('a'), b('b')] });
    scope.select('a');
    scope.invalidate();
    calls[1].next({ data: [b('main'), b('a', 'INACTIVE'), b('b')] });
    expect(scope.branchId()).toBe('a');
    expect(scope.branches().map((x) => x.id)).toEqual(['main', 'b', 'a']);
  });
});
