// @vitest-environment jsdom
/** The "Add to Dataset" form: filled in from feedback, and saves only what the example sets */
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AddToDataset from '../../src/components/AddToDataset';
import { DEFAULT_DATASET_METRICS } from '../../src/common/defaultSystemMetrics';
import { ToastProvider } from '../../src/utils/toast';
import { createDataset, createExample } from '../../src/api';

vi.mock('../../src/api', () => ({ createExample: vi.fn(async () => ({})), createDataset: vi.fn(async () => ({ id: 'new' })) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const call: any = { id: 'call', trace: 't', attributes: { input: 'hi', output: { tags: ['false-claim'] } } };
const feedback: any = {
  id: 'fb', trace: 't', parent: 'call', attributes: {
    'gen_ai.evaluation.name': 'user_feedback', 'gen_ai.evaluation.score.value': -1, 'gen_ai.evaluation.explanation': 'Not a claim',
    'aiqa.feedback.field': 'tags', 'aiqa.feedback.not_contains': ['false-claim'],
  },
};
const dataset: any = { id: 'd', name: 'D', metrics: DEFAULT_DATASET_METRICS };

let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  const container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
});

const render = (datasets: any[]) => act(async () => root.render(
  <QueryClientProvider client={new QueryClient()}><ToastProvider>
    <AddToDataset span={feedback} traceSpans={[call, feedback]} organisationId="o" datasets={datasets} />
  </ToastProvider></QueryClientProvider>,
));
const click = (text: string) => act(async () => {
  [...document.querySelectorAll('button')].find(b => b.textContent!.startsWith(text))!.click();
});
const field = (id: string) => document.getElementById(id) as HTMLTextAreaElement;
const type = (id: string, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(id), value);
  field(id).dispatchEvent(new Event('input', { bubbles: true }));
});

it('fills in the form from feedback, and saves the edited example', async () => {
  await render([dataset]);
  await click('Add to Dataset');
  expect(field('example-input').value).toBe('hi');
  expect(field('metric-must_not_contain').value).toBe('false-claim');
  expect(field('metric-specific').value).toBe('Not a claim');

  await type('metric-must_contain', 'no-claims\n');
  await type('metric-specific', '');
  await click('Add Example');
  expect(createExample).toHaveBeenCalledWith({
    organisationId: 'o', datasetId: 'd', example: {
      trace: 't', span: 'call', input: 'hi',
      outputs: { bad: { tags: ['false-claim'] }, good: { tags: [] } },
      metrics: [{ id: 'must_contain', value: ['no-claims'] }, { id: 'must_not_contain', value: ['false-claim'], field: 'tags' }],
    },
  });
});

it('creates the first dataset', async () => {
  await render([]);
  await click('Add to a New Dataset');
  await click('Add Example');
  expect(createDataset).toHaveBeenCalledWith({ organisation: 'o', name: 'Dataset 1' });
  expect(createExample).toHaveBeenCalledWith(expect.objectContaining({ datasetId: 'new' }));
});
