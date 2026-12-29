import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getSpanId } from '../common/types/Span.js';
import { SpanTree, findSpanPath } from '../utils/span-utils';
import { DEFAULT_SPAN_FILTER, findVisibleNodes, SpanFilter } from '../utils/span-filter';

/**
 * Hook for managing span tree state: selection, expansion, filtering, and sorting.
 * @param initialSpanId Span to select and reveal on load (e.g. from a deep link). Defaults to the root span.
 */
export function useSpanTreeState(spanTree: SpanTree | null, initialSpanId?: string) {
  const [selectedSpanId, setSelectedSpanId] = useState<string | null>(initialSpanId ?? null);
  const [expandedSpanIds, setExpandedSpanIds] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<SpanFilter>(DEFAULT_SPAN_FILTER);
  const [debouncedText, setDebouncedText] = useState('');

  // Debounce the filter text (500ms delay)
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedText(filter.text), 500);
    return () => clearTimeout(timer);
  }, [filter.text]);

  /** null if there is no filter */
  const { field, errors, feedback } = filter;
  const visibleNodes = useMemo(
    () => spanTree && findVisibleNodes(spanTree, { text: debouncedText, field, errors, feedback }),
    [spanTree, debouncedText, field, errors, feedback]);

  // Track the previous root span ID to detect when tree changes
  const prevRootSpanIdRef = useRef<string | null>(null);
  
  // Always expand root span (and the path to any deep-linked span) when tree loads or changes
  useEffect(() => {
    if (spanTree) {
      const rootSpanId = getSpanId(spanTree.span);
      const rootChanged = prevRootSpanIdRef.current !== rootSpanId;
      
      if (rootChanged) {
        setExpandedSpanIds(new Set([rootSpanId, ...(initialSpanId ? findSpanPath(spanTree, initialSpanId) : [])]));
        // A stand-in root goes away once the real root arrives, so move the selection on to that
        const prevRootSpanId = prevRootSpanIdRef.current;
        setSelectedSpanId(prev => prev && prev === prevRootSpanId && !findSpanPath(spanTree, prev).length ? rootSpanId : prev);
        prevRootSpanIdRef.current = rootSpanId;
      }
    } else {
      prevRootSpanIdRef.current = null;
    }
  }, [spanTree, initialSpanId]);
  
  // Initialize selected span to the root span when tree is loaded (only if nothing selected)
  useEffect(() => {
    if (spanTree && !selectedSpanId) {
      const rootSpanId = getSpanId(spanTree.span);
      setSelectedSpanId(rootSpanId);
    }
  }, [spanTree, selectedSpanId]);

  // Open the tree to reveal matching spans when a filter is applied
  useEffect(() => {
    if (!visibleNodes) return;
    setExpandedSpanIds(prev => new Set([...prev, ...Array.from(visibleNodes, node => getSpanId(node.span))]));
  }, [visibleNodes]);

  const toggleExpanded = useCallback((spanId: string) => {
    setExpandedSpanIds(prev => {
      const next = new Set(prev);
      next.has(spanId) ? next.delete(spanId) : next.add(spanId);
      return next;
    });
  }, []);

  const updateFilter = useCallback((change: Partial<SpanFilter>) => {
    setFilter(prev => ({ ...prev, ...change }));
  }, []);

  const handleSelectSpan = useCallback((spanId: string) => {
    setSelectedSpanId(spanId);
  }, []);

  return {
    selectedSpanId,
    expandedSpanIds,
    filter,
    updateFilter,
    visibleNodes,
    toggleExpanded,
    handleSelectSpan,
  };
}

