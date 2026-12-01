// SPDX-License-Identifier: AGPL-3.0-or-later
import { defer, firstValueFrom, of } from 'rxjs';
import { delay, finalize, toArray } from 'rxjs/operators';
import { filenameFromContentDisposition } from './download';
import { isTerminalJobStatus, pollJob } from './poll';

describe('pollJob', () => {
  it('emits every state and completes on the terminal one', async () => {
    const states = ['PENDING', 'PROCESSING', 'COMPLETED'];
    let i = 0;
    const out = await firstValueFrom(
      pollJob(() => of({ status: states[i++] }), { intervalMs: 1 }).pipe(toArray()),
    );
    expect(out.map((j) => j.status)).toEqual(states);
  });

  it('never overlaps requests', async () => {
    let inFlight = 0;
    let max = 0;
    let n = 0;
    const fetch = () =>
      defer(() => {
        inFlight++;
        max = Math.max(max, inFlight);
        return of({ status: ++n >= 3 ? 'FAILED' : 'PENDING' }).pipe(
          delay(5),
          finalize(() => inFlight--),
        );
      });
    await firstValueFrom(pollJob(fetch, { intervalMs: 1 }).pipe(toArray()));
    expect(n).toBe(3);
    expect(max).toBe(1);
  });

  it('terminal statuses are case-insensitive', () => {
    expect(isTerminalJobStatus('completed')).toBe(true);
    expect(isTerminalJobStatus('Processing')).toBe(false);
  });
});

describe('download', () => {
  it('reads the filename from Content-Disposition', () => {
    expect(filenameFromContentDisposition('attachment; filename="ventas.csv"')).toBe('ventas.csv');
    expect(filenameFromContentDisposition("attachment; filename*=UTF-8''ventas%20mayo.csv")).toBe(
      'ventas mayo.csv',
    );
    expect(filenameFromContentDisposition(null)).toBeNull();
  });
});
