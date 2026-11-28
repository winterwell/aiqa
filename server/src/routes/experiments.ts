import { FastifyInstance, FastifyLoggerInstance } from 'fastify';
import {
  createExperiment,
  getExperiment,
  listExperiments,
  updateExperiment,
  deleteExperiment,
  getDataset,
} from '../db/db_sql.js';
import { getExample, searchExamples, searchSpans, updateSpan } from '../db/db_es.js';
import { authenticate, AuthenticatedRequest } from '../server_auth.js';
import { checkAccessDeveloperOrAdmin, checkMemberOf, withoutOwnershipFields } from './route_helpers.js';
import SearchQuery from '../common/SearchQuery.js';
import { scoreMetric } from '../scoring.js';
import { getSpanStatsFromAttributes } from './server-span-utils.js';
import { GEN_AI_USAGE_TOTAL_TOKENS, GEN_AI_COST_USD } from '../common/constants_otel.js';
import { TIME_TO_FIRST_TOKEN_METRIC_ID } from '../common/defaultSystemMetrics.js';
import { recalculateSummaryResults, updateSummaryResults } from '../experiments/summary.js';
import { Result } from '../common/types/Experiment.js';
import Metric from '../common/types/Metric.js';
import Dataset from '../common/types/Dataset.js';
import Example from '../common/types/Example.js';
import {isDeepEqual, is} from '../common/utils/miscutils.js';

type MetricSource = 'dataset' | 'example';
interface MetricWithSource {
  metric: Metric;
  source: MetricSource;
}

/**
 * Extract metrics from a dataset or example, handling both array and non-array formats.
 * Logs warnings for non-array metrics but continues processing.
 * 
 * @param source - Dataset or Example object containing metrics
 * @param sourceType - Whether the source is a 'dataset' or 'example'
 * @param logger - Fastify logger instance for warning messages
 * @returns Array of metrics with their source type
 */
function extractMetrics(
  source: Dataset | Example,
  sourceType: MetricSource,
  logger: FastifyLoggerInstance
): MetricWithSource[] {
  const metrics: MetricWithSource[] = [];
  
  if (!source.metrics) {
    return metrics;
  }
  
  if (Array.isArray(source.metrics)) {
    for (const metric of source.metrics) {
      metrics.push({ metric, source: sourceType });
    }
  } else {
    logger.warn({
      [`${sourceType}Id`]: source.id,
      [`${sourceType}Name`]: source.name,
      metricsType: typeof source.metrics,
      metricsValue: source.metrics,
    }, `${sourceType}.metrics is not an array`);
  }
  
  return metrics;
}

/**
 * Retry a function with exponential backoff.
 * @param fn - Function to retry that returns a result
 * @param maxRetries - Maximum number of retry attempts (default: 3)
 * @param initialDelayMs - Initial delay in milliseconds (default: 100)
 * @returns The result from the function, or null if all retries failed
 */
async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
  initialDelayMs = 100
): Promise<T | null> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const result = await fn();
    if (result !== null && result !== undefined) {
      return result;
    }
    // If not found and not last attempt, wait before retrying
    if (attempt < maxRetries - 1) {
      const delayMs = initialDelayMs * Math.pow(2, attempt);
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  return null;
}

/**
 * Register experiment endpoints with Fastify
 */
export async function registerExperimentRoutes(fastify: FastifyInstance): Promise<void> {
  // Create experiment
  // Security: Members of body.organisation only (checkMemberOf), and the dataset must belong to that organisation.
  fastify.post('/experiment', { preHandler: authenticate }, async (request: AuthenticatedRequest, reply) => {
    if (!checkAccessDeveloperOrAdmin(request, reply)) return;
    const body = (request.body || {}) as any;
    if (!(await checkMemberOf(request, reply, body.organisation))) return;
    if (body.dataset) {
      const dataset = await getDataset(body.dataset);
      if (!dataset || dataset.organisation !== body.organisation) {
        reply.code(400).send({ error: 'Dataset not found in this organisation' });
        return;
      }
    }
    const experiment = await createExperiment(body);
    return experiment;
  });

  // Get experiment by ID
  // Security: Members of the experiment's organisation only (checkMemberOf).
  fastify.get('/experiment/:id', { preHandler: authenticate }, async (request: AuthenticatedRequest, reply) => {
    if (!checkAccessDeveloperOrAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    const experiment = await getExperiment(id);
    if (!experiment) {
      reply.code(404).send({ error: 'Experiment not found' });
      return;
    }
    if (!(await checkMemberOf(request, reply, experiment.organisation))) return;
    return experiment;
  });

  // List experiments
  // Security: Authenticated users only. Organisation membership verified by authenticate middleware. Results filtered by organisationId in database (listExperiments).
  fastify.get('/experiment', { preHandler: authenticate }, async (request: AuthenticatedRequest, reply) => {
    if (!checkAccessDeveloperOrAdmin(request, reply)) return;
    const organisationId = (request.query as any).organisation as string | undefined;
    if (!organisationId) {
      reply.code(400).send({ error: 'organisation query parameter is required' });
      return;
    }
    const query = (request.query as any).q as string | undefined;
    const searchQuery = query ? new SearchQuery(query) : null;
    const experiments = await listExperiments(organisationId, searchQuery);
    return experiments;
  });

  // Update experiment
  // Security: Members of the experiment's organisation only (checkMemberOf). Cannot move it to another organisation or dataset.
  fastify.put('/experiment/:id', { preHandler: authenticate }, async (request: AuthenticatedRequest, reply) => {
    if (!checkAccessDeveloperOrAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    const existing = await getExperiment(id);
    if (!existing) {
      reply.code(404).send({ error: 'Experiment not found' });
      return;
    }
    if (!(await checkMemberOf(request, reply, existing.organisation))) return;
    const { dataset: _ignoredDataset, ...updates } = withoutOwnershipFields(request.body as any) as any;
    const experiment = await updateExperiment(id, updates);
    if (!experiment) {
      reply.code(404).send({ error: 'Experiment not found' });
      return;
    }
    return experiment;
  });

  // Delete experiment
  // Security: Members of the experiment's organisation only (checkMemberOf).
  fastify.delete('/experiment/:id', { preHandler: authenticate }, async (request: AuthenticatedRequest, reply) => {
    if (!checkAccessDeveloperOrAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    const existing = await getExperiment(id);
    if (!existing) {
      reply.code(404).send({ error: 'Experiment not found' });
      return;
    }
    if (!(await checkMemberOf(request, reply, existing.organisation))) return;
    const deleted = await deleteExperiment(id);
    if (!deleted) {
      reply.code(404).send({ error: 'Experiment not found' });
      return;
    }
    return { success: true };
  });

  /**
   * Score an example result for an experiment. You must first create the experiment with the createExperiment endpoint.
   * POST body: { output, trace, scores, messages, errors, rateLimited, parameters, noRemoteScoring } (Result interface + output)
   * For each metric (from dataset or example), if scores has a value, use it;
   * otherwise the server runs scoring for that metric.
   * Security: Authenticated users only. Organisation membership verified by authenticate middleware. Verifies experiment.organisation matches request.organisation (endpoint handler).
   */
  fastify.post('/experiment/:id/example/:exampleid/scoreAndStore', { preHandler: authenticate }, async (request: AuthenticatedRequest, reply) => {
    if (!checkAccessDeveloperOrAdmin(request, reply)) return;
    const { id: experimentId, exampleid: exampleId } = request.params as { id: string; exampleid: string };
    const body = request.body as { output: any; trace?: string; scores?: Record<string, number>, messages?: Record<string, string>, errors?: Record<string, string>, rateLimited?: boolean, parameters?: Record<string, any>, noRemoteScoring?: boolean };
    const noRemoteScoring = body.noRemoteScoring === true;
    const organisation = request.organisation!;
    // Note: treat {} same as unset
    const runParameters = body.parameters && Object.keys(body.parameters).length > 0 ? body.parameters : undefined;
 
    // Validate required fields
    if (!experimentId || !organisation) {
      reply.code(400).send({ error: 'experimentId and organisation are required' });
      return;
    }

    // Get experiment
    const experiment = await getExperiment(experimentId);
    if (!experiment) {
      reply.code(404).send({ error: 'scoreAndStore: Experiment not found: ' + experimentId });
      return;
    }

    // Verify organisation matches
    if (experiment.organisation !== organisation) {
      reply.code(403).send({ error: 'scoreAndStore: Experiment does not belong to your organisation' });
      return;
    }

    // Get dataset
    const dataset = await getDataset(experiment.dataset);
    if (!dataset) {
      reply.code(404).send({ error: 'scoreAndStore: Dataset not found: ' + experiment.dataset });
      return;
    }

    // Get example
    const example = await getExample(exampleId, organisation);
    if (!example) {
      reply.code(404).send({ error: 'scoreAndStore: Example not found: ' + exampleId });
      return;
    }

    // Collect all metrics: from dataset and example
    const allMetrics = [
      ...extractMetrics(dataset, 'dataset', request.log),
      ...extractMetrics(example, 'example', request.log),
    ];

    // Start with scores from request body (includes duration and any pre-computed scores)
    const scores: Record<string, number> = { ...(body.scores || {}) };
    const computedErrors: Record<string, string> = body.errors || {};

    // Compute scores for each metric. Key by metric.id (fallback name) so we match client-sent scores and webapp lookup.
    for (const { metric } of allMetrics) {
      const metricKey = metric.id || metric.name;

      // If score is already provided in request body, skip computation, and clear any old error for this metric
      if (is(scores[metricKey]) || noRemoteScoring) {
        continue;
      }

      // Otherwise, compute the score
      try {
        scores[metricKey] = await scoreMetric(organisation, metric, body.output, example);
      } catch (error) {
        // Record error for this metric but continue processing other metrics
        const message = error instanceof Error ? error.message : String(error);
        computedErrors[metricKey] = message;
      }
    }


    // Extract token count and cost from spans if traceId is provided
    // Retry logic handles race condition: spans may still be indexing in ES after client flush
    if (body.trace) {
      try {
        // Find root span for this trace (parent:unset means it's a root span)
        // Retry with exponential backoff: spans may not be indexed immediately after flush
        const spanResult = await retryWithBackoff(async () => {
          const searchQuery = new SearchQuery(`trace:${body.trace} parent:unset`);
          const result = await searchSpans({searchQuery, organisation, limit: 1, offset: 0});
          return result.hits.length > 0 ? result : null;
        });

        if (spanResult && spanResult.hits.length > 0) {
          const rootSpan = spanResult.hits[0];
          const tokenUsage = rootSpan.stats || getSpanStatsFromAttributes(rootSpan);

          // Add token count and cost as system metrics (using IDs from defaultSystemMetrics.ts)
          // 0 can be valid (e.g. a cached response)
          if (tokenUsage.totalTokens >= 0) {
            scores[GEN_AI_USAGE_TOTAL_TOKENS] = tokenUsage.totalTokens;
          }
          if (tokenUsage.cost >= 0) {
            scores[GEN_AI_COST_USD] = tokenUsage.cost;
          }
          if (tokenUsage.timeToFirstOutputToken >= 0) {
            scores[TIME_TO_FIRST_TOKEN_METRIC_ID] = tokenUsage.timeToFirstOutputToken;
          }

          // Also mirror metric scores onto the root span as attributes (if not already set)
          // This allows trace queries and dashboards to access experiment metrics directly from the root trace span.
          const existingAttributes: Record<string, any> = rootSpan.attributes || {};
          const updatedAttributes: Record<string, any> = { ...existingAttributes };
          let hasNewAttributes = false;

          for (const [metricKey, value] of Object.entries(scores)) {
            const attrKey = `aiqa.metric.${metricKey}`;
            if (existingAttributes[attrKey] === undefined && value !== undefined && value !== null) {
              updatedAttributes[attrKey] = value;
              hasNewAttributes = true;
            }
          }

          if (hasNewAttributes && rootSpan.id) {
            await updateSpan(rootSpan.id, { attributes: updatedAttributes }, organisation);
          }
        } else {
          // Spans not found after retries - log but don't fail (token info is optional)
          request.log.debug({ traceId: body.trace }, 'Root span not found after retries - token info will be missing');
        }
      } catch (error) {
        // Log error but don't fail the request - token info is optional
        request.log.warn({ traceId: body.trace, error }, 'Failed to extract token info from spans');
      }
    }

    // Update experiment results - ensure it's always an array
    const results = Array.isArray(experiment.results) ? experiment.results : [];
    /** Same result iff same example (id) and parameters */
    const isMatch = (r: Result) => {
      if (r.example !== exampleId) return false;
      if (!runParameters) return true;
      return isDeepEqual(r.parameters, runParameters);
    };
    const existingResultIndex = results.findIndex(isMatch);
    const isUpdate = existingResultIndex >= 0;

    let result: Result;
    if (isUpdate) {
      // Update existing result
      result = results[existingResultIndex];
      result.scores = {
        ...result.scores,
        ...scores,
      };
      result.messages = {
        ...(result.messages || {}),
        ...(body.messages || {}),
      };
      if (body.trace) {
        result.trace = body.trace;
      }
      // Merge errors, keeping existing ones unless overwritten 
      result.errors = {
        ...(result.errors || {}),
        ...computedErrors,
      };
      // clear errors for scores that are now set
      for (const metricKey in scores) {
        delete result.errors[metricKey];
      }
      // Merge rateLimited with truthy test to give an OR-like behaviour.
      if (body.rateLimited) {
        result.rateLimited = body.rateLimited;
      }
    } else {
      // Add new result
      result = {
        example: exampleId,
        parameters: runParameters,
        scores: scores,
        messages: body.messages,
        rateLimited: body.rateLimited,
        trace: body.trace,
      };
      if (Object.keys(computedErrors).length > 0) {
        result.errors = computedErrors;
      }
      results.push(result);
    }

    // Update summary results
    // For new results, use rolling update. For updates, recalculate from all results to ensure accuracy.
    const updatedSummaries = isUpdate
      ? recalculateSummaryResults(results)
      : updateSummaryResults(experiment.summaries, scores);

    // Update experiment with new results and summary
    const updatedExperiment = await updateExperiment(experimentId, {
      results,
      summaries: updatedSummaries,
    });
    if (!updatedExperiment) {
      reply.code(500).send({ error: 'Failed to update experiment' });
      return;
    }

    return result;
  });
}
