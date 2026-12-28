/** Scoring setup for an example: metric merging, contains checks, LLM judge prompt and reply, dataset defaults. No database needed. */
import tap from 'tap';
import { getMetricsForExample, getMetricOverrides } from '../dist/common/example-metrics.js';
import { scoreContains } from '../dist/common/common-scoring.js';
import { getJudgePrompt } from '../dist/common/llmPromptTemplate.js';
import { parseJudgeReply } from '../dist/scoring.js';
import { transformDataset } from '../dist/db/db_sql.js';
import { DEFAULT_DATASET_METRICS, DEFAULT_SYSTEM_METRICS } from '../dist/common/defaultSystemMetrics.js';

const dataset = (metrics: any): any => ({ id: 'd', metrics });
const example = (rest: any = {}): any => ({ id: 'e', ...rest });
const ids = (metrics: any[]) => metrics.map(m => m.id);

tap.test('getMetricsForExample: example values fill in dataset metrics', (t) => {
  const tags = { id: 'bad_tags', name: 'Bad tags', type: 'not_contains', specific: true, field: 'tags' };
  const [merged, ...others] = getMetricsForExample(dataset([tags]), example({ metrics: [{ id: 'bad_tags', value: 'x', field: '' }] }));
  t.same(merged, { ...tags, value: 'x' }, 'type and field come from the dataset, and a blank does not override');
  t.equal(others.length, 0, 'one score per metric id');
  t.same(ids(getMetricsForExample(dataset([]), example({ metrics: [{ id: 'own', type: 'contains', value: 'x' }] }))), ['own'], 'an example can have its own metric');
  t.end();
});

tap.test('getMetricOverrides: only what differs from the dataset', (t) => {
  const judge: any = { id: 'j', type: 'llm', specific: true, parameters: { model: 'm1' } };
  t.same(getMetricOverrides({ ...judge, parameters: { model: 'm1' }, promptCriteria: 'be nice' }, judge), { id: 'j', promptCriteria: 'be nice' });
  t.same(getMetricOverrides({ ...judge, parameters: { model: 'm2' } }, judge), { id: 'j', parameters: { model: 'm2' } });
  t.equal(getMetricOverrides({ ...judge, promptCriteria: '' }, judge), null, 'nothing set');
  t.end();
});

tap.test('getMetricsForExample: skips metrics with nothing to check', (t) => {
  const all = dataset(DEFAULT_DATASET_METRICS);
  t.same(ids(getMetricsForExample(all, example())), []);
  t.same(ids(getMetricsForExample(all, example({ outputs: { good: null, bad: null }, metrics: [{ id: 'must_contain', value: [] }] }))), []);
  t.same(ids(getMetricsForExample(all, example({ outputs: { bad: 'oops' } }))), ['specific'], 'a bad output is enough for the judge');
  t.same(ids(getMetricsForExample(all, example({ metrics: [{ id: 'specific', promptCriteria: 'be nice' }] }))), ['specific'], 'so are criteria set on the example');
  t.same(ids(getMetricsForExample(all, example({ outputs: { good: ' ', bad: '' } }))), [], 'blank targets: no LLM call');
  const judge = { id: 'j', type: 'llm', specific: true, promptCriteria: 'from the dataset' };
  t.same(ids(getMetricsForExample(dataset([judge]), example())), [], 'criteria on the dataset alone do not start an example-specific LLM call');
  t.same(ids(getMetricsForExample(dataset([judge]), example({ outputs: { good: 'x' } }))), ['j']);
  t.same(ids(getMetricsForExample(all, example({ metrics: [{ id: 'must_not_contain', value: 'x' }] }))), ['must_not_contain']);
  t.same(ids(getMetricsForExample(dataset(DEFAULT_SYSTEM_METRICS), example())), [], 'system metrics are tracked from the trace, not scored');
  const general = { id: 'polite', type: 'llm', promptCriteria: 'Is it polite?' };
  t.same(ids(getMetricsForExample(dataset([general]), example())), ['polite'], 'general metrics always run');
  t.end();
});

tap.test('scoreContains', (t) => {
  const score = (type: string, value: any, output: any, field?: string) => scoreContains({ id: 'm', type, value, field } as any, output);
  t.same(score('contains', 'Cat', 'a cat sat'), { score: 1 }, 'text: substring, ignoring case');
  t.same(score('not_contains', 'claim', { tags: ['false-claim'] }, 'tags'), { score: 1 }, 'lists: whole items only');
  t.same(score('not_contains', ['claim', 'false-claim'], { tags: ['false-claim'] }, 'tags'), { score: 0, message: 'Found: false-claim' });
  t.same(score('contains', ['a', 'b'], { x: { tags: ['a'] } }, 'x.tags'), { score: 0, message: 'Missing: b' }, 'every value must be there');
  t.same(score('contains', 'a', { tags: [] }, 'tags').score, 0, 'an empty list is checked');
  t.same(score('contains', 'false-claim', { tags: ['false-claim'] }).score, 1, 'no field: the whole output as JSON');
  t.throws(() => score('not_contains', 'a', {}, 'tags'), /no field "tags"/, 'a missing field is an error, not a pass');
  t.throws(() => score('not_contains', 'a', undefined), /no output/);
  t.end();
});

tap.test('LLM judge prompt', (t) => {
  const prompt = getJudgePrompt({ criteria: 'Not a claim', input: { q: 1 }, output: 'OUT', bad: 'BAD' });
  t.match(prompt, /<criteria>\nNot a claim/);
  t.match(prompt, /<actual_output>\nOUT/);
  t.match(prompt, /should avoid[^]*BAD/);
  t.notMatch(prompt, /good_example/, 'no section for a blank target');
  const custom = getJudgePrompt({ prompt: 'Rate the humour.', output: 'OUT' });
  t.match(custom, /^Rate the humour\.[^]*OUT/, 'a custom prompt still gets the output');
  t.end();
});

tap.test('parseJudgeReply', (t) => {
  t.same(parseJudgeReply('{"score":0.5,"message":"meh"}'), { score: 0.5, message: 'meh' });
  t.same(parseJudgeReply('Sure!\n```json\n{"score": 0, "message": "has {braces}"}\n```'), { score: 0, message: 'has {braces}' });
  t.same(parseJudgeReply('1'), { score: 1 });
  for (const bad of ['85', '{"score": 7}', 'I give it 1 out of 10', '{"message":"x"}', 'null', '']) {
    t.throws(() => parseJudgeReply(bad), /did not return a score/, bad);
  }
  t.end();
});

tap.test('dataset metrics: never set => defaults, empty => none', (t) => {
  t.same(transformDataset({ metrics: null }).metrics, DEFAULT_DATASET_METRICS);
  t.same(transformDataset({ metrics: {} }).metrics, [], 'pg stores [] as {}');
  t.same(ids(transformDataset({ metrics: '[{"id":"x","type":"llm"}]' }).metrics!), ['x']);
  t.end();
});
