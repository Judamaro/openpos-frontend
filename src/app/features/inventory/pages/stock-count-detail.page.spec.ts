// SPDX-License-Identifier: AGPL-3.0-or-later
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { MessageService } from 'primeng/api';
import { Observable, Subject, of, throwError } from 'rxjs';
import { ApiError } from '@core/api/problem';
import { AuthStore } from '@core/auth/auth.store';
import { OverrideService } from '@core/override/override.service';
import { ConfirmService } from '@shared/ui/confirm.service';
import { loadCountEntries } from '../data/count-entries';
import { StockCount, StockCountLine } from '../data/models';
import { StockCountsApi } from '../data/stock-counts.api';
import { StockCountDetailPage } from './stock-count-detail.page';

const line = (o: Partial<StockCountLine> = {}): StockCountLine => ({
  id: 'l1',
  line_no: 1,
  variant_id: 'v1',
  sku: 'A',
  display_name: 'Item A',
  expected_quantity: null,
  counted_quantity: null,
  counted_at: null,
  counted_by: null,
  difference: null,
  unit_cost_at_post: null,
  movement_id: null,
  ...o,
});

const count = (o: Partial<StockCount> = {}): StockCount => ({
  id: 'k1',
  branch_id: 'b1',
  number: 1,
  code: 'CNT-000001',
  scope: 'FULL',
  status: 'OPEN',
  note: null,
  uncounted_policy: null,
  created_by: null,
  created_at: '2026-12-15T10:00:00Z',
  submitted_by: null,
  submitted_at: null,
  posted_by: null,
  posted_at: null,
  approved_by: null,
  cancelled_at: null,
  lines_total: 1,
  lines_counted: 0,
  lines_with_difference: null,
  version: 2,
  lines: { data: [line()], next_cursor: null },
  ...o,
});

interface View {
  codeText: string;
  quantityText: string;
  record: () => void;
  settled: () => Promise<void>;
  openSubmit: () => Promise<void>;
  submit: () => Promise<void>;
  submitOpen: () => boolean;
  reviewChanged: () => boolean;
  resolveUnknown: () => void;
  entries: () => {
    unresolved: { id: string; label: string }[];
    notSent: { id: string; label: string }[];
  };
  edit: (l: StockCountLine) => void;
  mode: () => string;
  target: () => { variantId: string } | null;
  post: (c: StockCount) => Promise<void>;
  count: () => StockCount | null;
  error: () => string | null;
  entryError: () => string | null;
  blind: () => boolean;
  lines: { items: () => StockCountLine[] };
}

let user: { id: string } | null = { id: 'u1' };
const labels = (w: { label: string }[]) => w.map((x) => x.label);

function setup(api: Partial<Record<keyof StockCountsApi, unknown>>, canApprove = false) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
      MessageService,
      { provide: StockCountsApi, useValue: { get: () => of(count()), ...api } },
      {
        provide: AuthStore,
        useValue: {
          hasPermission: (p: string) => p !== 'inventory.count.approve' || canApprove,
          user: () => user,
        },
      },
      { provide: ConfirmService, useValue: { ask: () => Promise.resolve(true) } },
      { provide: OverrideService, useValue: { run: (fn: () => Observable<unknown>) => fn() } },
    ],
  });
  const fixture = TestBed.createComponent(StockCountDetailPage);
  fixture.componentRef.setInput('id', 'k1');
  fixture.detectChanges();
  return fixture.componentInstance as unknown as View;
}

describe('StockCountDetailPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    user = { id: 'u1' };
  });

  it('recovers the entries a previous page left and holds the review until they are checked', async () => {
    sessionStorage.setItem(
      'openpos.inventory.count.k1',
      JSON.stringify({
        pending: [
          { id: 'a', label: '7701', sent: true },
          { id: 'b', label: '7702', sent: false },
        ],
        unresolved: [],
        notSent: [],
      }),
    );
    const page = setup({});
    expect(page.entries()).toEqual({
      pending: [],
      unresolved: [{ id: 'a', label: '7701' }],
      notSent: [{ id: 'b', label: '7702' }],
    });
    await page.openSubmit();
    expect(page.submitOpen()).toBe(false);
  });

  it('a page left while a record is in flight keeps the entries a newer page saved', async () => {
    let answer!: () => void;
    const record = vi
      .fn()
      .mockReturnValueOnce(
        new Observable((o) => {
          answer = () => {
            o.error(new ApiError({ status: 422, code: 'INVALID_QUANTITY' }));
          };
        }),
      )
      .mockReturnValue(new Observable()); // the new page's entry stays unanswered
    const fixture = TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        MessageService,
        { provide: StockCountsApi, useValue: { get: () => of(count()), record } },
        {
          provide: AuthStore,
          useValue: { hasPermission: () => true, user: () => user },
        },
        { provide: ConfirmService, useValue: { ask: () => Promise.resolve(true) } },
        { provide: OverrideService, useValue: { run: (fn: () => Observable<unknown>) => fn() } },
      ],
    }).createComponent(StockCountDetailPage);
    fixture.componentRef.setInput('id', 'k1');
    fixture.detectChanges();
    const old = fixture.componentInstance as unknown as View;
    old.codeText = '7701';
    old.record();
    await new Promise((r) => setTimeout(r));
    fixture.destroy();
    // The new page of the same count recovers the sent entry and records another one, still unanswered.
    const next = TestBed.createComponent(StockCountDetailPage);
    next.componentRef.setInput('id', 'k1');
    next.detectChanges();
    const page = next.componentInstance as unknown as View;
    expect(labels(page.entries().unresolved)).toEqual(['7701']);
    page.codeText = '7702';
    page.record();
    await new Promise((r) => setTimeout(r));
    answer();
    await new Promise((r) => setTimeout(r));
    const stored = loadCountEntries('k1')!;
    expect(stored.pending.map((p: { label: string }) => p.label)).toEqual(['7702']);
    // Refused after the page was left, but the new page already told the counter to check it: that stays.
    expect(labels(stored.unresolved)).toEqual(['7701']);
    expect(labels(stored.notSent)).toEqual([]);
    // The count does not go to review until the counter checks it.
    await page.openSubmit();
    expect(page.submitOpen()).toBe(false);
    expect(labels(page.entries().unresolved)).toEqual(['7701']);
  });

  it('turns the rescan a newer page assumed into a check once the old page learns it was recorded', async () => {
    let fail = false;
    const realSet = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (fail) throw new Error('quota');
      realSet.call(this, k, v);
    });
    const answer = new Subject<StockCountLine[]>();
    const old = TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTransloco({ config: { availableLangs: ['es'], defaultLang: 'es', prodMode: true } }),
        MessageService,
        { provide: StockCountsApi, useValue: { get: () => of(count()), record: () => answer } },
        { provide: AuthStore, useValue: { hasPermission: () => true, user: () => user } },
        { provide: ConfirmService, useValue: { ask: () => Promise.resolve(true) } },
        { provide: OverrideService, useValue: { run: (fn: () => Observable<unknown>) => fn() } },
      ],
    }).createComponent(StockCountDetailPage);
    old.componentRef.setInput('id', 'k1');
    old.detectChanges();
    const first = old.componentInstance as unknown as View;
    first.codeText = '7701';
    first.record();
    fail = true;
    await new Promise((r) => setTimeout(r)); // sent, but the sent marker is not stored
    fail = false;
    old.destroy();
    const next = TestBed.createComponent(StockCountDetailPage);
    next.componentRef.setInput('id', 'k1');
    next.detectChanges();
    const page = next.componentInstance as unknown as View;
    expect(labels(page.entries().notSent)).toEqual(['7701']); // what storage said
    answer.next([line({ counted_quantity: '1.000' })]);
    answer.complete();
    await new Promise((r) => setTimeout(r));
    expect(loadCountEntries('k1')?.notSent).toEqual([]); // recorded: no rescan asked
    expect(labels(loadCountEntries('k1')!.unresolved)).toEqual(['7701']); // the counter checks the table
    vi.restoreAllMocks();
  });

  it('does not send a queued entry once another user signed in', async () => {
    let release!: () => void;
    const first = new Promise<void>((r) => (release = r));
    const record = vi
      .fn()
      .mockReturnValueOnce(
        new Observable((o) => {
          void first.then(() => {
            o.next([line({ counted_quantity: '1.000' })]);
            o.complete();
          });
        }),
      )
      .mockReturnValue(of([line({ counted_quantity: '2.000' })]));
    const page = setup({ record });
    page.codeText = '7701';
    page.record();
    page.codeText = '7702';
    page.record();
    await new Promise((r) => setTimeout(r)); // the first entry is on its way
    user = { id: 'u2' };
    release();
    await page.settled();
    expect(record).toHaveBeenCalledTimes(1);
    expect(labels(page.entries().notSent)).toEqual(['7702']);
  });

  it('records a scanned code with ADD 1 and shows the counted line', async () => {
    const record = vi.fn().mockReturnValue(of([line({ counted_quantity: '1.000' })]));
    const get = vi.fn().mockReturnValue(of(count({ lines_counted: 1 })));
    const page = setup({ record, get });
    page.codeText = ' 7701 ';
    page.record();
    expect(page.codeText).toBe('');
    await page.settled();
    expect(record).toHaveBeenCalledWith('k1', 'ADD', [{ code: '7701', quantity: '1.000' }], 'u1');
    expect(page.lines.items()[0].counted_quantity).toBe('1.000');
    expect(page.count()?.lines_counted).toBe(1);
  });

  it('does not retry an entry whose outcome is unknown and holds the review until it is checked', async () => {
    const record = vi.fn().mockReturnValue(throwError(() => new ApiError({ status: 0 })));
    const get = vi.fn().mockReturnValue(of(count()));
    const page = setup({ record, get });
    page.codeText = '7701';
    page.record();
    await page.settled();
    expect(page.codeText).toBe('');
    expect(labels(page.entries().unresolved)).toEqual(['7701']);
    expect(get).toHaveBeenCalledTimes(2); // the table is read again
    await page.openSubmit();
    expect(page.submitOpen()).toBe(false);
    page.resolveUnknown();
    await page.openSubmit();
    expect(page.submitOpen()).toBe(true);
  });

  it('puts a refused correction back as it was', async () => {
    const err = new ApiError({ status: 422, code: 'INVALID_QUANTITY' });
    const page = setup({ record: () => throwError(() => err) });
    page.edit(line({ counted_quantity: '4.000' }));
    page.quantityText = '2.5';
    page.record();
    expect(page.mode()).toBe('ADD');
    await page.settled();
    expect(page.mode()).toBe('SET');
    expect(page.quantityText).toBe('2.500');
    expect(page.target()?.variantId).toBe('v1');
  });

  it('keeps a refused entry as not sent when the next one is already being entered', async () => {
    const err = new ApiError({ status: 422, code: 'INVALID_QUANTITY' });
    const page = setup({ record: () => throwError(() => err) });
    page.codeText = '7701';
    page.record();
    page.codeText = '7702'; // the next scan is being typed
    await page.settled();
    expect(page.codeText).toBe('7702');
    expect(labels(page.entries().notSent)).toEqual(['7701']);
    await page.openSubmit();
    expect(page.submitOpen()).toBe(false);
  });

  it('does not submit when a record settled during the wait left an entry to check', async () => {
    const submit = vi.fn().mockReturnValue(of(count({ status: 'SUBMITTED', version: 3 })));
    const record = vi.fn().mockReturnValue(throwError(() => new ApiError({ status: 0 })));
    const page = setup({ submit, record });
    await page.openSubmit();
    page.codeText = '7701';
    page.record();
    await page.submit();
    expect(submit).not.toHaveBeenCalled();
    expect(labels(page.entries().unresolved)).toEqual(['7701']);
    expect(page.submitOpen()).toBe(false);
  });

  it('keeps the sent marker and its removals when a storage write failed', async () => {
    let fail = false;
    const realSet = Storage.prototype.setItem;
    const realRemove = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (fail) throw new Error('quota');
      realSet.call(this, k, v);
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, k) {
      if (fail) throw new Error('quota');
      realRemove.call(this, k);
    });
    const first = new Subject<StockCountLine[]>();
    const record = vi
      .fn()
      .mockReturnValueOnce(first)
      .mockReturnValue(new Subject<StockCountLine[]>());
    const page = setup({ record });
    const tick = () => new Promise((r) => setTimeout(r));
    page.codeText = 'A1';
    page.record();
    fail = true;
    await tick(); // A1 is sent; its sent marker cannot be stored
    fail = false;
    page.codeText = 'B1';
    page.record();
    expect(loadCountEntries('k1')?.pending.map((p) => [p.label, p.sent])).toEqual([
      ['A1', true],
      ['B1', false],
    ]);
    fail = true;
    first.next([line({ counted_quantity: '1.000' })]);
    first.complete();
    await tick(); // A1 settles, but its removal cannot be stored
    fail = false;
    page.codeText = 'C1';
    page.record();
    expect(loadCountEntries('k1')?.pending.map((p) => p.label)).toEqual(['B1', 'C1']);
    vi.restoreAllMocks();
  });

  it('asks again when the count changed after the submit dialog showed it', async () => {
    const submit = vi.fn().mockReturnValue(of(count({ status: 'SUBMITTED', version: 4 })));
    const get = vi
      .fn()
      .mockReturnValueOnce(of(count()))
      .mockReturnValue(of(count({ version: 3, lines_counted: 1 })));
    const record = vi.fn().mockReturnValue(of([line({ counted_quantity: '1.000' })]));
    const page = setup({ submit, get, record });
    await page.openSubmit();
    page.codeText = '7701';
    page.record();
    await page.submit();
    expect(submit).not.toHaveBeenCalled();
    expect(page.reviewChanged()).toBe(true);
    await page.submit();
    expect(submit).toHaveBeenCalledWith('k1', 'IGNORE', 3, 'u1');
  });

  it('rejects a quantity that is not valid without calling the API', () => {
    const record = vi.fn();
    const page = setup({ record });
    page.codeText = '7701';
    page.quantityText = '0';
    page.record();
    expect(record).not.toHaveBeenCalled();
    expect(page.entryError()).toBeTruthy();
  });

  it('hides expected quantities while OPEN unless the user can approve', () => {
    expect(setup({}).blind()).toBe(true);
    TestBed.resetTestingModule();
    expect(setup({}, true).blind()).toBe(false);
  });

  it('posts with the count version and keeps the key while the outcome is unknown', async () => {
    const submitted = count({ status: 'SUBMITTED', version: 4 });
    const post = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new ApiError({ status: 0 })))
      .mockReturnValueOnce(of(count({ status: 'POSTED', version: 5 })));
    const page = setup({ post, get: () => of(submitted) });
    await page.post(submitted);
    await page.post(submitted);
    const [first, second] = post.mock.calls;
    expect(first.slice(0, 2)).toEqual(['k1', 4]);
    expect(second[2]).toBe(first[2]);
  });

  it('explains when the differences need a supervisor', async () => {
    const submitted = count({ status: 'SUBMITTED', version: 4 });
    const err = new ApiError({
      status: 403,
      code: 'COUNT_APPROVAL_REQUIRED',
      value: '900.0000',
      threshold: '500.0000',
    });
    const page = setup({ post: () => throwError(() => err), get: () => of(submitted) });
    await page.post(submitted);
    expect(page.error()).toBe('inventory.counts.approvalRequired');
  });
});
