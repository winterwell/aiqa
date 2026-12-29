import { expect, it } from 'vitest';
import { DEFAULT_SPAN_FILTER, findVisibleNodes, sortNodes, SpanFilter } from '../../src/utils/span-filter';

const node = (id: string, props: any = {}, children: any[] = []): any =>
  ({ span: { id, name: `name-${id}`, start: 0, end: 1, attributes: {}, ...props }, children });

const tree = node('root', { stats: { errors: 1 } }, [
  node('llm', { attributes: { output: { messages: [{ content: 'Hello World' }] } } }),
  node('tool', {}, [node('failed', { status: { code: 2 } })]),
  node('fb', { attributes: { 'gen_ai.evaluation.name': 'user_feedback' } }),
]);

const visibleIds = (filter: Partial<SpanFilter>) => {
  const visible = findVisibleNodes(tree, { ...DEFAULT_SPAN_FILTER, ...filter });
  return visible && Array.from(visible, n => n.span.id).sort();
};

it('has no filter by default or for blank text', () => {
  expect(visibleIds({})).toBeNull();
  expect(visibleIds({ text: '  ' })).toBeNull();
});

it('filters by span name, or by all values', () => {
  expect(visibleIds({ text: 'NAME-tool' })).toEqual(['root', 'tool']);
  expect(visibleIds({ text: 'hello world' })).toEqual([]);
  expect(visibleIds({ text: 'hello world', field: 'all' })).toEqual(['llm', 'root']);
  expect(visibleIds({ text: 'messages', field: 'all' })).toEqual([]); // a key, not a value
});

it('filters by error and feedback', () => {
  expect(visibleIds({ errors: true })).toEqual(['failed', 'root', 'tool']);
  expect(visibleIds({ feedback: true })).toEqual(['fb', 'root']);
  expect(visibleIds({ errors: true, feedback: true })).toEqual(['failed', 'fb', 'root', 'tool']);
  expect(visibleIds({ errors: true, text: 'llm' })).toEqual([]);
});

it('sorts by start or longest first, without changing the original', () => {
  const nodes = [node('b', { start: 5, end: 6 }), node('a', { start: 1, end: 3 }), node('c', { start: 7, end: 20 })];
  const ids = (sort: SpanFilter['sort']) => sortNodes(nodes, sort).map(n => n.span.id);
  expect(ids('order')).toEqual(['a', 'b', 'c']);
  expect(ids('duration')).toEqual(['c', 'a', 'b']);
  expect(nodes[0].span.id).toBe('b');
});
