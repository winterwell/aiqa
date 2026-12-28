/**
 * Turn a span - and any feedback on it - into a first draft of a dataset example, for the user to edit.
 * A feedback span can say what was wrong: see "correction" in specs/feedback/spec.md.
 */
import type { Span } from '../common/types';
import type Example from '../common/types/Example';
import type Metric from '../common/types/Metric';
import { getSpanId, getParentSpanId, getTraceId } from '../common/types/Span.js';
import {
  AIQA_FEEDBACK_CONTAINS,
  AIQA_FEEDBACK_FIELD,
  AIQA_FEEDBACK_NOT_CONTAINS,
  GEN_AI_EVALUATION_EXPLANATION,
  GEN_AI_EVALUATION_NAME,
  GEN_AI_EVALUATION_SCORE_VALUE,
} from '../common/constants_otel';
import { getField } from '../common/common-scoring';
import { asArray, is } from '../common/utils/miscutils';
import { getDisplayInput, getDisplayOutput } from './span-utils';

/** What the user said about an output */
export interface FeedbackCorrection {
  explanation?: string;
  /** dot-path of the output field which contains / notContains are about. Blank = the whole output */
  field?: string;
  contains: string[];
  notContains: string[];
}

export type ExampleDraft = Pick<Example, 'trace' | 'span' | 'input' | 'outputs'> & { correction?: FeedbackCorrection };

export function isFeedbackSpan(span: Span): boolean {
  return !!span.attributes?.[GEN_AI_EVALUATION_NAME];
}

function getCorrection(feedbackSpan: Span): FeedbackCorrection {
  const attributes = feedbackSpan.attributes!;
  return {
    explanation: attributes[GEN_AI_EVALUATION_EXPLANATION] as string | undefined,
    field: attributes[AIQA_FEEDBACK_FIELD] as string | undefined,
    contains: asArray(attributes[AIQA_FEEDBACK_CONTAINS]),
    notContains: asArray(attributes[AIQA_FEEDBACK_NOT_CONTAINS]),
  };
}

/** Suggest a good output: just the corrected field. Only possible when the correction is to a list. */
function getCorrectedOutput(output: any, { field, contains, notContains }: FeedbackCorrection): any {
  const list = getField(output, field);
  if (!Array.isArray(list) || contains.length + notContains.length === 0) return undefined;
  const kept = list.filter(item => !notContains.includes(item));
  const corrected = [...kept, ...contains.filter(item => !kept.includes(item))];
  // wrap in the field's path, e.g. "a.b" => {a: {b: corrected}}
  return field ? field.split('.').reduceRight((value: any, key) => ({ [key]: value }), corrected) : corrected;
}

/** Newest feedback given directly on this span */
function findFeedbackOn(span: Span, traceSpans: Span[]): Span | undefined {
  const id = getSpanId(span);
  return traceSpans
    .filter(s => isFeedbackSpan(s) && getParentSpanId(s) === id)
    .sort((a, b) => b.start - a.start)[0];
}

/**
 * @param span The span the user picked: either the feedback, or the span which the feedback is about
 * @param traceSpans All spans in the trace
 */
export function getExampleDraft(span: Span, traceSpans: Span[]): ExampleDraft {
  const feedback = isFeedbackSpan(span) ? span : findFeedbackOn(span, traceSpans);
  const related = isFeedbackSpan(span)
    ? traceSpans.find(s => getSpanId(s) === getParentSpanId(span))
    : feedback;
  // Feedback can carry the input itself, or leave it to its parent
  const source = [span, related].find(s => s && is(getDisplayInput(s.attributes))) || span;
  const draft: ExampleDraft = {
    trace: getTraceId(span),
    span: getSpanId(source),
    input: getDisplayInput(source.attributes),
  };
  if (!feedback) return draft;

  const output = getDisplayOutput(source.attributes);
  const correction = getCorrection(feedback);
  const score = feedback.attributes![GEN_AI_EVALUATION_SCORE_VALUE];
  // As on the server, a comment without a score is negative
  const value = is(score) ? Number(score) : correction.explanation ? -1 : 0;
  if (value > 0) draft.outputs = { good: output };
  if (value < 0) draft.outputs = { good: getCorrectedOutput(output, correction), bad: output };
  return { ...draft, correction };
}

/** Fill in the dataset's example-specific metrics from the feedback. */
export function fillMetricsFromCorrection(metrics: Metric[], correction?: FeedbackCorrection): Metric[] {
  if (!correction) return metrics;
  return metrics.map(metric => {
    if (metric.type === 'llm') {
      return { ...metric, promptCriteria: metric.promptCriteria || correction.explanation };
    }
    const value = metric.type === 'contains' ? correction.contains : metric.type === 'not_contains' ? correction.notContains : [];
    // A metric for another field is not what the feedback is about
    const isSameField = !metric.field || metric.field === correction.field;
    if (value.length === 0 || !isSameField) return metric;
    return { ...metric, value, field: correction.field };
  });
}
