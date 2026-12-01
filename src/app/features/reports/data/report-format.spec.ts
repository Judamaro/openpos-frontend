// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { dimensionLabel } from './report-format';
import { metricKind } from './report-models';

describe('report format', () => {
  it('formats business days without shifting them by the browser timezone', () => {
    const label = dimensionLabel('day', { day: '2026-12-01' }, 'en-US');
    expect(label).toContain('Dec 1, 2026');
    expect(dimensionLabel('month', { month: '2026-12-01' }, 'en-US')).toBe('December 2026');
  });

  it('uses the entity name when present, else the id', () => {
    expect(dimensionLabel('branch', { branch: 'b1', branch_name: 'Centro' }, 'es-CO')).toBe(
      'Centro',
    );
    expect(dimensionLabel('branch', { branch: 'b1', branch_name: null }, 'es-CO')).toBe('b1');
  });

  it('classifies metrics for rendering (counts as integers, units as quantities, the rest money)', () => {
    expect(metricKind('sales_count')).toBe('count');
    expect(metricKind('count')).toBe('count');
    expect(metricKind('units')).toBe('quantity');
    expect(metricKind('net')).toBe('money');
    expect(metricKind('refunded_amount')).toBe('money');
  });
});
