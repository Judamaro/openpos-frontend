// SPDX-License-Identifier: AGPL-3.0-or-later
import { arrowTarget } from './list-keys';

/** Three columns, two full rows and a last row with one card. */
const grid = [0, 1, 2, 3, 4, 5, 6].map((i) => ({
  offsetTop: Math.floor(i / 3) * 90,
  offsetLeft: (i % 3) * 200,
}));

describe('arrowTarget', () => {
  it('moves along the row and by rows, keeping the column', () => {
    expect(arrowTarget(grid, 1, 'ArrowRight')).toBe(2);
    expect(arrowTarget(grid, 3, 'ArrowLeft')).toBe(2);
    expect(arrowTarget(grid, 1, 'ArrowDown')).toBe(4);
    expect(arrowTarget(grid, 5, 'ArrowUp')).toBe(2);
    expect(arrowTarget(grid, 5, 'ArrowDown')).toBe(6); // the nearest of a shorter row
  });

  it('goes to the ends, leaves up from the first row and stops at the last one', () => {
    expect(arrowTarget(grid, 4, 'Home')).toBe(0);
    expect(arrowTarget(grid, 4, 'End')).toBe(6);
    expect(arrowTarget(grid, 2, 'ArrowUp')).toBe(-1);
    expect(arrowTarget(grid, 6, 'ArrowDown')).toBeNull();
    expect(arrowTarget(grid, 6, 'ArrowRight')).toBeNull();
  });

  it('ignores other keys and an unknown position', () => {
    expect(arrowTarget(grid, 1, 'a')).toBeNull();
    expect(arrowTarget(grid, -1, 'ArrowDown')).toBeNull();
  });
});
