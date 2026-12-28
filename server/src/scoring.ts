import Metric from './common/types/Metric.js';
import Model from './common/types/Model.js';
import Example from './common/types/Example.js';
import { MetricResult } from './common/types/Experiment.js';
import { getJudgePrompt } from './common/llmPromptTemplate.js';
import { scoreContains } from './common/common-scoring.js';
import { getModel, listModels } from './db/db_sql.js';
import { VM } from 'vm2';

/**
 * Score a metric based on its type.
 * 
 * @param metric - The metric definition, with any example-specific values filled in (see getMetricsForExample)
 * @param output - The output to score
 * @param example - The example (for context, expected outputs, etc.)
 * @returns The score, and maybe a message giving the reason. Throws if the metric cannot be scored.
 */
export async function scoreMetric(
	organisationId: string,
  metric: Metric,
  output: any,
  example: Example
): Promise<MetricResult> {
	switch (metric.type) {
    case 'javascript':
		return { score: await scoreMetricJavascript(metric, output, example) };
    case 'contains':
    case 'not_contains':
		return scoreContains(metric, output);
    case 'llm':
		return scoreMetricLLM(organisationId, metric, output, example);
    case 'number':
      // TODO: For number metrics, might be a direct comparison or calculation
      // This could compare output to example.outputs.good or perform a calculation
      throw new Error('Number metric scoring not yet implemented');
    
    default:
      throw new Error(`Unknown metric type: ${(metric as any).type}`);
  }
}

/**
 * Safely run a JavaScript snippet in a sandboxed environment.
 * Uses vm2 to prevent access to Node.js internals, global scope, and dangerous APIs.
 * 
 * @param metric 
 * @param output 
 * @param example 
 * @returns 
 */
function scoreMetricJavascript(metric: Metric, output: any, example: any): Promise<number> {
	return new Promise<number>((resolve, reject) => {
		try {
			const functionBody = metric.code || metric.parameters?.code || metric.parameters?.script;
			if (!functionBody) {
				return reject(new Error('No code found in metric.code or metric.parameters'));
			}

			// Create a secure sandbox with vm2
			// (Thanks to Aidan for spotting the security vulnerability in earlier versions of this code.)
			// vm2 prevents escape via constructor chains and other techniques
			const vm = new VM({
				timeout: 5000, // 5 second timeout
				sandbox: {
					output,
					example,
					// Explicitly block network-related APIs
					fetch: undefined,
					XMLHttpRequest: undefined,
					WebSocket: undefined,
					Request: undefined,
					Response: undefined,
					Headers: undefined,
				},
				// Block all Node.js built-in modules
				// Type assertion needed because require option exists at runtime but may not be in type definitions
				require: {
					external: false,
					builtin: [],
				},
			} as any);

			// Execute the code in the sandbox
			// The code should return a number directly or be an expression that evaluates to a number
			Promise.resolve(vm.run(functionBody))
				.then((result: any) => {
					// If result is numeric, return it, else error
					const num = Number(result);
					if (!isFinite(num)) {
						return reject(new Error('Script did not return a finite number'));
					}
					resolve(num);
				})
				.catch((err: any) => {
					reject(new Error("Metric script error: " + (err?.message || err)));
				});
		} catch (err: any) {
			reject(new Error("Metric script error: " + (err?.message || err)));
		}
	});
}


/** The input an example runs with: example.input, else the first span's input. */
function getExampleInput(example: Example): any {
	const attributes = example.spans?.[0]?.attributes;
	return example.input ?? attributes?.input ?? attributes?.['gen_ai.input.messages'];
}

/** The model named by the metric, else the first LLM model for this org that has an API key. */
async function getJudgeModel(organisationId: string, metric: Metric): Promise<Model> {
	const modelId = metric.parameters?.model || metric.parameters?.modelId;
	if (modelId) {
		const model = await getModel(modelId);
		if (!model) {
			throw new Error(`Model not found: ${modelId}`);
		}
		if (model.organisation !== organisationId) {
			throw new Error('Model does not belong to the organisation');
		}
		return model;
	}
	const orgModels = await listModels(organisationId);
	const model = orgModels.find(m => ['openai', 'anthropic', 'google', 'azure'].includes(m.provider) && m.key);
	if (!model) {
		throw new Error('No LLM model with an API key found for this organisation. Add a model (OpenAI, Anthropic, Google or Azure) with a key, or set metric.parameters.model.');
	}
	return model;
}

async function scoreMetricLLM(organisationId: string, metric: Metric, output: any, example: Example): Promise<MetricResult> {
	const model = await getJudgeModel(organisationId, metric);
	const prompt = getJudgePrompt({
		prompt: metric.parameters?.prompt || metric.prompt,
		criteria: metric.promptCriteria,
		input: getExampleInput(example),
		output,
		good: example.outputs?.good,
		bad: example.outputs?.bad,
	});
	const llmResult = await callLLM(model, prompt);
	return parseJudgeReply(llmResult.content);
}

/** Read {score, message} from the judge's reply. Allows for text around the JSON, or a bare number. */
export function parseJudgeReply(content: string): MetricResult {
	let reply: any;
	try {
		reply = JSON.parse(content.match(/\{[\s\S]*\}/)?.[0] ?? content);
	} catch {
		// fall through to the error below
	}
	const score = typeof reply === 'object' ? reply?.score : reply;
	if (typeof score !== 'number' || !(score >= 0 && score <= 1)) {
		throw new Error(`The LLM judge did not return a score from 0 to 1: "${content}"`);
	}
	return { score, ...(reply.message && { message: String(reply.message) }) };
}

interface LLMResult {
	content: string;
}

function callLLM(model: Model, prompt: string): Promise<LLMResult> {
	switch(model.provider) {
		case 'openai':
			return callOpenAI(model, prompt);
		case 'anthropic':
			return callAnthropic(model, prompt);
		case 'google':
			return callGoogle(model, prompt);
		case 'azure':
			return callAzure(model, prompt);
		case 'bedrock':
			throw new Error('Calling Bedrock must be implemented by the caller providing a callLLM function');
		default:
			throw new Error(`Unknown model provider: ${model.provider}`);
	}
}

/**
 * Call OpenAI API
 */
async function callOpenAI(model: Model, prompt: string): Promise<LLMResult> {
	const response = await fetch('https://api.openai.com/v1/chat/completions', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'Authorization': `Bearer ${model.key}`,
		},
		body: JSON.stringify({
			model: model.name,
			messages: [
				{ role: 'user', content: prompt }
			],
			temperature: 0,
		}),
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`OpenAI API error: ${response.status} ${response.statusText} - ${errorText}`);
	}

	const data = await response.json() as any;
	const content = data.choices?.[0]?.message?.content;
	if (!content) {
		throw new Error('OpenAI API did not return content');
	}

	return { content };
}

/**
 * Call Anthropic API
 */
async function callAnthropic(model: Model, prompt: string): Promise<LLMResult> {
	const response = await fetch('https://api.anthropic.com/v1/messages', {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'x-api-key': model.key,
			'anthropic-version': '2023-06-01',
		},
		body: JSON.stringify({
			model: model.name,
			max_tokens: 1024,
			temperature: 0,
			messages: [
				{ role: 'user', content: prompt }
			],
		}),
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`Anthropic API error: ${response.status} ${response.statusText} - ${errorText}`);
	}

	const data = await response.json() as any;
	const content = data.content?.[0]?.text;
	if (!content) {
		throw new Error('Anthropic API did not return content');
	}

	return { content };
}

/**
 * Call Google Gemini API
 */
async function callGoogle(model: Model, prompt: string): Promise<LLMResult> {
	const modelName = model.name || 'gemini-pro';
	const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${model.key}`;
	
	const response = await fetch(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({
			contents: [{
				parts: [{
					text: prompt
				}]
			}],
			generationConfig: {
				temperature: 0,
			},
		}),
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`Google API error: ${response.status} ${response.statusText} - ${errorText}`);
	}

	const data = await response.json() as any;
	const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
	if (!content) {
		throw new Error('Google API did not return content');
	}

	return { content };
}

/**
 * Call Azure OpenAI API
 * Note: Azure requires the deployment name in the model.name field and the endpoint in model.key or a separate field
 */
async function callAzure(model: Model, prompt: string): Promise<LLMResult> {
	// Azure OpenAI endpoint format: https://{resource}.openai.azure.com/openai/deployments/{deployment}/chat/completions?api-version=2024-02-15-preview
	// Endpoint from env or model.name; API key from model.key
	
	// Try to get endpoint from environment or use a default pattern
	const azureEndpoint = process.env.AZURE_OPENAI_ENDPOINT || `https://${model.name}.openai.azure.com`;
	const deploymentName = model.name;
	const apiVersion = '2024-02-15-preview';
	
	const url = `${azureEndpoint}/openai/deployments/${deploymentName}/chat/completions?api-version=${apiVersion}`;
	
	const response = await fetch(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'api-key': model.key,
		},
		body: JSON.stringify({
			messages: [
				{ role: 'user', content: prompt }
			],
			temperature: 0,
		}),
	});

	if (!response.ok) {
		const errorText = await response.text();
		throw new Error(`Azure OpenAI API error: ${response.status} ${response.statusText} - ${errorText}`);
	}

	const data = await response.json() as any;
	const content = data.choices?.[0]?.message?.content;
	if (!content) {
		throw new Error('Azure OpenAI API did not return content');
	}

	return { content };
}
