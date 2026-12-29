/**
 * For a trace with user feedback: what was said, a jump to the feedback, and "mark reviewed" to take it out of the review queue.
 */
import React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Button } from 'reactstrap';
import { updateSpan } from '../api';
import { Span } from '../common/types';
import { getFeedbackType, getSpanId } from '../common/types/Span.js';
import { FEEDBACK_ICONS, isReviewed, REVIEWED_TAG } from '../utils/feedback-review';
import { useToast } from '../utils/toast';

const ALERT_COLORS = { positive: 'success', negative: 'danger', neutral: 'info' } as const;

interface FeedbackBannerProps {
  /** The root span, which has the feedback summary */
  rootSpan: Span;
  onSelectSpan: (spanId: string) => void;
}

export default function FeedbackBanner({ rootSpan, onSelectSpan }: FeedbackBannerProps) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const feedback = rootSpan.feedback!;
  const type = getFeedbackType(feedback)!;
  const FeedbackIcon = FEEDBACK_ICONS[type];
  const reviewed = isReviewed(rootSpan);

  const reviewMutation = useMutation({
    mutationFn: () => {
      const otherTags = (rootSpan.tags || []).filter(tag => tag !== REVIEWED_TAG);
      return updateSpan(getSpanId(rootSpan), { tags: reviewed ? otherTags : [...otherTags, REVIEWED_TAG] });
    },
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: ['table-data'] });
      // the batch cache feeds the all-spans query, so clear it first
      await queryClient.invalidateQueries({ queryKey: ['all-spans-batch'] });
      await queryClient.invalidateQueries({ queryKey: ['all-spans'] });
    },
    onError: (error: Error) => showToast(`Failed to update: ${error.message}`, 'error'),
  });

  return (
    <Alert color={ALERT_COLORS[type]} className="d-flex align-items-center gap-3 py-2">
      <span className="flex-grow-1"><FeedbackIcon alt={type} /> {feedback.explanation || `Feedback: ${type}`}</span>
      {feedback.span && <Button size="sm" outline onClick={() => onSelectSpan(feedback.span)}>Show feedback</Button>}
      <Button size="sm" outline={!reviewed} onClick={() => reviewMutation.mutate()} disabled={reviewMutation.isPending}>
        {reviewed ? '✓ Reviewed' : 'Mark reviewed'}
      </Button>
    </Alert>
  );
}
