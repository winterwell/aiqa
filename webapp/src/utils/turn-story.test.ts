import { describe, it, expect } from 'vitest';
import { getTurnStory, getSpanSummary, hasTurnStory, messageText } from './turn-story';
import type { SpanTree } from './span-utils';

let n = 0;
const node = (start: number, end: number, attributes: Record<string, any>, ...children: SpanTree[]) =>
	({ span: { id: `s${n++}`, start, end, attributes }, children }) as unknown as SpanTree;

const says = (content: string) => ({ 'gen_ai.output.messages': JSON.stringify([{ role: 'assistant', content }]) });
const thought = (start: number, end: number, content: string) => node(start, end, { ...says(content), 'gen_ai.content.type': 'thinking' });
const call = (start: number, id: string) => node(start, start, { 'gen_ai.tool.name': 'Read', 'gen_ai.tool.call.id': id, input: { file_path: '/a/b/STATE.md' } });
const result = (start: number, id: string, output: string) => node(start, start, { 'gen_ai.tool.call.id': id, output });

const makeTurn = (...extra: SpanTree[]) => node(0, 10000,
	{ 'gen_ai.input.messages': JSON.stringify([{ role: 'user', content: 'Summarise the status' }]) },
	// out of order, as spans can arrive from the server
	node(9000, 9000, says('All good')),
	result(4000, 'c1', 'line 1\nline 2'),
	thought(1000, 2000, 'I should read the file'),
	call(3000, 'c1'),
	node(5000, 5000, says('Checking further')),
	...extra);

describe('getTurnStory', () => {
	const story = getTurnStory(makeTurn());

	it('gives the ask and the final answer', () => {
		expect(story.ask).toBe('Summarise the status');
		expect(story.answer).toBe('All good');
	});

	it('lists steps in time order, merging a tool call with its result', () => {
		expect(story.steps.map(s => s.kind)).toEqual(['thinking', 'tool', 'message', 'message']);
		expect(story.steps[1]).toMatchObject({ name: 'Read', text: 'STATE.md', result: '2 lines' });
	});

	it('splits the time', () => {
		expect(story).toMatchObject({ totalMs: 10000, thinkingMs: 1000, toolMs: 1000, otherMs: 8000, toolCalls: 1, errors: 0 });
	});

	it('has no final answer if tools ran after the last message', () => {
		expect(getTurnStory(makeTurn(call(9500, 'c2'))).answer).toBeNull();
	});

	it('counts a failed tool call', () => {
		const failed = node(9600, 9600, { 'gen_ai.tool.call.id': 'c1', 'gen_ai.tool.result.is_error': true });
		expect(getTurnStory(makeTurn(failed)).errors).toBe(1);
	});
});

describe('getSpanSummary', () => {
	it('previews a turn with its final answer, not a tool result', () => {
		expect(getSpanSummary(makeTurn())).toBe('All good');
		expect(getSpanSummary(makeTurn(call(9500, 'c2')))).toBe('');
	});

	it('previews what a tool was asked to do', () => {
		const tool = (attributes: Record<string, any>) => getSpanSummary(node(0, 1, { 'gen_ai.tool.name': 'Bash', ...attributes }));
		expect(tool({ input: { command: 'ls' } })).toBe('Bash ls');
		expect(tool({ 'gen_ai.tool.call.arguments': '{"file_path":"/a/b"}' })).toBe('Bash /a/b');
		expect(tool({ input: { description: 'List files', command: 'ls' } })).toBe('List files');
	});

	it('copes with odd spans', () => {
		expect(getSpanSummary(node(0, 1, undefined as any))).toBe('');
		for (const input of [{ description: { a: 1 } }, { file_path: Array(40).fill('a') }, { description: 7 }, 'text', null]) {
			expect(typeof getSpanSummary(node(0, 1, { 'gen_ai.tool.name': 'X', input }))).toBe('string');
			expect(typeof getSpanSummary(node(0, 1, { input }))).toBe('string');
		}
	});

	it('previews thinking', () => {
		expect(getSpanSummary(thought(0, 1, 'Hmm'))).toBe('Hmm');
	});

	it('still takes a child output for a plain (non-agent) parent', () => {
		const parent = node(0, 1, {}, node(0, 1, { output: 'child says' }));
		expect(hasTurnStory(parent)).toBe(false);
		expect(getSpanSummary(parent)).toBe('child says');
	});
});

describe('messageText', () => {
	it('reads OTel message parts and OpenAI responses', () => {
		expect(messageText([{ role: 'assistant', parts: [{ type: 'text', content: 'hi' }] }])).toBe('hi');
		expect(messageText({ choices: [{ message: { role: 'assistant', content: 'yo' } }] })).toBe('yo');
	});

	it('reads the OpenAI Responses format', () => {
		const message = (role: string, type: string, text: string) => ({ type: 'message', role, content: [{ type, text }] });
		expect(messageText({ text: { format: { type: 'text' } }, output: [{ type: 'reasoning' }, message('assistant', 'output_text', 'hello')] })).toBe('hello');
		expect(messageText([message('user', 'input_text', 'why?')], 'user')).toBe('why?');
	});

	it('gives the question, even if a tool result follows as a user message', () => {
		expect(messageText([
			{ role: 'user', content: 'Why?' },
			{ role: 'assistant', content: 'Let me look' },
			{ role: 'user', content: [{ type: 'tool_result', content: 'data' }] },
		], 'user')).toBe('Why?');
	});
});
