// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import TracesListPage from '../../src/pages/TracesListPage';
import { ToastProvider } from '../../src/utils/toast';
import { TO_REVIEW_QUERY } from '../../src/utils/feedback-review';
import { searchSpans } from '../../src/api';

// No totalTokens: many clients only send input and output tokens
const trace: any = { id: 's1', trace: 't1', name: 'my-trace', start: 1000, end: 2000, stats: { inputTokens: 281, outputTokens: 570, cost: 0.0064 } };

vi.mock('../../src/api', () => ({
  searchSpans: vi.fn(async ({ query }: { query: string }) => ({ hits: query ? [] : [trace] })),
  getOrganisationAccountUsage: vi.fn(async () => ({})),
  deleteSpans: vi.fn(),
  updateSpan: vi.fn(),
}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

let root: Root;
beforeEach(async () => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(
    <QueryClientProvider client={new QueryClient()}><ToastProvider>
      <MemoryRouter initialEntries={['/organisation/o/traces']}><Routes>
        <Route path="/organisation/:organisationId/traces" element={<TracesListPage />} />
      </Routes></MemoryRouter>
    </ToastProvider></QueryClientProvider>,
  ));
  await settle();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
});

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
const click = async (text: string) => {
  await act(async () => [...document.querySelectorAll('button')].find(b => b.textContent === text)!.click());
  await settle();
};

it('shows total tokens when the client only sends input and output', () => {
  expect(document.querySelector('tbody')!.textContent).toContain('851');
});

it('switches between all traces and the review queue', async () => {
  await click('To review');
  expect(vi.mocked(searchSpans).mock.lastCall![0].query).toBe(`(${TO_REVIEW_QUERY})`);
  expect(document.body.textContent).toContain('Nothing to review');
  expect(document.body.textContent).not.toContain('Metrics Visualization');

  // back to cached results, without waiting for a new response: the dashboard must match
  vi.mocked(searchSpans).mockImplementationOnce(() => new Promise(() => {}));
  await click('All');
  expect(document.body.textContent).toContain('my-trace');
  expect(document.body.textContent).toContain('Metrics Visualization');
});
