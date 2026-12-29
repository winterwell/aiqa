import React from 'react';
import { Row, Col, Nav, NavItem, NavLink } from 'reactstrap';
import { Span } from '../common/types';
import { getSpanId } from '../common/types/Span.js';
import { getDurationMs, durationString, isVirtualSpan, SpanTree } from '../utils/span-utils';
import { sortNodes, SpanFilter } from '../utils/span-filter';
import SpanFilterBar from './SpanFilterBar';
import ExpandCollapseControl from './generic/ExpandCollapseControl';
import CopyButton from './generic/CopyButton';
import { truncate } from '../common/utils/miscutils';
import { getSpanSummary, hasTurnStory } from '../utils/turn-story';
import TurnStoryView from './TurnStoryView';
import { ArrowsOutIcon, ArrowsInIcon } from '@phosphor-icons/react';

interface TreeState {
  selectedSpanId: string | null;
  expandedSpanIds: Set<string>;
  onSelectSpan: (spanId: string) => void;
  onToggleExpanded: (spanId: string) => void;
}

interface FilterState {
  filter: SpanFilter;
  updateFilter: (change: Partial<SpanFilter>) => void;
  /** Tree nodes which pass the filter, or null if there is no filter */
  visibleNodes: Set<SpanTree> | null;
}

export interface SpanDetailsProps {
  span: Span;
  /** all the spans in the trace */
  traceSpans: Span[];
  organisationId?: string;
  datasets?: any[];
}

interface TraceDetailsContentProps {
  spanTree: SpanTree | null;
  traceSpans: Span[];
  selectedSpan: Span | null;
  treeState: TreeState;
  filterState: FilterState;
  durationUnit: 'ms' | 's' | 'm' | 'h' | 'd' | null;
  onSpanUpdate?: (span: Span) => void;
  SpanDetails: React.ComponentType<SpanDetailsProps>;
  FullJson: React.ComponentType<{ json: any }>;
  organisationId?: string;
  datasets?: any[];
}

/**
 * Main content area for TraceDetailsPage.
 * Shows span tree on the left and span details on the right.
 */
interface TreeViewConfig {
  durationUnit: 'ms' | 's' | 'm' | 'h' | 'd' | null | undefined;
  visibleNodes: Set<SpanTree> | null;
  sort: SpanFilter['sort'];
  onSpanUpdate?: (span: Span) => void;
}

function SpanTreeViewer({ 
  spanTree, 
  treeState,
  config
}: { 
  spanTree: SpanTree;
  treeState: TreeState;
  config: TreeViewConfig;
}) {
  const { span, children } = spanTree;
  const spanId = getSpanId(span);
  const isExpanded = treeState.expandedSpanIds.has(spanId);
  const { visibleNodes, sort } = config;
  const shownChildren = sortNodes(visibleNodes ? children.filter(kid => visibleNodes.has(kid)) : children, sort);

  return (
    <div style={{ marginLeft: '20px', marginTop: '5px', borderLeft: '2px solid #ccc', paddingLeft: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', marginBottom: '5px' }}>
        <ExpandCollapseControl 
          hasChildren={shownChildren.length > 0}
          isExpanded={isExpanded}
          onToggle={() => treeState.onToggleExpanded(spanId)}
        />
       <SpanTreeItem node={spanTree} treeState={treeState} config={config} />
      </div>
      {isExpanded && shownChildren.length > 0 && (
        <div>
          {shownChildren.map(kid => {
            const kidSpanId = getSpanId(kid.span);
            return (
              <SpanTreeViewer 
                key={kidSpanId} 
                spanTree={kid}
                treeState={treeState}
                config={config}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function SpanTreeItem({ node, treeState, config }: { node: SpanTree; treeState: TreeState; config: TreeViewConfig }) {
  const { span } = node;
  const isSelected = treeState.selectedSpanId === getSpanId(span);
  const spanId = getSpanId(span);
  const handleSelect = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    treeState.onSelectSpan(spanId);
  };
  const spanSummary = getSpanSummary(node);

  // Bring a deep-linked span into view when it first appears
  const itemRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (isSelected) itemRef.current?.scrollIntoView({ block: 'nearest' });
  }, []);
 
  return (<div 
  ref={itemRef}
  style={{ 
    flex: 1,
    cursor: 'pointer',
    padding: '5px',
    borderRadius: '4px',
    backgroundColor: isSelected ? '#e3f2fd' : 'transparent',
    border: isSelected ? '2px solid #2196f3' : '2px solid transparent',
    position: 'relative'
  }}
  onClick={handleSelect}
>									
  {span.name && <div>{span.name}</div>}
  {spanSummary && <div style={{ fontSize: '0.9em', color: '#666', marginTop: '2px' }}>{truncate(spanSummary, 60)}</div>}
  <div><small>Duration: <span>{durationString(getDurationMs(span), config.durationUnit)}</span></small></div>
  <div style={{ position: 'absolute', right: '20px', top: '10px', display: 'flex', gap: '5px', alignItems: 'center' }}>
    <CopyButton content={span} logToConsole size="xs" />
  </div>
</div>
);
}

/** The tree node holding this span */
function findNode(tree: SpanTree, span: Span): SpanTree | null {
  if (tree.span === span) return tree;
  for (const child of tree.children) {
    const found = findNode(child, span);
    if (found) return found;
  }
  return null;
}

/** For an agent turn, tabs for the turn story (the default) and the span details. Otherwise just the span details. */
function RightPanel({ node, onSelectSpan, children }:
  { node: SpanTree | null; onSelectSpan: (spanId: string) => void; children: React.ReactNode }) {
  /** The span the user chose the Span tab for, so that other turns still open on the Turn tab */
  const [spanTabFor, setSpanTabFor] = React.useState<SpanTree['span'] | null>(null);
  // A stand-in root can group several turns, which do not make one story. But for a trace in progress it stands for the turn.
  const isTurn = React.useMemo(() => !!node && (!isVirtualSpan(node.span) || !!node.span.parent) && hasTurnStory(node), [node]);
  if (!node || !isTurn) return <>{children}</>;
  const showTurn = spanTabFor !== node.span;
  return (
    <>
      <Nav tabs className="mb-3">
        <NavItem><NavLink href="#" active={showTurn} onClick={e => { e.preventDefault(); setSpanTabFor(null); }}>Turn</NavLink></NavItem>
        <NavItem><NavLink href="#" active={!showTurn} onClick={e => { e.preventDefault(); setSpanTabFor(node.span); }}>Span</NavLink></NavItem>
      </Nav>
      {showTurn
        ? <TurnStoryView key={getSpanId(node.span)} turn={node} onSelectSpan={onSelectSpan} />
        : children}
    </>
  );
}

export default function TraceDetailsContent({
  spanTree,
  traceSpans,
  selectedSpan,
  treeState,
  filterState,
  durationUnit,
  onSpanUpdate,
  SpanDetails,
  FullJson,
  organisationId,
  datasets,
}: TraceDetailsContentProps) {
  const getExpandableSpanIds = React.useCallback((tree: SpanTree | null): string[] => {
    if (!tree) return [];
    const ids: string[] = [];
    const visit = (node: SpanTree) => {
      if (node.children.length > 0) {
        ids.push(getSpanId(node.span));
        node.children.forEach(visit);
      }
    };
    visit(tree);
    return ids;
  }, []);

  const expandableSpanIds = React.useMemo(() => getExpandableSpanIds(spanTree), [spanTree, getExpandableSpanIds]);
  const allExpanded = expandableSpanIds.length > 0
    && expandableSpanIds.every((id) => treeState.expandedSpanIds.has(id));

  const handleExpandCollapseAll = React.useCallback(() => {
    if (allExpanded) {
      expandableSpanIds.forEach((id) => {
        if (treeState.expandedSpanIds.has(id)) {
          treeState.onToggleExpanded(id);
        }
      });
      return;
    }

    expandableSpanIds.forEach((id) => {
      if (!treeState.expandedSpanIds.has(id)) {
        treeState.onToggleExpanded(id);
      }
    });
  }, [allExpanded, expandableSpanIds, treeState]);

  return (
    <>
      <Row>
        <Col md={4} style={{ minWidth: 0, maxHeight: '100vh', overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
            <h3>Span Tree ({traceSpans.length} spans)</h3>
            <div><button className="btn btn-outline-secondary btn-xs" 
            onClick={handleExpandCollapseAll}
            disabled={expandableSpanIds.length === 0}
            title={allExpanded ? 'Collapse all spans' : 'Expand all spans'}>
              {allExpanded ? <ArrowsInIcon size={16} /> : <ArrowsOutIcon size={16} />}
            </button>
            </div>
          </div>
          <SpanFilterBar filter={filterState.filter} onChange={filterState.updateFilter} />
          {filterState.visibleNodes?.size === 0 && <p className="text-muted">No spans match the filter.</p>}
          {spanTree && filterState.visibleNodes?.size !== 0 && (
            <SpanTreeViewer
              spanTree={spanTree}
              treeState={treeState}
              config={{
                durationUnit,
                visibleNodes: filterState.visibleNodes,
                sort: filterState.filter.sort,
                onSpanUpdate,
              }}
            />
          )}
        </Col>
        <Col md={8} style={{ minWidth: 0, maxHeight: '100vh', overflowY: 'auto' }}>
          <RightPanel
            node={selectedSpan && spanTree ? findNode(spanTree, selectedSpan) : null}
            onSelectSpan={treeState.onSelectSpan}
          >
            <h3>Span Details: {selectedSpan?.name || treeState.selectedSpanId}</h3>
            {selectedSpan && isVirtualSpan(selectedSpan) ? (
              <div>This groups spans which have no shared root span. Select a span below it to view details.</div>
            ) : selectedSpan ? (
              <SpanDetails span={selectedSpan} traceSpans={traceSpans} organisationId={organisationId} datasets={datasets} />
            ) : (
              <div>Select a span to view details</div>
            )}
          </RightPanel>
        </Col>
      </Row>
      <Row style={{ margin: 0, maxWidth: '100%' }}>
        <Col style={{ minWidth: 0, maxWidth: '100%', paddingLeft: '15px', paddingRight: '15px' }}>
          <FullJson json={traceSpans} />
        </Col>
      </Row>
    </>
  );
}

