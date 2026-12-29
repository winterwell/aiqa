/**
 * Review queue: traces with positive or negative feedback which nobody has looked at yet.
 * Reviewed traces have a tag on their root span.
 */
import type { Span } from '../common/types';
import { CircleIcon, ThumbsUpIcon, ThumbsDownIcon } from '@phosphor-icons/react';

export const REVIEWED_TAG = 'reviewed';

/** Uses feedback.value as the server only handles one feedback:positive / feedback:negative per query */
export const TO_REVIEW_QUERY = `(feedback.value:>0 OR feedback.value:<0) AND -tags:${REVIEWED_TAG}`;

/** Icon components, so use as <FEEDBACK_ICONS.positive />, not as text */
export const FEEDBACK_ICONS = {
  positive: ThumbsUpIcon,
  negative: ThumbsDownIcon,
  neutral: CircleIcon,
};

export function isReviewed(rootSpan: Span): boolean {
  return !!rootSpan.tags?.includes(REVIEWED_TAG);
}
