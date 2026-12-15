// SPDX-License-Identifier: AGPL-3.0-or-later
import { FormControl } from '@angular/forms';
import { ModifierGroup } from './models';
import {
  consumedQuantity,
  groupShapeProblem,
  nonNegativeMoney,
  toCreateRequest,
  toGroupForm,
  toUpdateRequest,
} from './modifier-group-form';

const group: ModifierGroup = {
  id: 'g1',
  name: 'Adiciones',
  min_select: 0,
  max_select: 2,
  status: 'ACTIVE',
  version: 3,
  options: [
    {
      id: 'o1',
      name: 'Queso',
      price_delta: '2000.0000',
      consumes_variant_id: 'v9',
      consumes_quantity: '0.050',
      sort_order: 1,
      status: 'ACTIVE',
    },
    {
      id: 'o2',
      name: 'Viejo',
      price_delta: '0.0000',
      consumes_variant_id: null,
      consumes_quantity: null,
      sort_order: 2,
      status: 'ARCHIVED',
    },
  ],
};

describe('modifier group form', () => {
  it('edits only the active options', () => {
    expect(toGroupForm(group).options.map((o) => o.id)).toEqual(['o1']);
  });

  it('builds the create body with fixed decimals and positions', () => {
    const body = toCreateRequest('new-id', {
      name: ' Salsas ',
      min_select: 1,
      max_select: 1,
      options: [
        {
          id: null,
          name: 'BBQ',
          price_delta: null,
          consumes_variant_id: null,
          consumes_quantity: '',
        },
        {
          id: null,
          name: 'Ajo',
          price_delta: '500',
          consumes_variant_id: 'v1',
          consumes_quantity: '0,02',
        },
      ],
    });
    expect(body).toEqual({
      id: 'new-id',
      name: 'Salsas',
      min_select: 1,
      max_select: 1,
      options: [
        {
          name: 'BBQ',
          price_delta: '0.0000',
          consumes_variant_id: null,
          consumes_quantity: null,
          sort_order: 1,
        },
        {
          name: 'Ajo',
          price_delta: '500.0000',
          consumes_variant_id: 'v1',
          consumes_quantity: '0.020',
          sort_order: 2,
        },
      ],
    });
  });

  it('sends nothing when nothing changed, and the whole options when one did', () => {
    expect(toUpdateRequest(group, toGroupForm(group))).toBeNull();
    const v = toGroupForm(group);
    v.max_select = 3;
    expect(toUpdateRequest(group, v)).toEqual({ max_select: 3 });
    v.options.push({
      id: null,
      name: 'Tocineta',
      price_delta: '3500',
      consumes_variant_id: null,
      consumes_quantity: '',
    });
    expect(toUpdateRequest(group, v)?.options?.map((o) => o.id ?? o.name)).toEqual([
      'o1',
      'Tocineta',
    ]);
  });

  it('checks the shape of the group', () => {
    const v = toGroupForm(group);
    expect(groupShapeProblem(v)).toBeNull();
    expect(groupShapeProblem({ ...v, min_select: 3 })).toBe('minAboveMax');
    expect(groupShapeProblem({ ...v, min_select: 2, max_select: 2 })).toBe('minAboveOptions');
    expect(groupShapeProblem({ ...v, max_select: 0 })).toBe('maxBelowOne');
    expect(groupShapeProblem({ ...v, options: [] })).toBe('noOptions');
  });

  it('validates the extra price and the consumed quantity', () => {
    expect(nonNegativeMoney(new FormControl('-1.0000'))).toEqual({ nonNegative: true });
    expect(nonNegativeMoney(new FormControl(null))).toBeNull();
    expect(consumedQuantity(new FormControl(''))).toEqual({ required: true });
    expect(consumedQuantity(new FormControl('0'))).toEqual({ positive: true });
    expect(consumedQuantity(new FormControl('0.0005'))).toEqual({ decimals: true });
    expect(consumedQuantity(new FormControl('0,25'))).toBeNull();
  });
});
