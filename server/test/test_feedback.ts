import tap from 'tap';
import { getFeedbackType } from '../dist/common/types/Span.js';
import { getFeedbackFromSpan, isFeedbackSpan } from '../dist/common/feedback.js';
import { propagateFeedbackToRootSpan } from '../dist/routes/server-feedback.js';
import SearchQuery from '../dist/common/SearchQuery.js';
import { searchQueryToEsQuery } from '../dist/db/es_query.js';

function span(id: string, attributes: Record<string, any> = {}, parent?: string, start = 1000): any {
  return { id, trace: 't1', organisation: 'org1', name: id, start, end: start + 10, attributes, ...(parent && { parent }) };
}

const thumbsDown = { 'gen_ai.evaluation.name': 'user_feedback', 'gen_ai.evaluation.score.value': -1, 'gen_ai.evaluation.score.label': 'negative', 'gen_ai.evaluation.explanation': 'Wrong' };

tap.test('getFeedbackFromSpan', (t) => {
  t.equal(getFeedbackFromSpan(span('a', { foo: 1 })), null, 'not a feedback span');
  t.same(getFeedbackFromSpan(span('fb', thumbsDown)), { name: 'user_feedback', value: -1, label: 'negative', explanation: 'Wrong', span: 'fb', time: 1000 });
  const commentOnly = getFeedbackFromSpan(span('fb', { 'gen_ai.evaluation.name': 'user_feedback', 'gen_ai.evaluation.explanation': 'meh' }));
  t.equal(commentOnly?.value, -1, 'comment without value is negative');
  const neutral = getFeedbackFromSpan(span('fb', { 'gen_ai.evaluation.name': 'user_feedback' }));
  t.notOk('value' in neutral!, 'no value, no comment: value unset');
  t.ok(isFeedbackSpan(span('fb', thumbsDown)));
  t.end();
});

tap.test('getFeedbackType', (t) => {
  t.equal(getFeedbackType(undefined), null);
  t.equal(getFeedbackType({ value: 1, span: 'x', time: 0 }), 'positive');
  t.equal(getFeedbackType({ value: 7, span: 'x', time: 0 }), 'positive');
  t.equal(getFeedbackType({ value: -1, span: 'x', time: 0 }), 'negative');
  t.equal(getFeedbackType({ value: 0, span: 'x', time: 0 }), 'neutral');
  t.equal(getFeedbackType({ span: 'x', time: 0 }), 'neutral');
  t.end();
});

tap.test('propagateFeedbackToRootSpan: root in batch, latest wins', async (t) => {
  const root = span('root');
  const child = span('child', {}, 'root');
  const fbOld = span('fb1', { ...thumbsDown }, 'root', 2000);
  const fbNew = span('fb2', { 'gen_ai.evaluation.name': 'user_feedback', 'gen_ai.evaluation.score.value': 1 }, 'root', 3000);
  await propagateFeedbackToRootSpan([root, child, fbNew, fbOld]);
  t.equal(root.feedback?.span, 'fb2', 'latest feedback on root');
  t.equal(root.feedback?.value, 1);
  t.notOk(child.feedback, 'child untouched');
  t.notOk(fbOld.feedback, 'feedback span is not a root');
});

tap.test('feedback filter query → ES range', (t) => {
  const q = SearchQuery.setPropInString('parent:unset', 'feedback.value', '<0');
  t.equal(q, 'parent:unset AND feedback.value:<0');
  const es = JSON.stringify(searchQueryToEsQuery(new SearchQuery(q)));
  t.match(es, /"range":\{"feedback.value":\{"lt":0\}\}/);
  t.end();
});
