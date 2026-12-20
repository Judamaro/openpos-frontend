// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Where an arrow, Home or End key leads from `current` in a list or grid of controls (rows are told by their position on
 * screen); null when the key moves nowhere, -1 when it goes up from the first row (out of the list).
 */
export function arrowTarget(
  items: readonly { offsetTop: number; offsetLeft: number }[],
  current: number,
  key: string,
): number | null {
  const last = items.length - 1;
  const from = items[current];
  if (!from) return null;
  switch (key) {
    case 'ArrowRight':
      return current < last ? current + 1 : null;
    case 'ArrowLeft':
      return current > 0 ? current - 1 : null;
    case 'Home':
      return 0;
    case 'End':
      return last;
    case 'ArrowDown':
    case 'ArrowUp': {
      const down = key === 'ArrowDown';
      const tops = items
        .map((i) => i.offsetTop)
        .filter((t) => (down ? t > from.offsetTop : t < from.offsetTop));
      if (!tops.length) return down ? null : -1;
      const row = down ? Math.min(...tops) : Math.max(...tops);
      let best = -1;
      items.forEach((it, i) => {
        if (it.offsetTop !== row) return;
        const far = (n: number) => Math.abs(items[n].offsetLeft - from.offsetLeft);
        if (best < 0 || far(i) < far(best)) best = i;
      });
      return best;
    }
    default:
      return null;
  }
}

/** A mouse or trackpad: moving the focus to a text field does not bring up an on-screen keyboard over the till. */
export const hasFinePointer = (): boolean =>
  typeof matchMedia !== 'function' || !matchMedia('(pointer: coarse)').matches;
