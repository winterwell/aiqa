import { describe, it, expect } from 'vitest';
import { findSpanPath, SpanTree } from './span-utils';

const node = (id: string, ...children: SpanTree[]) => ({ span: { id }, children }) as unknown as SpanTree;

describe('findSpanPath', () => {
	const tree = node('root', node('a'), node('b', node('b1'), node('b2')));

	it('returns the path from the root to a nested span', () => {
		expect(findSpanPath(tree, 'b2')).toEqual(['root', 'b', 'b2']);
	});

	it('returns just the root for the root span', () => {
		expect(findSpanPath(tree, 'root')).toEqual(['root']);
	});

	it('returns empty if the span is not in the tree', () => {
		expect(findSpanPath(tree, 'missing')).toEqual([]);
	});
});
