/**
 * Turn story: an agent turn as a readable list of steps.
 * Span types are detected from gen_ai.* attributes, not span names, so it works across agents.
 * See specs/webapp/pages/trace-details/spec.md
 */
import type { Span } from '../common/types';
import { getSpanInput, getSpanOutput } from '../common/span-content';
import { isFeedbackSpan } from '../common/feedback';
import { getDisplayError, SpanTree } from './span-utils';
import {GEN_AI_TOOL_CALL_ID, GEN_AI_TOOL_NAME} from "../common/constants_otel";
import { space } from '../common/utils/miscutils';

export type StepKind = 'thinking' | 'tool' | 'message' | 'other';

export interface TurnStep {
  kind: StepKind;
  /** The span to open for details. For a tool step this is the call. */
  span: Span;
  /** Nesting below the turn, e.g. for sub-agents */
  depth: number;
  start: number;
  end: number;
  /** Tool name, or span name for "other" steps */
  name?: string;
  /** One-line summary: the thought, message, or what the tool was asked to do */
  text: string;
  /** Tool steps: one-line summary of the result */
  result?: string;
  input?: unknown;
  output?: unknown;
  error?: string;
}

export interface TurnStory {
  ask: string;
  /** null if the turn has not given a final answer */
  answer: string | null;
  answerSpan?: Span;
  steps: TurnStep[];
  /** All times in milliseconds */
  totalMs: number;
  thinkingMs: number;
  toolMs: number;
  otherMs: number;
  toolCalls: number;
  errors: number;
}

function parseJson(value: unknown): any {
  if (typeof value !== 'string' || !/^\s*[[{]/.test(value)) return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** Content types with readable text. input_text and output_text are from the OpenAI Responses API. */
const TEXT_TYPES = ['text', 'message', 'input_text', 'output_text'];

/** The readable text in an input or output value: plain text, chat messages, or common LLM response formats. */
export function messageText(value: unknown, role: 'user' | 'assistant' = 'assistant', depth = 0): string {
  const v = parseJson(value);
  if (typeof v === 'string') return v;
  if (!v || typeof v !== 'object' || depth > 4) return '';
  const next = (x: unknown) => messageText(x, role, depth + 1);
  if (Array.isArray(v)) {
    // A list of chat messages: the last one from this role
    if (v.some(item => item?.role)) {
      const texts = v.filter(item => item?.role === role).map(next);
      // Tool results can be sent as user messages, so for the user take the last one with text
      return (role === 'user' ? texts.filter(Boolean).pop() : texts.pop()) ?? '';
    }
    // A list of content parts
    return v.map(next).filter(Boolean).join('\n');
  }
  // Content parts which are not text, e.g. tool use or reasoning
  if (v.type && !TEXT_TYPES.includes(v.type)) return '';
  if (v.choices?.[0]?.message) return next(v.choices[0].message);
  for (const key of ['messages', 'content', 'parts', 'message', 'text', 'response', 'output']) {
    const text = next(v[key]);
    if (text) return text;
  }
  return '';
}

function oneLine(text: string, max = 100): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function toolCallId(span: Span): string | undefined {
  return span.attributes?.[GEN_AI_TOOL_CALL_ID] as string | undefined;
}

export function getStepKind(span: Span): StepKind {
  const attrs: any = span.attributes ?? {};
  if (toolCallId(span) || attrs[GEN_AI_TOOL_NAME]) return 'tool';
  if (attrs['gen_ai.content.type'] === 'thinking') return 'thinking';
  if (messageText(attrs['gen_ai.output.messages'])) return 'message';
  return 'other';
}

/** What a tool was asked to do, from its arguments */
function describeArgs(input: unknown): string {
  const args = parseJson(input);
  if (typeof args === 'string') return oneLine(args);
  if (!args || typeof args !== 'object') return '';
  const path = args.file_path ?? args.path;
  const best = args.description ?? (typeof path === 'string' ? path.split('/').pop() : undefined)
    ?? args.command ?? args.query ?? Object.values(args).find(x => typeof x === 'string');
  return typeof best === 'string' ? oneLine(best) : oneLine(JSON.stringify(args));
}

function describeResult(output: unknown): string {
  if (output === undefined || output === null) return '';
  const text = (typeof output === 'string' ? output : JSON.stringify(output)).trim();
  if (!text) return 'empty';
  const lines = text.split('\n').length;
  return lines > 1 ? `${lines} lines` : oneLine(text, 60);
}

function byStart(a: SpanTree, b: SpanTree) {
  return a.span.start - b.span.start;
}

/** The descendants of a turn as steps in time order, with each tool call and its result merged into one step. */
export function getTurnSteps(turn: SpanTree): TurnStep[] {
  const steps: TurnStep[] = [];
  const toolSteps = new Map<string, TurnStep>();

  const visit = (node: SpanTree, depth: number) => {
    const { span } = node;
    if (isFeedbackSpan(span)) return;
    const attrs: any = span.attributes ?? {};
    const kind = getStepKind(span);
    const id = toolCallId(span);
    const input = attrs.input ?? attrs['gen_ai.tool.call.arguments'];
    const output = kind === 'tool' ? attrs.output ?? attrs['gen_ai.tool.call.result'] : getSpanOutput(attrs);
    const error = getDisplayError(span) ?? (attrs['gen_ai.tool.result.is_error'] ? 'Tool error' : undefined);

    let step = id ? toolSteps.get(id) : undefined;
    if (step) {
      // The other half of a tool call
      step.end = Math.max(step.end, span.end);
      step.error ??= error;
      step.input ??= input;
      step.output ??= output;
      step.name ??= attrs[GEN_AI_TOOL_NAME];
      step.text = describeArgs(step.input);
      step.result = describeResult(step.output);
    } else {
      step = { kind, span, depth, start: span.start, end: span.end, input, output, error, text: '' };
      if (kind === 'tool') {
        step.name = attrs['gen_ai.tool.name'];
        step.text = describeArgs(input);
        step.result = describeResult(output);
        if (id) toolSteps.set(id, step);
      } else {
        step.name = kind === 'other' ? span.name : undefined;
        step.text = oneLine(messageText(output));
      }
      steps.push(step);
    }
    [...node.children].sort(byStart).forEach(child => visit(child, depth + 1));
  };

  [...turn.children].sort(byStart).forEach(child => visit(child, 0));
  return steps.sort((a, b) => a.start - b.start);
}

/** True if the span is an agent turn, i.e. there are thoughts, tool calls or messages below it. */
export function hasTurnStory(node: SpanTree): boolean {
  return node.children.some(child => getStepKind(child.span) !== 'other' || hasTurnStory(child));
}

/** The last message of the turn, unless the agent went on to use more tools */
function findFinalMessage(steps: TurnStep[]): TurnStep | undefined {
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step.depth > 0) continue;
    if (step.kind === 'tool') return undefined;
    if (step.kind === 'message') return step;
  }
  return undefined;
}

/** Time covered by the steps, counting overlaps (parallel calls) once */
function coveredMs(steps: TurnStep[]): number {
  let total = 0;
  let covered = -Infinity;
  for (const { start, end } of [...steps].sort((a, b) => a.start - b.start)) {
    if (end <= covered) continue;
    total += end - Math.max(start, covered);
    covered = end;
  }
  return total;
}

export function getTurnStory(turn: SpanTree): TurnStory {
  const { span } = turn;
  const allSteps = getTurnSteps(turn);
  const finalMessage = findFinalMessage(allSteps);
  const ownAnswer = messageText(getSpanOutput(span.attributes));
  const answer = ownAnswer || (finalMessage ? messageText(finalMessage.output) : null);
  const thinking = allSteps.filter(step => step.kind === 'thinking');
  const tools = allSteps.filter(step => step.kind === 'tool');
  const totalMs = span.end - span.start;
  return {
    ask: messageText(getSpanInput(span.attributes), 'user'),
    answer,
    answerSpan: !ownAnswer ? finalMessage?.span : undefined,
    // Note: The final message is shown as the answer, but that's in the top summary section, so also include it in the steps
    steps: allSteps, 
    totalMs,
    thinkingMs: coveredMs(thinking),
    toolMs: coveredMs(tools),
    otherMs: Math.max(0, totalMs - coveredMs([...thinking, ...tools])),
    toolCalls: tools.length,
    errors: allSteps.filter(step => step.error).length,
  };
}

/** Preview text for a row in the span tree. */
export function getSpanSummary(node: SpanTree): string {
  const attrs: any = node.span.attributes ?? {};
  // output message?
  const own = messageText(getSpanOutput(attrs));
  if (own) return own;
  if (attrs.output) return JSON.stringify(attrs.output);
  if (hasTurnStory(node)) {
    // An agent turn: only its final answer will do. A tool result here would mislead.
    const finalMessage = findFinalMessage(getTurnSteps(node));
    return finalMessage ? messageText(finalMessage.output) : '';
  }
  for (const child of node.children) {
    const summary = getSpanSummary(child);
    if (summary) return summary;
  }
  // What a tool was asked to do
  const args = parseJson(getSpanInput(attrs) ?? attrs['gen_ai.tool.call.arguments']);
  if (args?.description && typeof args.description === 'string') return args.description;
  if (attrs[GEN_AI_TOOL_NAME]) {
    const path = args?.file_path;
    const about = typeof path !== 'string' ? describeArgs(args) : path.length > 30 ? `...${path.slice(-30)}` : path;
    return space(attrs[GEN_AI_TOOL_NAME], about);
  }
  return '';
}
