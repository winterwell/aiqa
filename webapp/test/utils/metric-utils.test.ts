/** Which metrics are shown for a dataset and example */
import { describe, expect, it } from 'vitest';
import { getExampleSpecificMetrics, getMetrics } from '../../src/utils/metric-utils';
import { getExampleMetricText } from '../../src/utils/example-utils';
import { DEFAULT_DATASET_METRICS } from '../../src/common/defaultSystemMetrics';

const custom: any = { id: 'polite', type: 'llm', promptCriteria: 'Is it polite?' };
const ids = (metrics: any[]) => metrics.map(m => m.id);

describe('getMetrics', () => {
  it.each([
    ['not set', undefined], ['none', []], ['empty object', {}], ['defaults', DEFAULT_DATASET_METRICS], ['custom', [custom]],
  ])('always includes the system metrics: %s', (_label, metrics) => {
    expect(ids(getMetrics({ metrics } as any))).toEqual(expect.arrayContaining(['duration', 'totalTokens', 'cost', 'descendants']));
  });

  it('lists each metric once', () => {
    const all = ids(getMetrics({ metrics: DEFAULT_DATASET_METRICS } as any));
    expect(new Set(all).size).toBe(all.length);
  });

  it('finds the example-specific ones', () => {
    expect(ids(getExampleSpecificMetrics({ metrics: [...DEFAULT_DATASET_METRICS, custom] } as any))).toEqual(['specific', 'must_contain', 'must_not_contain']);
  });
});

describe('getExampleMetricText', () => {
  it('uses the type from the dataset, and only shows what the example sets', () => {
    const example: any = { metrics: [{ id: 'must_contain', value: ['a', 'b'] }] };
    expect(getExampleMetricText(example, DEFAULT_DATASET_METRICS[0])).toBe('a, b');
    expect(getExampleMetricText(example, custom)).toBe('');
  });

  it('a blank does not hide the value from the dataset, as in scoring', () => {
    const metric: any = { ...DEFAULT_DATASET_METRICS[0], value: 'x' };
    expect(getExampleMetricText({ metrics: [{ id: metric.id, value: '' }] } as any, metric)).toBe('x');
  });
});
