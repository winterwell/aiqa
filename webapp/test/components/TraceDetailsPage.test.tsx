// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import TraceDetailsPage from '../../src/pages/TraceDetailsPage';
import { ToastProvider } from '../../src/utils/toast';
import { searchSpans } from '../../src/api';

vi.mock('../../src/api', () => ({
  searchSpans: vi.fn(),
  listDatasets: vi.fn(async () => []),
  getExperiment: vi.fn(),
  updateSpan: vi.fn(),
}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
Element.prototype.scrollIntoView ??= () => {}; // not in jsdom

const span = (id: string, parent?: string): any =>
  ({ id, parent, trace: 't1', name: `name-${id}`, start: Date.now() - 1000, end: Date.now(), attributes: {}, stats: {} });

let root: Root;
let stored: any[];
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

async function openPage(spans: any[]) {
  vi.useFakeTimers();
  stored = spans;
  vi.mocked(searchSpans).mockImplementation(async ({ query }: any) =>
    ({ hits: query.includes('parent:unset') ? stored.filter(s => !s.parent) : stored }) as any);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(
    <QueryClientProvider client={new QueryClient()}><ToastProvider>
      <MemoryRouter initialEntries={['/organisation/o/traces/t1']}><Routes>
        <Route path="/organisation/:organisationId/traces/:traceId" element={<TraceDetailsPage />} />
      </Routes></MemoryRouter>
    </ToastProvider></QueryClientProvider>,
  ));
  await wait(50);
}
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.useRealTimers();
});

it('shows a trace whose root span has not arrived, then picks up the root', async () => {
  await openPage([span('a', 'root'), span('b', 'root'), span('c', 'a')]);
  expect(document.body.textContent).toContain('may still be running');
  expect(document.body.textContent).toContain('name-a');
  expect(document.body.textContent).toContain('name-b');

  stored = [...stored, span('root')];
  await wait(11_000);
  expect(document.body.textContent).toContain('name-root');
  expect(document.body.textContent).not.toContain('may still be running');

  const calls = vi.mocked(searchSpans).mock.calls.length;
  await wait(60_000);
  expect(vi.mocked(searchSpans).mock.calls.length).toBe(calls); // stops looking once the root is there
});

it('shows a running agent turn without passing off its first message as a span or total', async () => {
  const now = Date.now();
  const says = (content: string) => ({ 'gen_ai.output.messages': JSON.stringify([{ role: 'assistant', content }]) });
  await openPage([
    { ...span('a', 'root'), start: now - 9000, end: now - 9000, attributes: says('First message') },
    { ...span('tool', 'root'), start: now - 4000, end: now - 4000, attributes: { 'gen_ai.tool.name': 'Read' } },
  ]);
  const panel = () => document.querySelector('.col-md-8')!.textContent!;
  expect(panel()).toContain('No final answer');
  expect(panel()).toContain('5.00s total');

  // The first span can be selected. It used to share its ID with the stand-in root.
  await act(async () => [...document.querySelectorAll<HTMLElement>('.col-md-4 div')].filter(d => d.textContent === 'name-a').pop()!.click());
  expect(panel()).toContain('Span ID: a');
});

it('moves the selection to the real root when it arrives', async () => {
  await openPage([span('a', 'root'), span('b', 'root')]);
  stored = [...stored, span('root')];
  await wait(11_000);
  expect(document.querySelector('.col-md-8')!.textContent).toContain('Span ID: root');
});

it('says so if there are no spans', async () => {
  await openPage([]);
  expect(document.body.textContent).toContain('No spans found');
});

it('filters and sorts the span tree', async () => {
  const now = Date.now();
  await openPage([
    span('root'),
    { ...span('quick', 'root'), start: now - 900, end: now - 800 },
    { ...span('slow', 'root'), start: now - 700, end: now },
    { ...span('failed', 'quick'), status: { code: 2 } },
  ]);
  const click = (label: string) => act(async () => document.querySelector<HTMLElement>(`[aria-label^="${label}"]`)!.click());
  const treeText = () => document.querySelector('.col-md-4')!.textContent!;
  expect(treeText().indexOf('name-quick')).toBeLessThan(treeText().indexOf('name-slow'));

  await click('Sort by duration');
  expect(treeText().indexOf('name-slow')).toBeLessThan(treeText().indexOf('name-quick'));

  expect(treeText()).not.toContain('name-failed'); // collapsed
  await click('Only errors');
  expect(treeText()).toContain('name-failed');
  expect(treeText()).not.toContain('name-slow');

  await click('Only errors');
  await click('Only feedback');
  expect(treeText()).toContain('No spans match');
});
