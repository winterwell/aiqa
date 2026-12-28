/**
 * Feedback: copy a summary of feedback spans onto the root span of their trace.
 * See specs/feedback/spec.md
 */
import Span, { Feedback, getSpanId } from '../common/types/Span.js';
import SearchQuery from '../common/SearchQuery.js';
import { searchSpans, updateSpan } from '../db/db_es.js';
import {
  GEN_AI_EVALUATION_NAME,
  GEN_AI_EVALUATION_SCORE_VALUE,
  GEN_AI_EVALUATION_SCORE_LABEL,
  GEN_AI_EVALUATION_EXPLANATION,
} from '../common/constants_otel.js';
import { getFeedbackFromSpan, isFeedbackSpan } from '../common/feedback.js';

/** The attributes which getFeedbackFromSpan reads */
const FEEDBACK_ATTRIBUTES = [
  GEN_AI_EVALUATION_NAME,
  GEN_AI_EVALUATION_SCORE_VALUE,
  GEN_AI_EVALUATION_SCORE_LABEL,
  GEN_AI_EVALUATION_EXPLANATION,
];

/** Find the root span of a trace: in the batch first, else in the database. Feedback spans are never the root. */
async function findRootSpan(traceId: string, batch: Span[], organisation: string): Promise<Span | null> {
  const inBatch = batch.find(s => s.trace === traceId && !s.parent && !isFeedbackSpan(s));
  if (inBatch) return inBatch;
  const result = await searchSpans({
    searchQuery: SearchQuery.setProp(SearchQuery.setProp(null, 'trace', traceId), 'parent', 'unset'),
    organisation,
    limit: 10,
    offset: 0,
    _source_includes: ['id', 'trace', 'start', 'feedback', `attributes.${GEN_AI_EVALUATION_NAME}`],
    _source_excludes: undefined,
  });
  return result.hits.find(s => !isFeedbackSpan(s)) || null;
}

/** The latest feedback for each trace, from any feedback spans in the list */
function getLatestFeedbackByTrace(spans: Span[]): Map<string, Feedback> {
  const latestByTrace = new Map<string, Feedback>();
  for (const span of spans) {
    const feedback = getFeedbackFromSpan(span);
    if (!feedback) continue;
    const prev = latestByTrace.get(span.trace);
    if (!prev || feedback.time >= prev.time) latestByTrace.set(span.trace, feedback);
  }
  return latestByTrace;
}

/**
 * For each feedback span in the batch, set `feedback` on the root span of its trace (latest wins).
 * Call this before saving the batch: roots in the batch are modified in place (saved by the caller).
 * Other roots are updated in the database.
 */
export async function propagateFeedbackToRootSpan(spans: Span[]): Promise<void> {
  const organisation = spans[0]?.organisation;
  if (!organisation) return;
  for (const [traceId, feedback] of getLatestFeedbackByTrace(spans)) {
    try {
      const root = await findRootSpan(traceId, spans, organisation);
      if (!root) {
        console.warn(`propagateFeedbackToRootSpan: no root span found for trace ${traceId}`);
        continue;
      }
      if (root.feedback && root.feedback.time > feedback.time) continue; // already has newer feedback
      root.feedback = feedback;
      if (!spans.includes(root)) {
        await updateSpan(getSpanId(root)!, { feedback }, organisation);
      }
    } catch (error) {
      console.error(`propagateFeedbackToRootSpan: failed for trace ${traceId}:`, error);
    }
  }
}

/**
 * Feedback can arrive before its root span. For each root span in the batch, look for feedback which is already stored.
 * Call this after saving the batch, and do not make the client wait for it: most traces have no feedback.
 */
export async function applyEarlierFeedback(spans: Span[]): Promise<void> {
  const organisation = spans[0]?.organisation;
  const rootByTrace = new Map(spans.filter(s => !s.parent && !isFeedbackSpan(s)).map(s => [s.trace, s]));
  if (!organisation || rootByTrace.size === 0) return;
  const result = await searchSpans({
    searchQuery: SearchQuery.and(SearchQuery.setPropOr(null, 'trace', [...rootByTrace.keys()]), `attributes.${GEN_AI_EVALUATION_NAME}:set`),
    organisation,
    limit: 1000,
    offset: 0,
    // Not all of `attributes`, as that also loads oversized values
    _source_includes: ['id', 'trace', 'start', ...FEEDBACK_ATTRIBUTES.map(name => `attributes.${name}`)],
  });
  for (const [traceId, feedback] of getLatestFeedbackByTrace(result.hits)) {
    const root = rootByTrace.get(traceId);
    if (!root || (root.feedback && root.feedback.time >= feedback.time)) continue;
    await updateSpan(getSpanId(root)!, { feedback }, organisation);
  }
}
