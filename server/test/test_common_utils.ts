/** Small shared helpers: deep equality, and where to find the input of an example. No database needed. */
import tap from 'tap';
import { isDeepEqual } from '../dist/common/utils/miscutils.js';
import { getExampleInput, getSpanInput } from '../dist/common/span-content.js';

tap.test('isDeepEqual', (t) => {
  t.ok(isDeepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }));
  t.ok(isDeepEqual({ a: 1, b: undefined }, { a: 1 }), 'undefined is the same as no key');
  t.notOk(isDeepEqual({ a: 1 }, { a: 1, b: 2 }), 'extra key in the second');
  t.notOk(isDeepEqual({ a: 1, b: 2 }, { a: 1 }), 'extra key in the first');
  t.notOk(isDeepEqual([], {}));
  t.notOk(isDeepEqual([1], [1, 2]));
  t.notOk(isDeepEqual({}, null));
  t.notOk(isDeepEqual(undefined, { a: 1 }));
  t.ok(isDeepEqual(new Date(5), new Date(5)));
  t.notOk(isDeepEqual(new Date(5), new Date(6)));
  t.end();
});

tap.test('span and example input', (t) => {
  const messages = [{ role: 'user', content: 'hi' }];
  const genai = { 'gen_ai.input.messages': JSON.stringify(messages) };
  t.same(getSpanInput(genai), { messages });
  t.same(getSpanInput({ input: { a: 1 }, ...genai }), { a: 1, messages });
  t.same(getSpanInput({ input: 'text', ...genai }), 'text', 'text is left alone');
  t.equal(getSpanInput(undefined), undefined);
  const spans: any = [{ attributes: genai }, { attributes: { input: 'second' } }];
  t.same(getExampleInput({ spans } as any), { messages }, 'the first span');
  t.equal(getExampleInput({ spans, input: 'own' } as any), 'own');
  t.equal(getExampleInput(null), undefined);
  t.end();
});
