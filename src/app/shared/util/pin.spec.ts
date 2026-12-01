// SPDX-License-Identifier: AGPL-3.0-or-later
import { isTrivialPin } from './pin';

describe('isTrivialPin', () => {
  it.each(['0000', '1111', '1234', '4321', '123456', '2580', '9876'])('flags %s', (p) =>
    expect(isTrivialPin(p)).toBe(true),
  );
  it.each(['4827', '135790'.slice(0, 6), '7391'])('accepts %s', (p) =>
    expect(isTrivialPin(p)).toBe(false),
  );
});
