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
import { toNumber } from './server-span-utils.js';

/** A feedback span is any span with gen_ai.evaluation.name */
export function isFeedbackSpan(span: Span): boolean {
  return Boolean(span.attributes?.[GEN_AI_EVALUATION_NAME]);
}

/** Build the root-span summary from a feedback span, or null if not a feedback span. */
export function getFeedbackFromSpan(span: Span): Feedback | null {
  if (!isFeedbackSpan(span)) return null;
  const attrs = span.attributes;
  const str = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : String(v));
  const feedback: Feedback = {
    name: str(attrs[GEN_AI_EVALUATION_NAME]),
    value: toNumber(attrs[GEN_AI_EVALUATION_SCORE_VALUE]),
    label: str(attrs[GEN_AI_EVALUATION_SCORE_LABEL]),
    explanation: str(attrs[GEN_AI_EVALUATION_EXPLANATION]),
    span: getSpanId(span)!,
    time: span.start,
  };
  // A comment without a score is treated as negative (spec rule)
  if (feedback.value === undefined && feedback.explanation) {
    feedback.value = -1;
  }
  // drop undefined so ES partial updates are clean
  Object.keys(feedback).forEach(k => (feedback as any)[k] === undefined && delete (feedback as any)[k]);
  return feedback;
}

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

/** Feedback can arrive before its root span. Find stored feedback spans for the root spans in this batch. */
async function findEarlierFeedbackSpans(batch: Span[], organisation: string): Promise<Span[]> {
  const traceIds = [...new Set(batch.filter(s => !s.parent && !isFeedbackSpan(s)).map(s => s.trace))];
  if (traceIds.length === 0) return [];
  const result = await searchSpans({
    searchQuery: SearchQuery.and(SearchQuery.setPropOr(null, 'trace', traceIds), `attributes.${GEN_AI_EVALUATION_NAME}:set`),
    organisation,
    limit: 1000,
    offset: 0,
    _source_includes: ['id', 'trace', 'start', 'attributes'],
    _source_excludes: ['attributes.input', 'attributes.output'],
  });
  return result.hits;
}

/**
 * For each feedback span in the batch - or stored earlier for a root in the batch - set `feedback` on the
 * root span of its trace (latest wins).
 * Roots in the batch are modified in place (saved by the caller). Other roots are updated in the database.
 */
export async function propagateFeedbackToRootSpan(spans: Span[]): Promise<void> {
  const organisation = spans[0]?.organisation;
  if (!organisation) return;
  let earlierSpans: Span[] = [];
  try {
    earlierSpans = await findEarlierFeedbackSpans(spans, organisation);
  } catch (error) {
    console.error('propagateFeedbackToRootSpan: failed to load earlier feedback:', error);
  }
  // latest feedback per trace
  const latestByTrace = new Map<string, Feedback>();
  for (const span of [...earlierSpans, ...spans]) {
    const feedback = getFeedbackFromSpan(span);
    if (!feedback) continue;
    const prev = latestByTrace.get(span.trace);
    if (!prev || feedback.time >= prev.time) latestByTrace.set(span.trace, feedback);
  }
  for (const [traceId, feedback] of latestByTrace) {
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
