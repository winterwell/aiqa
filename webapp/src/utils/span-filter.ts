/**
 * Filter and sort for the span tree on the trace details page.
 * See specs/webapp/pages/trace-details/spec.md
 */
import type { Span } from '../common/types';
import { isFeedbackSpan } from '../common/feedback';
import { getDisplayError, getDurationMs, SpanTree } from './span-utils';

export interface SpanFilter {
  text: string;
  /** What to look for the text in: the span name, or any value in the span */
  field: 'name' | 'all';
  errors: boolean;
  feedback: boolean;
  sort: 'order' | 'duration';
}

export const DEFAULT_SPAN_FILTER: SpanFilter = { text: '', field: 'name', errors: false, feedback: false, sort: 'order' };

/** Search values but not keys, stopping at the first match. This avoids building one big string, as spans can be large. */
function hasText(value: unknown, textLower: string): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'object') return Object.values(value).some(v => hasText(v, textLower));
  return String(value).toLowerCase().includes(textLower);
}

/**
 * The tree nodes to show: spans which match, plus their ancestors. Returns null if there is no filter, so everything shows.
 * This gives nodes rather than span IDs, because a virtual root has the same ID as a real span.
 */
export function findVisibleNodes(tree: SpanTree, { text, field, errors, feedback }: Omit<SpanFilter, 'sort'>): Set<SpanTree> | null {
  const textLower = text.trim().toLowerCase();
  if (!textLower && !errors && !feedback) return null;

  const matches = (span: Span) => {
    // With both buttons on, show errors and feedback
    if ((errors || feedback) && !(errors && getDisplayError(span)) && !(feedback && isFeedbackSpan(span))) return false;
    return !textLower || hasText(field === 'all' ? span : span.name, textLower);
  };
  const visible = new Set<SpanTree>();
  const visit = (node: SpanTree): boolean => {
    const childVisible = node.children.map(visit).includes(true);
    const isVisible = childVisible || matches(node.span);
    if (isVisible) visible.add(node);
    return isVisible;
  };
  visit(tree);
  return visible;
}

/** Sorted copy of sibling nodes: by start time, or longest first. */
export function sortNodes(nodes: SpanTree[], sort: SpanFilter['sort']): SpanTree[] {
  return [...nodes].sort((a, b) => sort === 'duration'
    ? (getDurationMs(b.span) ?? 0) - (getDurationMs(a.span) ?? 0)
    : a.span.start - b.span.start);
}
