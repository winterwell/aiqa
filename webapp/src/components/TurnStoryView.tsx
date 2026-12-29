import React, { useMemo, useState } from 'react';
import { Input, Label } from 'reactstrap';
import { BrainIcon, WrenchIcon, ChatCircleIcon, CircleIcon, CaretRightIcon, CaretDownIcon } from '@phosphor-icons/react';
import { getSpanId, getTotalTokens } from '../common/types/Span';
import { SpanTree, durationString, formatCost, prettyNumber } from '../utils/span-utils';
import { getTurnStory, TurnStep } from '../utils/turn-story';
import JsonObjectViewer from './generic/JsonObjectViewer';
import TextWithStructureViewer from './generic/TextWithStructureViewer';

/** Show the time between steps if it is at least this long */
const GAP_MS = 2000;
/** Clip answers longer than this */
const LONG_ANSWER = 300;

const icons = { thinking: BrainIcon, tool: WrenchIcon, message: ChatCircleIcon, other: CircleIcon };

interface TurnStoryViewProps {
  turn: SpanTree;
  onSelectSpan: (spanId: string) => void;
}

/** An agent turn as a readable transcript: the ask, the answer, then each step on one line. */
export default function TurnStoryView({ turn, onSelectSpan }: TurnStoryViewProps) {
  const story = useMemo(() => getTurnStory(turn), [turn]);
  const [showThinking, setShowThinking] = useState(true);
  const [showAllAnswer, setShowAllAnswer] = useState(false);
  const [openSteps, setOpenSteps] = useState<Set<string>>(new Set());

  const toggle = (key: string) => setOpenSteps(prev => {
    const next = new Set(prev);
    next.has(key) ? next.delete(key) : next.add(key);
    return next;
  });

  const { ask, answer, answerSpan, steps } = story;
  const isLong = !!answer && answer.length > LONG_ANSWER;
  let previousEnd = turn.span.start;

  return (
    <div className="border rounded bg-white p-3" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
      {ask && <div className="mb-2"><div className="text-muted small">Asked</div><div style={{ whiteSpace: 'pre-wrap' }}>{ask}</div></div>}
      <div className="mb-3">
        <div className="text-muted small">
          Answer
          {answerSpan && <button className="btn btn-link btn-sm p-0 ms-2" onClick={() => onSelectSpan(getSpanId(answerSpan)!)}>span details</button>}
        </div>
        {answer
          ? <div style={{ whiteSpace: 'pre-wrap', maxHeight: isLong && !showAllAnswer ? '7.5em' : undefined, overflow: 'hidden' }}>{answer}</div>
          : <div className="text-muted fst-italic">No final answer</div>}
        {isLong && <button className="btn btn-link btn-sm p-0" onClick={() => setShowAllAnswer(!showAllAnswer)}>{showAllAnswer ? 'Show less' : 'Show all'}</button>}
      </div>

<TurnSummaryBar story={story} stats={turn.span.stats} steps={steps} showThinking={showThinking} setShowThinking={setShowThinking} />

      {steps.map(step => {
        const gap = step.start - previousEnd;
        previousEnd = Math.max(previousEnd, step.end);
        const key = getSpanId(step.span)!;
        return (
          <React.Fragment key={key}>
            {gap >= GAP_MS && <div className="text-muted small ps-4">··· {durationString(gap)}</div>}
            {(showThinking || step.kind !== 'thinking') && (
              <StepRow step={step} isOpen={openSteps.has(key)} onToggle={() => toggle(key)} onSelectSpan={onSelectSpan} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

function TurnSummaryBar({story, stats, steps, showThinking, setShowThinking}) {
  const tokens = getTotalTokens(stats);
  const tokenBreakdown = [['input', stats?.inputTokens], ['output', stats?.outputTokens], ['cached input', stats?.cachedInputTokens]]
    .filter(([, count]) => typeof count === 'number')
    .map(([label, count]) => `${label}: ${prettyNumber(count)}`)
    .join(', ');
  return (
      <div className="d-flex flex-wrap column-gap-3 small border-top border-bottom py-2 mb-2">
        <span>{durationString(story.totalMs)} total</span>
        <span>{story.toolCalls} tool call{story.toolCalls === 1 ? '' : 's'}</span>
        <span className={story.errors ? 'text-danger' : undefined}>{story.errors} error{story.errors === 1 ? '' : 's'}</span>
        <span>thinking {durationString(story.thinkingMs)}</span>
        <span>tools {durationString(story.toolMs)}</span>
        <span title="Time not covered by any thinking or tool span, e.g. waiting for the model">other {durationString(story.otherMs)}</span>
        {typeof tokens === 'number' && <span title={tokenBreakdown}>{prettyNumber(tokens)} tokens</span>}
        {typeof stats?.cost === 'number' && <span>{formatCost(stats.cost)}</span>}
        {steps.some(step => step.kind === 'thinking') && (
          <Label check className="ms-auto mb-0">
            <Input type="checkbox" className="me-1" checked={showThinking} onChange={e => setShowThinking(e.target.checked)} />
            Show thinking
          </Label>
        )}
      </div>);
}

function StepRow({ step, isOpen, onToggle, onSelectSpan }:
  { step: TurnStep; isOpen: boolean; onToggle: () => void; onSelectSpan: (spanId: string) => void }) {
  const Icon = icons[step.kind];
  const Caret = isOpen ? CaretDownIcon : CaretRightIcon;
  const duration = step.end - step.start;
  return (
    <div style={{ marginLeft: `${step.depth * 20}px` }}>
      <button type="button" className="btn btn-light bg-transparent border-0 w-100 text-start d-flex align-items-center gap-2 px-1 py-1"
        aria-expanded={isOpen} onClick={onToggle}>
        <Caret size={12} className="flex-shrink-0 text-muted" />
        <Icon size={16} className={`flex-shrink-0 ${step.error ? 'text-danger' : 'text-secondary'}`} aria-label={step.kind} />
        {step.name && <span className="flex-shrink-0 font-monospace small">{step.name}</span>}
        <span className={`text-truncate flex-grow-1 ${step.kind === 'thinking' ? 'text-muted fst-italic' : ''}`} style={{ minWidth: 0 }}>
          {step.text}
          {step.result && <span className="text-muted"> → {step.result}</span>}
        </span>
        {step.error && <span className="badge text-bg-danger">error</span>}
        {duration >= 100 && <span className="flex-shrink-0 small text-muted">{durationString(duration)}</span>}
      </button>
      {isOpen && (
        <div className="ms-4 mb-2 p-2 border-start" style={{ minWidth: 0, maxHeight: '400px', overflow: 'auto' }}>
          {step.error && <div className="text-danger mb-2">{step.error}</div>}
          {step.kind === 'tool' && <div className="text-muted small">Input</div>}
          {step.kind === 'tool' && <Value value={step.input} />}
          {step.kind === 'tool' && <div className="text-muted small mt-2">Result</div>}
          <Value value={step.output} />
          <button className="btn btn-link btn-sm p-0" onClick={() => onSelectSpan(getSpanId(step.span)!)}>Span details</button>
        </div>
      )}
    </div>
  );
}

/** Show a value as text if it is text or a single chat message, else as a JSON tree */
function Value({ value }: { value: any }) {
  if (value === undefined || value === null || value === '') return <div className="text-muted fst-italic">None</div>;
  const text = typeof value === 'string' ? value : value.messages?.length === 1 ? value.messages[0].content : null;
  return typeof text === 'string'
    ? <div style={{ whiteSpace: 'pre-wrap' }}><TextWithStructureViewer text={text} /></div>
    : <JsonObjectViewer json={value} textComponent={TextWithStructureViewer} />;
}
