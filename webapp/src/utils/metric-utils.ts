
import Metric, { isExampleSpecificMetric } from '../common/types/Metric';
import type Dataset from '../common/types/Dataset';
import type Experiment from '../common/types/Experiment';
import { asArray } from '../common/utils/miscutils';
import { DEFAULT_SYSTEM_METRICS, SPECIFIC_METRIC } from '../common/defaultSystemMetrics';


/**
 * The dataset's own metrics, plus the system metrics - which are always tracked.
 * Also the LLM judge, as older examples can use it without the dataset listing it.
 */
export function getMetrics(dataset: Dataset): Metric[] {
	if ( ! dataset) return [];
	const allMetrics = []
	allMetrics.push(...asArray(dataset.metrics));
	allMetrics.push(...DEFAULT_SYSTEM_METRICS, SPECIFIC_METRIC);
    const metric4id = {};
	for (const metric of allMetrics) {
		if ( ! metric4id[metric.id]) {
			metric4id[metric.id] = metric;
		}
	}
	// unique
    return Object.values(metric4id);
}

/** The metrics where each example sets the criteria, in name order */
export function getExampleSpecificMetrics(dataset: Dataset): Metric[] {
	return getMetrics(dataset).filter(isExampleSpecificMetric)
		.sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
}


/**
 * Extract a numeric metric value from an experiment result.
 * Tries metric.id first, then metric.name (scores may be keyed by either).
 * Returns null if the value is missing, invalid, or non-numeric.
 */
export function getMetricValue(result: { scores?: Record<string, any>; errors?: Record<string, any> }, metric: Metric): number | null {
	// Try metric.id first, then fall back to metric.name (but do keep 0 as a valid value)
	let score = result.scores?.[metric.id];
	if (score===null || score===undefined) {
		score = result.scores?.[metric.name];
	}
	// const error = result.errors?.[metric.id] ?? result.errors?.[metric.name];
	// Note: errors are not currently cleared on rerun (Feb 2026), so they should not invalidate a score
	// // If there's an error, return null (caller can check errors separately)
	// if (error !== undefined && error !== null) {
	// 	return null;
	// }
	
	if (score === undefined || score === null) {
		return null;
	}
	// Convert to number if needed
	const numericValue = typeof score === 'number' ? score : 
		(typeof score === 'string' && !isNaN(parseFloat(score)) ? parseFloat(score) : null);
	
	if (numericValue === null || isNaN(numericValue) || !isFinite(numericValue)) {
		return null;
	}
	return numericValue;
}

/**
 * Extract all numeric values for a metric from experiment results.
 * Returns an array of valid numeric values.
 */
export function extractMetricValues(metric: Metric, results: Experiment['results']): number[] {
	if (!results) return [];
	
	const values: number[] = [];
	results.forEach((result) => {
		const value = getMetricValue(result, metric);
		if (value !== null) {
			values.push(value);
		}
	});
	
	return values;
}

