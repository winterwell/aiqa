/** Editing any value as text */
import { describe, expect, it } from 'vitest';
import { fromEditText, toEditText, toLines } from '../../src/utils/edit-text';

describe('fromEditText', () => {
  it.each([
    ['unchanged text', '42', '42', '42'],
    ['text stays text', '{"a":1}', 'hi', '{"a":1}'],
    ['object', '{"a":2}', { a: 1 }, { a: 2 }],
    ['number', '5', 4, 5],
    ['broken JSON', '{"a":', { a: 1 }, '{"a":'],
    ['new object', '{"a":2}', undefined, { a: 2 }],
    ['new text', '42', undefined, '42'],
    ['cleared', ' ', { a: 1 }, undefined],
  ])('%s', (_label, text, original, expected) => {
    expect(fromEditText(text, original)).toEqual(expected);
  });

  it('round trips', () => {
    const value = { tags: ['a'] };
    expect(fromEditText(toEditText(value), value)).toBe(value);
  });
});

it('toLines', () => {
  expect(toLines(' a \n\nb, c\n')).toEqual(['a', 'b, c']);
});
