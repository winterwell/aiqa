import React, { useCallback, useMemo, useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Container, Row, Col, FormGroup, Label, Input, Form, Button, ButtonGroup, Alert } from 'reactstrap';
import { ColumnDef } from '@tanstack/react-table';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { searchSpans, deleteSpans, getOrganisationAccountUsage } from '../api';
import { Span } from '../common/types';
import { getSpanId, getTraceId, getFeedbackType, getTotalTokens } from '../common/types/Span.js';
import { propFromString, setPropInString } from '../common/SearchQuery';
import TableUsingAPI, { PageableData } from '../components/generic/TableUsingAPI';
import TracesListDashboard from '../components/TracesListDashboard';
import { getStartTime, getDurationMs, durationString, formatCost, prettyNumber } from '../utils/span-utils';
import Page from '../components/generic/Page';
import { updateSpan } from '../api';
import { TrashIcon } from '@phosphor-icons/react';
import { TO_REVIEW_QUERY } from '../utils/feedback-review';
import ConfirmDialog from '../components/generic/ConfirmDialog';
import LinkId from '../components/LinkId';
import { ExtendedColumnDef } from '../components/generic/TableUsingAPI';

type FeedbackMap = Map<string, { type: 'positive' | 'negative' | 'neutral'; comment?: string }>;

/** Pastel cell background: green / red for thumbs up / down, blue for other feedback */
const FEEDBACK_CELL_CLASS = { positive: 'table-success', negative: 'table-danger', neutral: 'table-info' } as const;

// Attributes we need for the traces list page
const REQUIRED_ATTRIBUTES = [
  'id',
  'trace',
  'parent',
  'start',
  'end',
  'name',
  // 'attributes',
  'attributes.aiqa.experiment',
  'stats',
  // feedback summary, copied onto root spans by the server
  'feedback',
].join(',');

const CACHE_STALE_TIME = 5 * 60 * 1000; // 5 minutes

type DateFilterType = '1h' | '1d' | '1w' | 'custom';

// Convert relative time format to ISO string
const getRelativeTime = (relative: string): string => {
  const match = relative.match(/^-(\d+)([hdw])$/);
  if (!match) return relative; // Assume it's already ISO format
  
  const amount = parseInt(match[1], 10);
  const unit = match[2];
  const now = new Date();
  
  switch (unit) {
    case 'h':
      now.setHours(now.getHours() - amount);
      break;
    case 'd':
      now.setDate(now.getDate() - amount);
      break;
    case 'w':
      now.setDate(now.getDate() - (amount * 7));
      break;
  }
  
  return now.toISOString();
};

const TracesListPage: React.FC = () => {
  const { organisationId } = useParams<{ organisationId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [enrichedSpans, setEnrichedSpans] = useState<Map<string, Span>>(new Map());
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [selectedRows, setSelectedRows] = useState<Span[]>([]);
  /** Spans currently matching table filters (or all spans when no filter). Set by table's onFilteredRowsChange. */
  const [filteredSpansForDashboard, setFilteredSpansForDashboard] = useState<Span[] | null>(null);

  // Account usage (for rate limit hit banner)
  const { data: usage } = useQuery({
    queryKey: ['organisationAccountUsage', organisationId],
    queryFn: () => getOrganisationAccountUsage(organisationId!),
    enabled: !!organisationId,
    refetchInterval: 60000, // Refresh every minute
  });
  const hasRateLimitHits = (usage?.rateLimitHitsLast24h ?? 0) > 0 || (usage?.rateLimitHitsLast7d ?? 0) > 0;

  // Get date filter from URL params, default to '1d'
  const dateFilterType = (searchParams.get('dateFilter') || '1d') as DateFilterType;
  const sinceParam = searchParams.get('since') || '';
  const untilParam = searchParams.get('until') || '';
  
  // Initialize date filter state from URL params
  const [customSince, setCustomSince] = useState<string>(() => {
    if (dateFilterType === 'custom' && sinceParam) {
      // If it's a relative format, convert to ISO for the input
      if (sinceParam.startsWith('-')) {
        return getRelativeTime(sinceParam);
      }
      return sinceParam;
    }
    return '';
  });
  
  const [customUntil, setCustomUntil] = useState<string>(() => {
    if (dateFilterType === 'custom' && untilParam) {
      if (untilParam.startsWith('-')) {
        return getRelativeTime(untilParam);
      }
      return untilParam;
    }
    return '';
  });
  
  // Get search query from URL params (may include feedback:positive / feedback:negative; server maps to attribute.feedback)
  const searchQuery = searchParams.get('search') || '';
  const [searchInput, setSearchInput] = useState<string>(searchQuery);

  const isReviewQueue = searchQuery === TO_REVIEW_QUERY;

  const setSearch = (newSearch: string) => {
    const next = new URLSearchParams(searchParams);
    if (newSearch) next.set('search', newSearch);
    else next.delete('search');
    setSearchParams(next, { replace: true });
  };
  const setSearchWithFeedback = (feedback: 'positive' | 'negative' | null) =>
    setSearch(setPropInString(isReviewQueue ? '' : searchQuery, 'feedback', feedback));
  const fb = propFromString(searchQuery, 'feedback');
  const feedbackInSearch = (fb === 'positive' || fb === 'negative') ? fb : null;
  
  // Update URL params when date filter changes
  const updateDateFilter = (type: DateFilterType, since?: string, until?: string) => {
    const newParams = new URLSearchParams(searchParams);
    
    if (type === 'custom') {
      newParams.set('dateFilter', 'custom');
      if (since) {
        newParams.set('since', since);
      } else {
        newParams.delete('since');
      }
      if (until) {
        newParams.set('until', until);
      } else {
        newParams.delete('until');
      }
    } else {
      newParams.set('dateFilter', type);
      // For preset filters, only set since
      const now = new Date();
      let sinceDate: Date;
      switch (type) {
        case '1h':
          sinceDate = new Date(now.getTime() - 60 * 60 * 1000);
          break;
        case '1d':
          sinceDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
          break;
        case '1w':
          sinceDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          break;
        default:
          sinceDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      }
      // Use relative format for preset filters
      const relativeFormat = type === '1h' ? '-1h' : type === '1d' ? '-1d' : '-1w';
      newParams.set('since', relativeFormat);
      newParams.delete('until');
    }
    
    setSearchParams(newParams, { replace: true });
  };
  
  // Build date filter query string
  const buildDateFilterQuery = (): string => {
    const parts: string[] = [];
    
    if (sinceParam) {
      const sinceValue = sinceParam.startsWith('-') ? getRelativeTime(sinceParam) : sinceParam;
      parts.push(`start:>=${sinceValue}`);
    }
    
    if (dateFilterType === 'custom' && untilParam) {
      const untilValue = untilParam.startsWith('-') ? getRelativeTime(untilParam) : untilParam;
      parts.push(`start_time:<=${untilValue}`);
    }
    
    return parts.length > 0 ? parts.join(' AND ') : '';
  };

  // Load root spans only so the table and dashboard can render immediately.
  const loadData = async (query: string): Promise<PageableData<Span>> => {
    const dateFilter = buildDateFilterQuery();
    const parts: string[] = [];
    if (query) parts.push(`(${query})`);
    if (searchQuery) parts.push(`(${searchQuery})`);
    if (dateFilter) parts.push(`(${dateFilter})`);
    const combinedQuery = parts.length > 0 ? parts.join(' AND ') : '';

    // TODO get sort from table sort state
    const sort = undefined;

    return searchSpans({
      organisationId: organisationId!,
      query: combinedQuery,
      sort,
      isRoot: true,
      limit: 1000,
      offset: 0,
      fields: REQUIRED_ATTRIBUTES,
      exclude: 'attributes.input,attributes.output',
    });
  };

  // Not done in loadData, as that is skipped when the table shows cached results
  const handleDataLoaded = useCallback((data: PageableData<Span>) => {
    const enrichedMap = new Map<string, Span>();
    (data.hits || []).forEach(span => {
      const traceId = getTraceId(span);
      if (traceId) enrichedMap.set(traceId, span);
    });
    setEnrichedSpans(enrichedMap);
  }, []);

  // Feedback per trace, from the root span's feedback summary
  const feedbackMap: FeedbackMap = useMemo(() => {
    const map: FeedbackMap = new Map();
    enrichedSpans.forEach((span, traceId) => {
      const type = getFeedbackType(span.feedback);
      if (type) map.set(traceId, { type, comment: span.feedback?.explanation });
    });
    return map;
  }, [enrichedSpans]);

  // TODO experiment ID to name lookup
  
  // Table columns
  const columns = useMemo<ColumnDef<Span>[]>(
    () => [
		{
			id: 'start',
			header: 'Start Time',
			accessorFn: (row) => {
			  const startTime = getStartTime(row);
			  return startTime ? startTime.getTime() : null;
			},
			cell: ({ row }) => {
			  const start = getStartTime(row.original);
			  return (
				<span>
				  {start
					? start.toLocaleString(undefined, {
						year: 'numeric',
						month: '2-digit',
						day: '2-digit',
						hour: '2-digit',
						minute: '2-digit',
						hour12: false,
					  })
					: null}
				</span>
			  );
			},
			csvValue: (row) => {
			  // Export as ISO 8601 format string
			  const startTime = getStartTime(row);
			  return startTime ? startTime.toISOString() : '';
			},
			enableSorting: true,
      enableColumnFilter: false,
		  },
	
		{
        id: 'trace',
        header: 'Trace ID',
        accessorKey: 'trace',
        cell: ({ row }) => {
          const traceId = getTraceId(row.original);
          if (!traceId) return <span>N/A</span>;
          return <code className="small">{traceId.length > 16 ? `${traceId.substring(0, 16)}...` : traceId}</code>;
        },
        enableSorting: false,
        enableColumnFilter: true,
      },
      {
        accessorKey: 'name',
        header: 'Name',
        cell: ({ row }) => {
          const name = (row.original as any).name || 'Unknown';
          return <span>{name}</span>;
        },
      },
      { 
        header: 'Experiment',
        accessorFn: (span) => {
          const experiment = span.attributes?.['aiqa.experiment'];
          return experiment;
        },
        cell: ({ row }) => {
          const experiment = row.original.attributes?.['aiqa.experiment'];
          if (!experiment) return <span></span>;
          return <LinkId to={`/organisation/${organisationId}/experiment/${encodeURIComponent(experiment as string)}`} id={experiment as string} />;
        },
      },
      {
        id: 'duration',
        header: 'Duration',
        accessorFn: (row) => {
          const duration = getDurationMs(row);
          return duration !== null ? duration : null;
        },
        cell: ({ row }) => {
          const duration = getDurationMs(row.original);
          if (duration === null) return <span>N/A</span>;
          return <span>{durationString(duration)}</span>;
        },
        enableSorting: true,
        enableColumnFilter: false,
      },
      {
        id: 'timeToFirstToken',
        header: 'Time to First Token',
        accessorFn: (row) => {
          return row.stats?.timeToFirstOutputToken;
        },
        cell: ({ row }) => {
          const timeToFirst = row.original.stats?.timeToFirstOutputToken;
          if (typeof timeToFirst !== 'number') return <span>N/A</span>;
          return <span>{durationString(1000*timeToFirst)}</span>;
        },
        csvValue: (row) => {
          return durationString(1000*row.original.stats?.timeToFirstOutputToken);
        },
        enableSorting: true,
        enableColumnFilter: false,
      },
      {
        id: 'totalTokens',
        header: 'Tokens',
        accessorFn: (row) => {
          return getTotalTokens(row.stats);
        },
        cell: ({ row }) => {
          return <span>{prettyNumber(getTotalTokens(row.original.stats))}</span>;
        },
        enableSorting: true,
        enableColumnFilter: false,
      },
      {
        id: 'cost',
        header: 'Cost (USD)',
        accessorFn: (span) => {
          const cost = span.stats?.cost;
          return cost !== null ? cost : null;
        },
        cell: ({ row }) => {
          const cost = row.original.stats?.cost;
          if (cost === null) return <span>{JSON.stringify(row.original.stats)}</span>;
          return <span>{formatCost(cost)}</span>;
        },
        enableSorting: true,
        enableColumnFilter: false,
      },
      {
        id: 'errors',
        header: 'Errors',
        accessorFn: (row) => {
          const errors = row.stats?.errors;
          return errors !== null ? errors : null;
        },
        cell: ({ row }) => {
          const errors = row.original.stats?.errors;
          if (!errors) return <span></span>;
          return <span className="text-danger">{prettyNumber(errors)}</span>;
        },
        enableSorting: true,
        enableColumnFilter: false,
      },
      {
        id: 'component',
        header: 'Component',
        cell: ({ row }) => {
          const component = (row.original as any).attributes?.['gen_ai.component.id'] || 
                           (row.original as any).attributes?.component || 
                           null;
          return <span>{component || 'N/A'}</span>;
        },
        enableColumnFilter: true,
      },
      {
        id: 'feedback',
        header: () => (
          <span>
            Feedback
            {/* {' '}
            <span
              className={`small ${feedbackInSearch === null ? 'fw-bold' : 'text-muted'}`}
              style={{ cursor: 'pointer' }}
              onClick={() => setSearchWithFeedback(null)}
              title="Show all"
            >All</span>
            {' · '}
            <span
              className={`small ${feedbackInSearch === 'positive' ? 'fw-bold text-success' : 'text-muted'}`}
              style={{ cursor: 'pointer' }}
              onClick={() => setSearchWithFeedback(feedbackInSearch === 'positive' ? null : 'positive')}
              title={feedbackInSearch === 'positive' ? 'Clear filter' : 'Filter: thumbs up only'}
            >👍</span>
            {' · '}
            <span
              className={`small ${feedbackInSearch === 'negative' ? 'fw-bold text-danger' : 'text-muted'}`}
              style={{ cursor: 'pointer' }}
              onClick={() => setSearchWithFeedback(feedbackInSearch === 'negative' ? null : 'negative')}
              title={feedbackInSearch === 'negative' ? 'Clear filter' : 'Filter: thumbs down only'}
            >👎</span> */}
          </span>
        ),
        accessorFn: (row) => {
          // Sort: no feedback (0) < negative (1) < neutral (2) < positive (3)
          const traceId = getTraceId(row);
          const feedback = traceId ? feedbackMap.get(traceId) : null;
          if (!feedback) return 0;
          switch (feedback.type) {
            case 'negative': return 1;
            case 'neutral': return 2;
            case 'positive': return 3;
            default: return 0;
          }
        },
        cell: ({ row }) => {
          const traceId = getTraceId(row.original);
          const feedback = traceId ? feedbackMap.get(traceId) : null;
          if (!feedback) {
            return <span className="text-muted">—</span>;
          }
          return (
            <span>
              {feedback.type === 'positive' && (
                <span
                  className={`text-success ${feedbackInSearch === 'positive' ? 'opacity-100' : ''}`}
                  style={{ cursor: 'pointer' }}
                  onClick={(e) => { e.stopPropagation(); setSearchWithFeedback(feedbackInSearch === 'positive' ? null : 'positive'); }}
                  title={feedbackInSearch === 'positive' ? 'Clear filter: thumbs up' : 'Filter: thumbs up'}
                >👍</span>
              )}
              {feedback.type === 'negative' && (
                <span
                  className={`text-danger ${feedbackInSearch === 'negative' ? 'opacity-100' : ''}`}
                  style={{ cursor: 'pointer' }}
                  onClick={(e) => { e.stopPropagation(); setSearchWithFeedback(feedbackInSearch === 'negative' ? null : 'negative'); }}
                  title={feedbackInSearch === 'negative' ? 'Clear filter: thumbs down' : 'Filter: thumbs down'}
                >👎</span>
              )}
              {feedback.type === 'neutral' && <span className="text-muted">○</span>}
              {feedback.comment && (
                <Link
                  className="ms-2 text-decoration-none"
                  to={`/organisation/${organisationId}/traces/${traceId}/${row.original.feedback?.span ?? ''}`}
                  onClick={(e) => e.stopPropagation()}
                  title={feedback.comment}
                >
                  💬
                </Link>
              )}
            </span>
          );
        },
        enableSorting: true,
        cellClassName: (row: Span) => {
          const traceId = getTraceId(row);
          const type = traceId ? feedbackMap.get(traceId)?.type : undefined;
          return type ? FEEDBACK_CELL_CLASS[type] : undefined;
        },
      } as ExtendedColumnDef<Span>,
      {
        id: 'descendants',
        header: 'Spans',
        accessorFn: (row) => {
          const descendants = row.stats?.descendants;
          return descendants !== null ? descendants+1 : 1;
        },
        enableSorting: true,
        enableColumnFilter: false,
      },
    ],
    [organisationId, feedbackMap, feedbackInSearch, searchParams]
  ); // end columns

  const handleBulkDelete = (selectedRowIds: string[], selectedRows: Span[]) => {
    setSelectedRowIds(selectedRowIds);
    setSelectedRows(selectedRows);
    setDeleteModalOpen(true);
  }
  const handleBulkDeleteConfirmed = async () => {
    if (!organisationId) {
      console.warn('No organisation context for bulk delete');
      setDeleteModalOpen(false);
      return;
    }
    if (selectedRows.length === 0) {
      console.warn('No rows selected for deletion');
      setDeleteModalOpen(false);
      return;
    }

    // Build set of trace_ids and orphan span.ids
    const traceIds = new Set<string>();
    const orphanSpanIds = new Set<string>();
    for (const span of selectedRows) {
      const traceId = getTraceId(span);
      if (traceId) {
        traceIds.add(traceId);
      } else {
        // If for some reason traceId is empty, fallback to spanId
        const spanId = getSpanId(span);
        if (spanId) orphanSpanIds.add(spanId);
      }
    }

    try {
      if (traceIds.size > 0) {
        await deleteSpans(organisationId!, { traces: Array.from(traceIds) });
      }
      if (orphanSpanIds.size > 0) {
        await deleteSpans(organisationId!, { spans: Array.from(orphanSpanIds) });
      }
      // Invalidate queries to refresh the table data
      // Invalidate both the table-data queries and trace-related queries
      queryClient.invalidateQueries({ queryKey: ['table-data', 'traces', organisationId] });
      queryClient.invalidateQueries({ queryKey: ['traces', organisationId] });
      setDeleteModalOpen(false);
      setSelectedRowIds([]);
      setSelectedRows([]);
    } catch (err) {
      console.error('Failed to delete spans:', err);
      // Keep modal open on error so user can retry
    }
  }; // end handleBulkDeleteConfirmed

  // Handle custom date changes
  const handleCustomSinceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setCustomSince(value);
    if (value) {
      // Convert to ISO format if it's a datetime-local input
      const isoValue = value.includes('T') ? new Date(value).toISOString() : value;
      updateDateFilter('custom', isoValue, untilParam);
    } else {
      updateDateFilter('custom', undefined, untilParam);
    }
  };
  
  const handleCustomUntilChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setCustomUntil(value);
    if (value) {
      // Convert to ISO format if it's a datetime-local input
      const isoValue = value.includes('T') ? new Date(value).toISOString() : value;
      updateDateFilter('custom', sinceParam, isoValue);
    } else {
      updateDateFilter('custom', sinceParam, undefined);
    }
  };
  
  const handleDateFilterTypeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newType = e.target.value as DateFilterType;
    updateDateFilter(newType);
  };
  
  // Handle search input changes
  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setSearchInput(value);
    
    // Update URL params
    const newParams = new URLSearchParams(searchParams);
    if (value) {
      newParams.set('search', value);
    } else {
      newParams.delete('search');
    }
    setSearchParams(newParams, { replace: true });
  };
  
  // Sync searchInput with URL param when it changes externally
  useEffect(() => {
    setSearchInput(searchQuery);
  }, [searchQuery]);

  return (
    <Page fluid header="Traces">
      {hasRateLimitHits && (
        <Alert color="warning" className="mt-3 mb-0">
          Traces were rate-limited <strong>{usage!.rateLimitHitsLast7d ?? 0}</strong> time{(usage!.rateLimitHitsLast7d ?? 0) !== 1 ? 's' : ''} in the last week, <strong>{usage!.rateLimitHitsLast24h ?? 0}</strong> time{(usage!.rateLimitHitsLast24h ?? 0) !== 1 ? 's' : ''} in the last day. Check your <Link to={`/organisation/${organisationId}/account`} className="alert-link">account</Link> for limits and usage.
        </Alert>
      )}
      {/* filtering is buggy so off for now <Row className="mt-3">
        <Col>
          <Form>
            <Row>
              <Col md="auto">
                <FormGroup>
                  <Label for="dateFilter">Date Filter</Label>
                  <Input
                    type="select"
                    id="dateFilter"
                    value={dateFilterType}
                    onChange={handleDateFilterTypeChange}
                    style={{ maxWidth: '200px' }}
                  >
                    <option value="1h">1 hour</option>
                    <option value="1d">1 day</option>
                    <option value="1w">1 week</option>
                    <option value="custom">Custom</option>
                  </Input>
                </FormGroup>
              </Col>
              <Col md="auto">
                <FormGroup>
                  <Label for="search">Search</Label>
                  <Input
                    type="search"
                    id="search"
                    placeholder="Search traces..."
                    value={searchInput}
                    onChange={handleSearchChange}
                    style={{ maxWidth: '300px' }}
                  />
                </FormGroup>
              </Col>
            </Row>
            
            {dateFilterType === 'custom' && (
              <Row>
                <Col md="auto">
                  <FormGroup>
                    <Label for="customSince">Since</Label>
                    <Input
                      type="datetime-local"
                      id="customSince"
                      value={customSince ? new Date(customSince).toISOString().slice(0, 16) : ''}
                      onChange={handleCustomSinceChange}
                      style={{ maxWidth: '300px' }}
                    />
                  </FormGroup>
                </Col>
                <Col md="auto">
                  <FormGroup>
                    <Label for="customUntil">Until</Label>
                    <Input
                      type="datetime-local"
                      id="customUntil"
                      value={customUntil ? new Date(customUntil).toISOString().slice(0, 16) : ''}
                      onChange={handleCustomUntilChange}
                      style={{ maxWidth: '300px' }}
                    />
                  </FormGroup>
                </Col>
              </Row>
            )}
          </Form>
        </Col>
      </Row> */}

      {enrichedSpans.size > 0 && (
        <Row className="mt-3">
          <Col>
            <TracesListDashboard
              spans={filteredSpansForDashboard ?? Array.from(enrichedSpans.values())}
              feedbackMap={feedbackMap}
            />
          </Col>
        </Row>
      )}

      <Row className="mt-3">
        <Col>
          <ButtonGroup size="sm" className="mb-3">
            <Button outline={!!searchQuery} color="primary" onClick={() => setSearch('')}>All</Button>
            <Button outline={!isReviewQueue} color="primary" onClick={() => setSearch(TO_REVIEW_QUERY)}
              title="Traces with 👍 or 👎 feedback, which are not marked as reviewed">To review</Button>
          </ButtonGroup>
          <TableUsingAPI
            loadData={loadData}
            onDataLoaded={handleDataLoaded}
            emptyMessage={isReviewQueue ? 'Nothing to review. Traces with 👍 or 👎 feedback are listed here until you mark them as reviewed.' : undefined}
            showSearch={false}
            refetchInterval={30000} // 30 seconds
            columns={columns}
            pageSize={50}
            enableInMemoryFiltering={true}
            initialSorting={[{ id: 'start', desc: true }]}
            queryKeyPrefix={['traces', organisationId, searchQuery, dateFilterType, sinceParam, untilParam]}
            onFilteredRowsChange={setFilteredSpansForDashboard}
            getRowId={(span) => {
              // Use trace as the stable row ID, fallback to span ID if no trace
              const traceId = getTraceId(span);
              if (traceId) return traceId;
              const spanId = getSpanId(span);
              return spanId || `span-${Math.random()}`; // Fallback for edge cases
            }}
            onRowClick={(span) => {
              const traceId = getTraceId(span);
              if (traceId) {
                // When reviewing, go straight to the feedback
                const spanPath = isReviewQueue && span.feedback?.span ? `/${span.feedback.span}` : '';
                navigate(`/organisation/${organisationId}/traces/${traceId}${spanPath}`);
              }
            }}
            enableRowSelection={true}
            onSelectionChange={(selectedRowIds, selectedRows) => {
              // console.log('selectedRowIds:', selectedRowIds);
              // console.log('selectedRows:', selectedRows);
            }}
            bulkActionsToolbar={(selectedRowIds, selectedRows) => {
              return (
                <div>
                  <Button color="danger" size="xs" onClick={() => handleBulkDelete(selectedRowIds, selectedRows)} title="Delete selected traces">
                    <TrashIcon size={16} />
                  </Button>
                </div>
              );
            }}
          />
          <ConfirmDialog
            isOpen={deleteModalOpen}
            toggle={() => setDeleteModalOpen(false)}
            header="Delete selected traces"
            body="Are you sure you want to delete these traces?"
            onConfirm={handleBulkDeleteConfirmed}
            confirmButtonText="Delete"
            confirmButtonColor="danger"
          />
        </Col>
      </Row>
    </Page>
  );
};

export default TracesListPage;
