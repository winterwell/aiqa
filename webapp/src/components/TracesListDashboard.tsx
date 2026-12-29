import React, { useState } from 'react';
import { Card, CardBody, CardHeader } from 'reactstrap';
import { Span } from '../common/types';
import MetricCard from './dashboard/MetricCard';
import ViewModeToggle, { ViewMode } from './dashboard/ViewModeToggle';
import HistogramChart from './dashboard/HistogramChart';
import TokensHistogramChart from './dashboard/TokensHistogramChart';
import CostHistogramChart from './dashboard/CostHistogramChart';
import TimeseriesChart from './dashboard/TimeseriesChart';
import TokensTimeseriesChart from './dashboard/TokensTimeseriesChart';
import CostTimeseriesChart from './dashboard/CostTimeseriesChart';
import { useTraceMetrics, useHistogramData, useTokensHistogramData, useCostHistogramData, useTimeseriesData, useTokensTimeseriesData, useCostTimeseriesData } from './dashboard/useTraceMetrics';
import { durationString, isRootSpan, getDurationMs, prettyNumber } from '../utils/span-utils';
import { CHART_HEIGHT, CHART_WIDTH } from './dashboard/chart-constants';
import { FEEDBACK_ICONS } from '../utils/feedback-review';
import DashboardStrip from './DashboardStrip';
import WordcloudCard from './dashboard/WordcloudCard';

interface TracesListDashboardProps {
  spans: Span[];
  feedbackMap: Map<string, { type: 'positive' | 'negative' | 'neutral'; comment?: string }>;
}

const TracesListDashboard: React.FC<TracesListDashboardProps> = ({ spans, feedbackMap }) => {
  const [viewMode, setViewMode] = useState<ViewMode>('histogram');
  const metrics = useTraceMetrics(spans, feedbackMap);
  const durationHistogramData = useHistogramData(spans);
  const tokensHistogramData = useTokensHistogramData(spans);
  const costHistogramData = useCostHistogramData(spans);
  const durationTimeseriesData = useTimeseriesData(spans, feedbackMap);
  const tokensTimeseriesData = useTokensTimeseriesData(spans, feedbackMap);
  const costTimeseriesData = useCostTimeseriesData(spans, feedbackMap);

  return (
    <div className="mb-4">
      <DashboardStrip>
        <MetricCard 
          label="Duration" 
          value={
            (() => {
              const rootSpans = spans.filter(s => isRootSpan(s));
              const durations = rootSpans.map(s => getDurationMs(s)).filter((d): d is number => d !== null && d > 0 && d >= 50); // Ignore traces with duration < 50ms
              const maxDuration = durations.length > 0 ? Math.max(...durations) : 0;
              return (
                <div>
                  <div>Avg: {durationString(metrics.avgDuration) || 'N/A'}</div>
                  <div className="mt-1">Max: {durationString(maxDuration) || 'N/A'}</div>
                </div>
              );
            })()
          } 
        />
        <MetricCard 
          label="Tokens" 
          value={
            <div>
              <div>Avg: {prettyNumber(metrics.tokens.avg)}</div>
              <div className="mt-1">Max: {prettyNumber(metrics.tokens.max)}</div>
              <div className="mt-1">Total: {prettyNumber(metrics.tokens.total)}</div>
            </div>
          } 
        />
        <MetricCard 
          label="Cost"
          value={
            <div>
              <div>Avg: ${prettyNumber(metrics.cost.avg)}</div>
              <div className="mt-1">Max: ${prettyNumber(metrics.cost.max)}</div>
              <div className="mt-1">Total: ${prettyNumber(metrics.cost.total)}</div>
            </div>
          } 
        />
        <MetricCard 
          label="Feedback" 
          value={
            <div>
              <div className="text-success"><FEEDBACK_ICONS.positive alt="Positive" /> {prettyNumber(metrics.positiveFeedback)}</div>
              <div className="text-danger mt-1"><FEEDBACK_ICONS.negative alt="Negative" /> {prettyNumber(metrics.negativeFeedback)}</div>
              <div className="mt-1">Total: {prettyNumber(metrics.positiveFeedback + metrics.negativeFeedback)}</div>
            </div>
          } 
        />
      </DashboardStrip>

      <Card className="mt-3">
        <CardHeader className="d-flex justify-content-between align-items-center">
          <h5 className="mb-0">Metrics Visualization</h5>
          <ViewModeToggle viewMode={viewMode} onViewModeChange={setViewMode} />
        </CardHeader>
        <CardBody>
          <DashboardStrip className="">
            <div>
              <h6 className="text-center mb-3">Duration</h6>
              {viewMode === 'histogram' ? (
                <HistogramChart data={durationHistogramData} width={CHART_WIDTH} height={CHART_HEIGHT} />
              ) : (
                <TimeseriesChart data={durationTimeseriesData} width={CHART_WIDTH} height={CHART_HEIGHT} />
              )}
            </div>
            <div>
              <h6 className="text-center mb-3">Tokens</h6>
              {viewMode === 'histogram' ? (
                <TokensHistogramChart data={tokensHistogramData} width={CHART_WIDTH} height={CHART_HEIGHT} />
              ) : (
                <TokensTimeseriesChart data={tokensTimeseriesData} width={CHART_WIDTH} height={CHART_HEIGHT} />
              )}
            </div>
            <div>
              <h6 className="text-center mb-3">Cost</h6>
              {viewMode === 'histogram' ? (
                <CostHistogramChart data={costHistogramData} width={CHART_WIDTH} height={CHART_HEIGHT} />
              ) : (
                <CostTimeseriesChart data={costTimeseriesData} width={CHART_WIDTH} height={CHART_HEIGHT} />
              )}
            </div>
          </DashboardStrip>
        </CardBody>
      </Card>

      {/* <WordcloudCard spans={spans} /> */}
    </div>
  );
};

export default TracesListDashboard;

