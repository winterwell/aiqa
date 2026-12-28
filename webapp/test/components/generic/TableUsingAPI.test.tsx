// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it } from 'vitest';
import TableUsingAPI from '../../../src/components/generic/TableUsingAPI';

type Item = { id: string };

const COLUMNS = [{ id: 'id', header: 'ID', accessorKey: 'id' }];
/** Stops a render loop, so that a failing test ends rather than hangs */
const MAX_CALLS = 30;

let root: Root;
let container: HTMLDivElement;
let calls: number;

beforeEach(() => {
	(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
	(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
	calls = 0;
	container = document.body.appendChild(document.createElement('div'));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
});

/** Like TracesListPage: keeps the filtered rows in state, so each callback re-renders the table */
const Parent: React.FC<{ loadData: () => Promise<{ hits: Item[] }> }> = ({ loadData }) => {
	const [, setRows] = useState<Item[]>([]);
	return (
		<TableUsingAPI<Item>
			loadData={loadData}
			columns={COLUMNS}
			queryKeyPrefix="test"
			onFilteredRowsChange={(rows) => {
				calls++;
				if (calls < MAX_CALLS) setRows(rows);
			}}
		/>
	);
};

async function render(loadData: () => Promise<{ hits: Item[] }>) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	await act(async () => {
		root.render(<QueryClientProvider client={client}><Parent loadData={loadData} /></QueryClientProvider>);
	});
	await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
}

it('does not loop while loading', async () => {
	await render(() => new Promise(() => {}));
	expect(calls).toBeLessThan(5);
});

it('does not loop when loading fails', async () => {
	await render(() => Promise.reject(new Error('test')));
	expect(calls).toBeLessThan(5);
});

it('reports the rows once loaded', async () => {
	await render(() => Promise.resolve({ hits: [{ id: 'row-a' }] }));
	expect(calls).toBeLessThan(5);
	expect(container.textContent).toContain('row-a');
});
