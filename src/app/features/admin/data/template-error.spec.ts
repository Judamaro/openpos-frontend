// SPDX-License-Identifier: AGPL-3.0-or-later
import { ApiError } from '@core/api/problem';
import { offsetOf, templateErrorPosition } from './template-error';

describe('TEMPLATE_INVALID position', () => {
  it('reads the line and column extension members', () => {
    const e = new ApiError({ status: 422, code: 'TEMPLATE_INVALID', line: 3, column: 7 });
    expect(templateErrorPosition(e)).toEqual({ line: 3, column: 7 });
  });

  it('is null without a position', () => {
    expect(
      templateErrorPosition(new ApiError({ status: 422, code: 'TEMPLATE_INVALID' })),
    ).toBeNull();
  });

  it('maps a 1-based line/column to a text offset', () => {
    const text = 'ab\ncde\nf';
    expect(offsetOf(text, 1, 1)).toBe(0);
    expect(offsetOf(text, 2, 2)).toBe(4);
    expect(offsetOf(text, 99, 99)).toBe(text.length);
  });
});
