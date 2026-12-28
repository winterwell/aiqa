/**
 * Elasticsearch query building functions.
 * Converts SearchQuery objects to Elasticsearch query DSL.
 */

import { Client } from '@elastic/elasticsearch';
import SearchQuery from '../common/SearchQuery.js';

/**
 * Convert SearchQuery to Elasticsearch query
 */
export function searchQueryToEsQuery(sq: SearchQuery | string | null | undefined): any {
  if (!sq) {
    return { match_all: {} };
  }

  const searchQuery = typeof sq === 'string' ? new SearchQuery(sq) : sq;
  if (!searchQuery.tree || searchQuery.tree.length === 0) {
    return { match_all: {} };
  }

  return buildEsQuery(searchQuery.tree);
}

/**
 * Process a single bit/item into an Elasticsearch query
 */
function buildEsQuery_oneBit(bit: any): any {
  if (typeof bit === 'string') {
    // Use query_string instead of deprecated _all field (removed in ES 6.0+)
    return { query_string: { query: bit, default_operator: 'AND' } };
  }
  if (typeof bit === 'object' && !Array.isArray(bit)) {
    const keys = Object.keys(bit);
    if (keys.length === 1) {
      const key = keys[0];
      let value = bit[key];
      // Handle unset (missing/null field)
      if (value === 'unset') {
        return { bool: { must_not: { exists: { field: key } } } };
      }
      // Handle set (any value)
      if (value === 'set') {
        return { exists: { field: key } };
      }
      
      // Check for comparison operators (>=, <=, >, <)
      if (typeof value === 'string') {
        const rangeMatch = value.match(/^(>=|<=|>|<)(.+)$/);
        if (rangeMatch) {
          const operator = rangeMatch[1];
          const actualValue = rangeMatch[2];
          
          // Fields that are stored as milliseconds in Elasticsearch
          const dateTimeFields = ['start_time', 'end_time', 'duration'];
          const isDateTimeField = dateTimeFields.includes(key);
          
          let rangeValue: number | string;
          
          if (isDateTimeField) {
            // Convert ISO date string to milliseconds
            const date = new Date(actualValue);
            if (!isNaN(date.getTime())) {
              rangeValue = date.getTime();
            } else {
              // Try parsing as milliseconds directly
              const ms = parseInt(actualValue, 10);
              rangeValue = !isNaN(ms) ? ms : actualValue;
            }
          } else if (key === '@timestamp') {
            // @timestamp might be ISO string or milliseconds
            const date = new Date(actualValue);
            rangeValue = !isNaN(date.getTime()) ? date.toISOString() : actualValue;
          } else {
            // For numeric fields, try to parse as number
            if (/^-?\d+$/.test(actualValue)) {
              rangeValue = parseInt(actualValue, 10);
            } else if (/^-?\d*\.\d+$/.test(actualValue)) {
              rangeValue = parseFloat(actualValue);
            } else {
              rangeValue = actualValue;
            }
          }
          
          // Build range query
          const rangeClause: any = {};
          if (operator === '>=') {
            rangeClause.gte = rangeValue;
          } else if (operator === '<=') {
            rangeClause.lte = rangeValue;
          } else if (operator === '>') {
            rangeClause.gt = rangeValue;
          } else if (operator === '<') {
            rangeClause.lt = rangeValue;
          }
          
          return { range: { [key]: rangeClause } };
        }
      }
      
      // Convert string numbers to actual numbers for numeric fields
      if (typeof value === 'string' && /^-?\d+$/.test(value)) {
        value = parseInt(value, 10);
        return { term: { [key]: value } };
      } else if (typeof value === 'string' && /^-?\d*\.\d+$/.test(value)) {
        value = parseFloat(value);
        return { term: { [key]: value } };
      }
      
      // For string values, try multiple query types to handle different field mappings
      // This handles both explicitly mapped keyword fields and dynamically mapped text fields
      if (typeof value === 'string') {
        // Try term queries on both the field and field.keyword for exact matches
        // Also try match query as fallback for text fields
        return {
          bool: {
            should: [
              { term: { [key]: value } },
              { term: { [`${key}.keyword`]: value } },
              { match: { [key]: value } }
            ],
            minimum_should_match: 1
          }
        };
      }
      
      return { term: { [key]: value } };
    }
  }
  return buildEsQuery(Array.isArray(bit) ? bit : [bit]);
}

/**
 * Flatten nested bool queries for the same operator to avoid deep query trees.
 * This prevents hitting `indices.query.bool.max_nested_depth` on large OR chains.
 */
function flattenBoolClauses(queries: any[], operator: 'should' | 'must'): any[] {
  const flattened: any[] = [];
  for (const query of queries) {
    if (!query?.bool) {
      flattened.push(query);
      continue;
    }
    if (operator === 'should' && Array.isArray(query.bool.should) && query.bool.minimum_should_match === 1) {
      flattened.push(...query.bool.should);
      continue;
    }
    if (operator === 'must' && Array.isArray(query.bool.must) && Object.keys(query.bool).length === 1) {
      flattened.push(...query.bool.must);
      continue;
    }
    flattened.push(query);
  }
  return flattened;
}

/**
 * Build Elasticsearch query from parse tree
 */
export function buildEsQuery(tree: any[]): any {
  if (typeof tree === 'string') {
    // Use query_string instead of deprecated _all field (removed in ES 6.0+)
    return { query_string: { query: tree, default_operator: 'AND' } };
  }

  if (tree.length === 1) {
    return buildEsQuery_oneBit(tree[0]);
  }

  const op = tree[0];
  const bits = tree.slice(1);
  const queries = bits.map((bit: any) => buildEsQuery_oneBit(bit)).filter((q: any) => q != null);

  if (op === 'OR') {
    if (queries.length === 0) return { match_all: {} };
    if (queries.length === 1) return queries[0];
    return { bool: { should: flattenBoolClauses(queries, 'should'), minimum_should_match: 1 } };
  } else {
    return { bool: { must: flattenBoolClauses(queries, 'must') } };
  }
}

/**
 * Build filter clauses from a filters object.
 */
function buildFilterClauses(filters?: Record<string, string>): any[] {
  if (!filters) return [];
  return Object.entries(filters)
    .filter(([_, value]) => value !== undefined && value !== null)
    .map(([key, value]) => {
      // For string values, try multiple query types to handle different field mappings
      // This handles both explicitly mapped keyword fields and dynamically mapped text fields
      if (typeof value === 'string') {
        // Try term queries on both the field and field.keyword for exact matches
        // Also try match query as fallback for text fields
        return {
          bool: {
            should: [
              { term: { [key]: value } },
              { term: { [`${key}.keyword`]: value } },
              { match: { [key]: value } }
            ],
            minimum_should_match: 1
          }
        };
      }
      return { term: { [key]: value } };
    });
}

/**
 * Get sort field based on index name (examples use 'created', spans use 'start').
 */
function getSortField(indexName: string): string {
  return indexName.includes('examples') ? 'created' : 'start';
}


/**
 * Extract total count from Elasticsearch response (handles both formats).
 */
function extractTotal(total: number | { value: number }): number {
  return typeof total === 'number' ? total : total.value;
}

/**
 * Generic search function for Elasticsearch
 * @param sourceFields - Array of field names to include in _source, or undefined for all fields.
 * @param _source_includes - Array of field names to include in _source, or undefined for all fields.
 * @param _source_excludes - Array of field names to exclude from _source, or undefined for no exclusions.
 */
export async function searchEntities<T>(
  args: {
    client: Client,
    indexName: string,
    searchQuery?: SearchQuery | string | null,
    /** @deprecated, use searchQuery instead */
    filters?: Record<string, string>,
    sort?: string,
    limit?: number,
    offset?: number,
    _source_includes?: string[] | null,
    _source_excludes?: string[] | null
  }): Promise<{ hits: T[]; total: number }> {
  let { client, indexName, searchQuery, filters, sort, limit, offset, _source_includes, _source_excludes } = args;
  if (!client) {
    throw new Error('Elasticsearch client not initialized.');
  }
  if ( ! limit) limit = 100;
  if ( ! offset) offset = 0;
  if ( ! sort) {
    sort = getSortField(indexName)+":desc";
  }
  const baseQuery = searchQueryToEsQuery(searchQuery);
  const mustClauses: any[] = [];

  // Add the search query if it's not match_all
  if (!baseQuery.match_all) {
    mustClauses.push(baseQuery);
  }

  // Add filters TODO merge with searchQuery
  const filterClauses = buildFilterClauses(filters);
  mustClauses.push(...filterClauses);
  
  // Debug logging for example field queries
  if (searchQuery && typeof searchQuery === 'object' && searchQuery.query?.includes('example:')) {
    console.log('Example query debug:', {
      searchQuery: searchQuery.query,
      parsedTree: searchQuery.tree,
      baseQuery: JSON.stringify(baseQuery, null, 2),
      filterClauses: JSON.stringify(filterClauses, null, 2),
      finalQuery: JSON.stringify({ bool: { must: mustClauses } }, null, 2)
    });
  }

  // If no must clauses, use match_all
  if (mustClauses.length === 0) {
    mustClauses.push({ match_all: {} });
  }

  // Build source filtering parameters for Elasticsearch
  // https://www.elastic.co/guide/en/elasticsearch/reference/current/search-fields.html#source-filtering
  // Handle unindexed_attributes automatically when attributes is included/excluded
  let sourceIncludes = _source_includes;
  let sourceExcludes = _source_excludes;
  
  if (sourceIncludes && sourceIncludes.length > 0) {
    // Specific fields requested - if attributes is requested, also include unindexed_attributes for merging
    if (sourceIncludes.includes('attributes') && !sourceIncludes.includes('unindexed_attributes')) {
      sourceIncludes = [...sourceIncludes, 'unindexed_attributes'];
    }
  }
  if (sourceExcludes && sourceExcludes.length > 0) {
    // If attributes is excluded, also exclude unindexed_attributes
    if (sourceExcludes.includes('attributes') && !sourceExcludes.includes('unindexed_attributes')) {
      sourceExcludes = [...sourceExcludes, 'unindexed_attributes'];
    }
  }
// string to ES sort array, e.g. 'start:desc,duration:asc' -> [{ start: { order: 'desc' } }, { duration: { order: 'asc' } }]
  const esSort = sort.split(',').map((s: string) => {
    const [field, direction] = s.split(':');
    return { [field]: { order: direction } };
  });
  // Build search request with source filtering
  const searchParams: any = {
    index: indexName,
    query: { bool: { must: mustClauses } },
    size: limit,
    from: offset,
    sort: esSort
  };

  // Add source filtering if specified
  if (sourceIncludes && sourceIncludes.length > 0) {
    searchParams._source_includes = sourceIncludes;
  }
  if (sourceExcludes && sourceExcludes.length > 0) {
    searchParams._source_excludes = sourceExcludes;
  }
// GET THE DATA!
  const result = await client.search<T>(searchParams);

  let hits = (result.hits.hits || [])
    .map((hit: any) => hit._source!);
  // Merge unindexed_attributes with attributes at the same level (unindexed_attributes takes priority)
  hits = hits.map((hit: any) => {
    if (hit.unindexed_attributes) {
      const allAttributes = { ...(hit.attributes || {}), ...hit.unindexed_attributes };
      hit.attributes = allAttributes;
      delete hit.unindexed_attributes;
    }
    return hit;
  });
  // convert attributes.input, attributes.output from json string to object (if they are a json object)
  hits = hits.map((hit: any) => {
	if (isJsonString(hit.attributes?.input)) {
		try {
			hit.attributes.input = JSON.parse(hit.attributes.input);
		} catch (e) {
			console.warn(`Error parsing input for hit ${hit.id}: ${e}`);
		}
	}
	if (isJsonString(hit.attributes?.output)) {
		try {
			hit.attributes.output = JSON.parse(hit.attributes.output);
		} catch (e) {
			console.warn(`Error parsing output for hit ${hit.id}: ${e}`);
		}
	}
	// Unwrap { aiqa_value } or legacy { value } stored for ES flattened (when client sent primitive input/output)
	if (isValueWrapper(hit.attributes?.input)) hit.attributes.input = hit.attributes.input.aiqa_value ?? hit.attributes.input.value;
	if (isValueWrapper(hit.attributes?.output)) hit.attributes.output = hit.attributes.output.aiqa_value ?? hit.attributes.output.value;
	return hit;
  });

  const total = extractTotal(result.hits.total as number | { value: number });

  return { hits, total };
}

/**
 * Quick but not foolproof check if a string is a JSON object or array.
 */
function isJsonString(str?: string): boolean {
  return str && typeof str === 'string' && (str[0] == '{' || str[0] == '[');
}

/** True if obj is a plain object with exactly one key "aiqa_value" or "value" (wrapper used for ES flattened). */
function isValueWrapper(obj: any): boolean {
  return obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).length === 1 && ('aiqa_value' in obj || 'value' in obj);
}