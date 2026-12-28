/**
 * Integration test: feedback on a trace → example → scored experiment result.
 * Needs Postgres and Elasticsearch (skipped if they are not available).
 */
import dotenv from 'dotenv';
import tap from 'tap';
import Fastify from 'fastify';
import * as crypto from 'crypto';
import { initPool, createTables, closePool, createOrganisation, createApiKey } from '../dist/db/db_sql.js';
import { initClient, createIndices, closeClient, checkElasticsearchAvailable, getSpan } from '../dist/db/db_es.js';
import { registerSpanRoutes } from '../dist/routes/spans.js';
import { registerDatasetRoutes } from '../dist/routes/datasets.js';
import { registerExampleRoutes } from '../dist/routes/examples.js';
import { registerExperimentRoutes } from '../dist/routes/experiments.js';

dotenv.config();
tap.setTimeout(60000);

const fastify = Fastify({ logger: false });
const apiKey = 'test-feedback-key-' + crypto.randomUUID();
let organisation: string;
let available = false;

/** Call the API. Returns the status and parsed body. */
async function call(method: 'GET' | 'POST' | 'PUT', path: string, body?: any): Promise<{ status: number; json: any }> {
  const url = `${path}${path.includes('?') ? '&' : '?'}organisation=${organisation}`;
  const response = await fastify.inject({ method, url, payload: body, headers: { authorization: `ApiKey ${apiKey}` } });
  return { status: response.statusCode, json: response.json() };
}

function sendSpan(traceId: string, spanId: string, attributes: Record<string, any>, parentSpanId?: string) {
  const now = Date.now() * 1_000_000;
  const toOtlp = (v: any): any => Array.isArray(v) ? { arrayValue: { values: v.map(toOtlp) } }
    : typeof v === 'number' ? { doubleValue: v } : { stringValue: v };
  return call('POST', '/v1/traces', {
    resourceSpans: [{ resource: { attributes: [] }, scopeSpans: [{ scope: { name: 'test' }, spans: [{
      traceId, spanId, parentSpanId, name: spanId, kind: 1, startTimeUnixNano: String(now), endTimeUnixNano: String(now + 1e6),
      attributes: Object.entries(attributes).map(([key, value]) => ({ key, value: toOtlp(value) })),
    }] }] }],
  });
}

tap.before(async () => {
  try {
    initPool(process.env.DATABASE_URL || `postgresql://${process.env.PGUSER}:${process.env.PGPASSWORD}@${process.env.PGHOST}/${process.env.PGDATABASE}?sslmode=${process.env.PGSSLMODE || 'require'}`);
    initClient(process.env.ELASTICSEARCH_URL || 'http://localhost:9200');
    if (!(await checkElasticsearchAvailable())) return;
    await createTables();
    await createIndices();
    organisation = (await createOrganisation({ name: 'Test feedback' } as any)).id;
    await createApiKey({ organisation, name: 'k', hash: crypto.createHash('sha256').update(apiKey).digest('hex'), key_end: 'xxxx', role: 'developer' } as any);
    for (const register of [registerSpanRoutes, registerDatasetRoutes, registerExampleRoutes, registerExperimentRoutes]) {
      await register(fastify as any);
    }
    available = true;
  } catch (e) {
    console.warn('Setup failed - skipping:', e);
  }
});

tap.after(async () => {
  await fastify.close();
  await closePool();
  await closeClient();
});

const hex = (chars: number) => crypto.randomBytes(chars / 2).toString('hex');

tap.test('feedback which arrives before its root span still reaches the root', async (t) => {
  if (!available) return t.skip('Databases not available');
  const trace = hex(32), root = hex(16), feedback = hex(16);
  await sendSpan(trace, feedback, {
    'gen_ai.evaluation.name': 'user_feedback', 'gen_ai.evaluation.score.value': -1, 'gen_ai.evaluation.explanation': 'Not a claim',
    'aiqa.feedback.not_contains': ['false-claim'],
  }, 'ffffffffffffffff');
  t.equal((await sendSpan(trace, root, { input: 'hi' })).status, 200);
  // Applied in the background, after the spans are saved
  let stored = await getSpan(root, organisation);
  for (let i = 0; i < 50 && !stored?.feedback; i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    stored = await getSpan(root, organisation);
  }
  await new Promise(resolve => setTimeout(resolve, 1100)); // the update is searchable within ~1s
  t.match(stored?.feedback, { value: -1, explanation: 'Not a claim', span: feedback });
  // As TO_REVIEW_QUERY in the webapp
  const toReview = `/span?q=${encodeURIComponent('((feedback.value:>0 OR feedback.value:<0) AND -tags:reviewed) AND parent:unset')}`;
  const queue = await call('GET', toReview);
  t.same(queue.json.hits.map((s: any) => s.id), [root], 'in the review queue');
  const goodTrace = hex(32), goodRoot = hex(16);
  await sendSpan(goodTrace, goodRoot, { input: 'hi' });
  await sendSpan(goodTrace, hex(16), { 'gen_ai.evaluation.name': 'user_feedback', 'gen_ai.evaluation.score.value': 1 }, goodRoot);
  await sendSpan(hex(32), hex(16), { input: 'no feedback' });
  const both = await call('GET', toReview);
  t.same(both.json.hits.map((s: any) => s.id).sort(), [root, goodRoot].sort(), 'positive and negative feedback are in the queue');
  await call('PUT', `/span/${root}`, { tags: ['reviewed'] });
  const after = await call('GET', toReview);
  t.same(after.json.hits.map((s: any) => s.id), [goodRoot], 'reviewed: out of the queue');
});

tap.test('example with dataset metrics → scores', async (t) => {
  if (!available) return t.skip('Databases not available');
  const trace = hex(32), root = hex(16), child = hex(16);
  await sendSpan(trace, root, { input: 'hi', output: 'hello' });
  await sendSpan(trace, child, { input: 'hi', output: 'false claim' }, root);

  const { json: dataset } = await call('POST', '/dataset', { name: 'D' });
  t.same(dataset.metrics.map((m: any) => m.id), ['must_contain', 'must_not_contain', 'specific'], 'a new dataset has the default metrics');

  const fromChild = { dataset: dataset.id, trace, span: child, input: { text: 'hi' }, metrics: [{ id: 'must_not_contain', value: ['false-claim'], field: 'tags' }] };
  const { status, json: example } = await call('POST', '/example', fromChild);
  t.equal(status, 200);
  t.equal((await call('POST', '/example', fromChild)).status, 409, 'same span: duplicate');
  t.equal((await call('POST', '/example', { ...fromChild, span: root })).status, 200, 'another span of the same trace is fine');
  const childSpan = await getSpan(child, organisation);
  t.match(childSpan?.attributes, { 'aiqa.example': example.id, output: 'false claim' }, 'span is marked, and keeps its attributes');

  await call('PUT', `/example/${example.id}`, { outputs: { good: { tags: ['a'], text: 'x' }, bad: 'y' } });
  await call('PUT', `/example/${example.id}`, { outputs: { good: { tags: [] } }, input: 'plain' });
  const { json: edited } = await call('GET', `/example/${example.id}`);
  t.same([edited.input, edited.outputs], ['plain', { good: { tags: [] } }], 'an edit replaces the old value, not merges with it');
  await call('PUT', `/example/${example.id}`, { outputs: { good: null, bad: null } });

  const { json: experiment } = await call('POST', '/experiment', { organisation, dataset: dataset.id, name: 'E' });
  const score = async (output: any) => (await call('POST', `/experiment/${experiment.id}/example/${example.id}/scoreAndStore`, { output, scores: { duration: 5 } })).json;
  const bad = await score({ tags: ['false-claim'] });
  t.same(bad.scores, { duration: 5, must_not_contain: 0 }, 'blank metrics are skipped');
  t.same(bad.messages, { must_not_contain: 'Found: false-claim' });
  t.notOk(bad.errors);
  const good = await score({ tags: ['no-claims'] });
  t.equal(good.scores.must_not_contain, 1);
  t.same(good.messages, {}, 'the old message has gone');
  const broken = await score({ error: 'x' });
  t.same(broken.scores, { duration: 5 }, 'the old score has gone, as the new output could not be scored');
  t.match(broken.errors, { must_not_contain: /no field "tags"/ });

  await call('PUT', `/dataset/${dataset.id}`, { metrics: [] });
  t.same((await call('GET', `/dataset/${dataset.id}`)).json.metrics, [], 'all metrics removed: stays empty');
});
