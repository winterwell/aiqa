/**
 * "Add to Dataset" for a span: pick a dataset, then check and edit the example before saving it.
 * Feedback on the span is used to fill in the form.
 */
import React, { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, FormGroup, Input, Label, Modal, ModalBody, ModalFooter, ModalHeader } from 'reactstrap';
import { createDataset, createExample } from '../api';
import { Span } from '../common/types';
import type Dataset from '../common/types/Dataset';
import Metric, { isExampleSpecificMetric } from '../common/types/Metric';
import { DEFAULT_DATASET_METRICS } from '../common/defaultSystemMetrics';
import { getMetricOverrides } from '../common/example-metrics';
import { asArray, is } from '../common/utils/miscutils';
import { ExampleDraft, fillMetricsFromCorrection, getExampleDraft } from '../utils/example-draft';
import { useToast } from '../utils/toast';
import LinesInput from './generic/LinesInput';
import ValueInput from './generic/ValueInput';

const NEW_DATASET: Partial<Dataset> = { name: 'Dataset 1', metrics: DEFAULT_DATASET_METRICS };

interface AddToDatasetProps {
  span: Span;
  /** all the spans in the trace, to find feedback */
  traceSpans: Span[];
  organisationId: string;
  datasets: Dataset[];
}

export default function AddToDataset({ span, traceSpans, organisationId, datasets }: AddToDatasetProps) {
  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);

  const dataset = datasets.length === 0 ? NEW_DATASET
    : datasets.length === 1 ? datasets[0]
    : datasets.find(d => d.id === selectedDatasetId);

  return (
    <div className="my-3 p-2 bg-white border rounded">
      <div className="d-flex gap-2 align-items-center">
        {datasets.length > 1 && (
          <Input
            type="select"
            aria-label="Dataset"
            value={selectedDatasetId}
            onChange={(e) => setSelectedDatasetId(e.target.value)}
          >
            <option value="">Select a dataset...</option>
            {datasets.map(d => <option key={d.id} value={d.id}>{d.name || d.id}</option>)}
          </Input>
        )}
        <Button color="primary" className="text-nowrap" disabled={!dataset} onClick={() => setIsOpen(true)}>
          {datasets.length === 0 ? 'Add to a New Dataset' : datasets.length === 1 ? `Add to Dataset: ${datasets[0].name || datasets[0].id}` : 'Add to Dataset'}
        </Button>
      </div>
      {dataset && (
        <Modal isOpen={isOpen} toggle={close} size="lg">
          <ModalHeader toggle={close}>Add to Dataset: {dataset.name || dataset.id}</ModalHeader>
          <ExampleForm span={span} traceSpans={traceSpans} organisationId={organisationId} dataset={dataset} onClose={close} />
        </Modal>
      )}
    </div>
  );
}

function ExampleForm({ span, traceSpans, organisationId, dataset, onClose }: {
  span: Span;
  traceSpans: Span[];
  organisationId: string;
  /** without an id if it is still to be created */
  dataset: Partial<Dataset>;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const datasetMetrics = asArray(dataset.metrics) as Metric[];

  // The form starts from this, and does not change under the user if the trace is reloaded
  const [draft, setDraft] = useState<ExampleDraft>(() => getExampleDraft(span, traceSpans));
  const [metrics, setMetrics] = useState<Metric[]>(() =>
    fillMetricsFromCorrection(datasetMetrics.filter(isExampleSpecificMetric), draft.correction));
  const generalMetrics = useMemo(() => datasetMetrics.filter(m => !isExampleSpecificMetric(m)), [dataset.metrics]);

  const setOutput = (key: 'good' | 'bad', value: any) => setDraft(d => ({ ...d, outputs: { ...d.outputs, [key]: value } }));
  const editMetric = (id: string, changes: Partial<Metric>) =>
    setMetrics(list => list.map(m => m.id === id ? { ...m, ...changes } : m));

  const saveMutation = useMutation({
    mutationFn: async () => {
      const datasetId = dataset.id || (await createDataset({ organisation: organisationId, name: dataset.name! })).id;
      const { correction, ...example } = draft;
      return createExample({
        organisationId,
        datasetId,
        example: {
          ...example,
          metrics: metrics.map(m => getMetricOverrides(m, datasetMetrics.find(dm => dm.id === m.id))).filter(is),
        },
      });
    },
    onSuccess: () => {
      showToast('Added to dataset', 'success');
      onClose();
    },
    onError: (error: Error) => showToast(`Failed to add to dataset: ${error.message}`, 'error'),
    // even on error, as the dataset may have been created
    onSettled: () => {
      for (const queryKey of [['examples'], ['table-data'], ['datasets', organisationId]]) {
        queryClient.invalidateQueries({ queryKey });
      }
    },
  });

  return (
    <>
      <ModalBody>
        {draft.correction?.explanation && <p><strong>Feedback:</strong> {draft.correction.explanation}</p>}
        <ValueInput id="example-input" label="Input *" initialValue={draft.input} rows={6} onChange={input => setDraft(d => ({ ...d, input }))} />
        <ValueInput id="example-good" label="Good output" initialValue={draft.outputs?.good} onChange={v => setOutput('good', v)}
          help="Optional. For the LLM judge: the output should be like this." />
        <ValueInput id="example-bad" label="Bad output" initialValue={draft.outputs?.bad} onChange={v => setOutput('bad', v)}
          help="Optional. For the LLM judge: the output should avoid being like this." />
        {metrics.length > 0 && <h6>Checks for this example (blank ones are skipped)</h6>}
        {metrics.map(metric => <SpecificMetricInput key={metric.id} metric={metric} onChange={changes => editMetric(metric.id, changes)} />)}
        {generalMetrics.length > 0 && (
          <small className="text-muted">Also runs: {generalMetrics.map(m => m.name || m.id).join(', ')}</small>
        )}
      </ModalBody>
      <ModalFooter>
        <Button color="secondary" onClick={onClose}>Cancel</Button>
        <Button color="primary" onClick={() => saveMutation.mutate()} disabled={!is(draft.input) || saveMutation.isPending}>
          {saveMutation.isPending ? 'Adding...' : 'Add Example'}
        </Button>
      </ModalFooter>
    </>
  );
}

/** Edit the part of a metric which an example sets */
function SpecificMetricInput({ metric, onChange }: { metric: Metric; onChange: (changes: Partial<Metric>) => void }) {
  const id = `metric-${metric.id}`;
  const name = metric.name || metric.id;
  switch (metric.type) {
    case 'contains':
    case 'not_contains':
      return <LinesInput id={id} label={metric.field ? `${name} (in ${metric.field})` : name} initialValue={metric.value}
        onChange={value => onChange({ value })} help={metric.description} />;
    case 'llm':
    case 'javascript': {
      const prop = metric.type === 'llm' ? 'promptCriteria' : 'code';
      return (
        <FormGroup>
          <Label for={id}>{name}</Label>
          <Input type="textarea" id={id} rows={2} value={metric[prop] || ''} onChange={e => onChange({ [prop]: e.target.value })}
            placeholder={metric.type === 'llm' ? 'Optional criteria, e.g. what was wrong' : 'JavaScript code'} />
          {metric.description && <small className="text-muted">{metric.description}</small>}
        </FormGroup>
      );
    }
    default:
      return null; // nothing to set
  }
}
