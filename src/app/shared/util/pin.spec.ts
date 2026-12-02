// SPDX-License-Identifier: AGPL-3.0-or-later
import { isTrivialPin } from './pin';

describe('isTrivialPin', () => {
  it.each([
    '0000',
    '1111',
    '1234',
    '4321',
    '123456',
    '2580',
    '9876',
    '7890',
    '0987',
    '4545',
    '135790',
    '123123',
  ])('flags %s', (p) => expect(isTrivialPin(p)).toBe(true));
  it.each(['4827', '7391', '590214'])('accepts %s', (p) => expect(isTrivialPin(p)).toBe(false));
});
