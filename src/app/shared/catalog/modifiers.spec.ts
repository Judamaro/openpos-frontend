// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ModifierGroup,
  ModifierOption,
  groupProblem,
  hasModifiers,
  ruleKey,
  selectedIds,
  selectionDelta,
  toggleOption,
} from './modifiers';

const opt = (
  id: string,
  price = '0.0000',
  status: 'ACTIVE' | 'ARCHIVED' = 'ACTIVE',
): ModifierOption => ({
  id,
  name: id,
  price_delta: price,
  consumes_variant_id: null,
  consumes_quantity: null,
  sort_order: 0,
  status,
});

const group = (id: string, min: number, max: number, options: ModifierOption[]): ModifierGroup => ({
  id,
  name: id,
  min_select: min,
  max_select: max,
  status: 'ACTIVE',
  options,
  version: 1,
});

describe('modifier selection', () => {
  const doneness = group('term', 1, 1, [opt('rare'), opt('well')]);
  const extras = group('extras', 0, 2, [
    opt('cheese', '2000.0000'),
    opt('bacon', '3500.0000'),
    opt('egg', '1500.0000'),
  ]);

  it('replaces the choice in a single-choice group', () => {
    let picked = toggleOption(doneness, new Set(), 'rare');
    picked = toggleOption(doneness, picked, 'well');
    expect([...picked]).toEqual(['well']);
  });

  it('ignores a pick beyond the maximum and unpicks on a second tap', () => {
    let picked = toggleOption(extras, new Set(), 'cheese');
    picked = toggleOption(extras, picked, 'bacon');
    picked = toggleOption(extras, picked, 'egg');
    expect([...picked]).toEqual(['cheese', 'bacon']);
    expect([...toggleOption(extras, picked, 'cheese')]).toEqual(['bacon']);
  });

  it('reports the minimum and the maximum of a group', () => {
    expect(groupProblem(doneness, new Set())).toEqual({ kind: 'min', n: 1 });
    expect(groupProblem(doneness, new Set(['rare']))).toBeNull();
    expect(groupProblem(doneness, new Set(['rare', 'well']))).toEqual({ kind: 'max', n: 1 });
  });

  it('sends the ids in presentation order and adds up the price', () => {
    const picked = new Set(['bacon', 'well', 'cheese']);
    expect(selectedIds([doneness, extras], picked)).toEqual(['well', 'cheese', 'bacon']);
    expect(selectionDelta([doneness, extras], picked)).toBe('5500.0000');
  });

  it('leaves archived options and groups without active options out', () => {
    const old = group('old', 0, 1, [opt('gone', '100.0000', 'ARCHIVED')]);
    expect(hasModifiers([old])).toBe(false);
    expect(hasModifiers([old, extras])).toBe(true);
    expect(hasModifiers(undefined)).toBe(false);
    expect(selectedIds([old], new Set(['gone']))).toEqual([]);
  });

  it('describes the rule of a group', () => {
    expect(ruleKey({ min_select: 1, max_select: 1 })).toBe('exactly');
    expect(ruleKey({ min_select: 0, max_select: 1 })).toBe('optionalOne');
    expect(ruleKey({ min_select: 0, max_select: 3 })).toBe('upTo');
    expect(ruleKey({ min_select: 1, max_select: 3 })).toBe('between');
  });
});
