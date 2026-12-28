import React, { useState, useEffect } from 'react';
import { Modal, ModalHeader, ModalBody, ModalFooter, Form, FormGroup, Button, Label, Input } from 'reactstrap';
import { useQuery } from '@tanstack/react-query';
import Metric from '../common/types/Metric';
import PropInput from './generic/PropInput';
import {useRerender} from 'rerenderer';
import LinesInput from './generic/LinesInput';
import { listModels } from '../api';
import Model from '../common/types/Model';
import Example from '../common/types/Example';

interface MetricModalProps {
  isOpen: boolean;
  toggle: () => void;
  onSave: (metric: Partial<Metric>) => void;
  initialMetric?: Partial<Metric>;
  isEditing: boolean;
  organisationId?: string;
  example?: Example;
}

const MetricModal: React.FC<MetricModalProps> = ({
  isOpen,
  toggle,
  onSave,
  initialMetric,
  isEditing,
  organisationId,
  example,
}) => {
  const [metric, setMetric] = useState<Partial<Metric>>({});
  const [showAdvanced, setShowAdvanced] = useState<boolean>(!example);
  const {rerender} = useRerender();

  // Fetch models for this organisation
  const { data: models, isLoading: modelsLoading } = useQuery({
    queryKey: ['models', organisationId],
    queryFn: () => listModels(organisationId!),
    enabled: !!organisationId && isOpen,
  });

  // Reset metric state when modal opens or initialMetric changes
  useEffect(() => {
    // copy, as the inputs edit it in place. Blank when closed, so a cancelled edit does not show on re-opening.
    setMetric(isOpen && initialMetric ? structuredClone(initialMetric) : {});
    if (isOpen) {
      setShowAdvanced(!example);
    }
  }, [isOpen, initialMetric, example]);

  const handleTypeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const type = e.target.value as Metric['type'];
    metric.type = type;
    metric.unit = 'fraction';
    rerender();
  };

  const handleModelChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const modelId = e.target.value;
    if (!metric.parameters) {
      metric.parameters = {};
    }
    if (modelId === '') {
      // Blank option - remove model parameter
      delete metric.parameters.model;
      delete metric.parameters.modelId;
    } else {
      metric.parameters.model = modelId;
    }
    rerender();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!metric.type || !metric.id) {
      return; // Basic validation - type and id are required
    }
    onSave(metric);
  };

  const isContains = metric.type === 'contains' || metric.type === 'not_contains';
  const fullControls = !example || showAdvanced;

  return (
    <Modal isOpen={isOpen} toggle={toggle}>
      <ModalHeader toggle={toggle}>
        {isEditing ? 'Edit Metric' : 'Add Metric'}
      </ModalHeader>
      <Form onSubmit={handleSubmit}>
        <ModalBody>
          {example && (
            <>
              <p className="text-muted small">
                Set example-specific criteria below. 
                Dataset-level metric settings are inherited.
              </p>
              <FormGroup check className="mb-3">
                <Label check>
                  <Input
                    type="checkbox"
                    checked={showAdvanced}
                    onChange={(e) => setShowAdvanced(e.target.checked)}
                  />{' '}
                  Show all controls (override dataset-level settings for this example)
                </Label>
              </FormGroup>
            </>
          )}

          {fullControls && (
            <>
              <FormGroup>
                <PropInput
                  item={metric}
                  prop="name"
                  type="text"
                  placeholder="e.g., Latency"
                  onChange={rerender}
                  readOnly={!!example}
                />
                <PropInput 
                  item={metric} 
                  prop="id" 
                  type="text" 
                  placeholder="e.g., latency (this can be short and human-readable)" 
                  onChange={rerender} 
                  readOnly={!!example}
                />
              </FormGroup>
              <FormGroup>
                <PropInput
                  label="Type"
                  required
                  item={metric}
                  prop="type"
                  type="select"
                  options={['llm', 'contains', 'not_contains', 'javascript', 'number']}
                  onChange={handleTypeChange}
                  readOnly={!!example}
                />
              </FormGroup>
              <FormGroup>
                <PropInput
                  label="Specific (the criteria are set per-example)"
                  item={metric}
                  prop="specific"
                  type="checkbox"
                  onChange={rerender}
                  readOnly={!!example}
                />
              </FormGroup>
            </>
          )}
          {metric.type === 'llm' && (
            <>
              {(!metric.specific || example) && <FormGroup>
                <PropInput
                  label="Prompt Criteria"
                  required
                  item={metric}
                  prop="promptCriteria"
                  type="textarea"
                  rows={12}
                  placeholder="Enter the prompt for LLM evaluation"
                  onChange={rerender}
                />
              </FormGroup>}
              {metric.specific && !example && <p>The criteria should be set per-example.</p>}
              {fullControls && (
                <FormGroup>
                  <Label>
                    Model {metric.parameters?.model && <span>*</span>}
                  </Label>
                  <Input
                    type="select"
                    value={metric.parameters?.model || metric.parameters?.modelId || ''}
                    onChange={handleModelChange}
                  >
                    <option value="">Blank (local api-key or code)</option>
                    {modelsLoading ? (
                      <option disabled>Loading models...</option>
                    ) : (
                      models?.map((model: Model) => (
                        <option key={model.id} value={model.id}>
                          {model.name} {model.version ? `(${model.version})` : ''} - {model.provider}
                        </option>
                      ))
                    )}
                  </Input>
                </FormGroup>
              )}
              </>/* end: if llm */
          )}
          {isContains && (metric.specific && !example
            ? <p>The values should be set per-example.</p>
            : <LinesInput
                id="metric-value"
                label={metric.type === 'contains' ? 'The output must contain' : 'The output must not contain'}
                initialValue={metric.value}
                onChange={(value) => { metric.value = value; rerender(); }}
              />
          )}
          {fullControls && (
            <>
              {isContains && (
                <FormGroup>
                  <PropInput
                    label="Field"
                    item={metric}
                    prop="field"
                    type="text"
                    placeholder="e.g. tags, or analysis.tags. Blank = the whole output"
                    onChange={rerender}
                  />
                </FormGroup>
              )}
              {metric.type === 'javascript' && (
                <FormGroup>
                  <PropInput
                    label="Code"
                    required
                    item={metric}
                    prop="code"
                    type="textarea"
                    rows={5}
                    placeholder="Enter JavaScript code for evaluation"
                    onChange={rerender}
                  />
                </FormGroup>
              )}
              <FormGroup>
                <PropInput
                  label="Unit"
                  item={metric}
                  prop="unit"
                  type="text"
                  placeholder="e.g., ms, USD, tokens, fraction"
                  onChange={rerender}
                  readOnly={!!example}
                />
              </FormGroup>
              <FormGroup>
                <PropInput
                  label="Description"
                  item={metric}
                  prop="description"
                  type="text"
                  placeholder="Optional description"
                  onChange={rerender}
                  readOnly={!!example}
                />
              </FormGroup>
            </>
          )}
        </ModalBody>
        <ModalFooter>
          <Button color="secondary" onClick={toggle} type="button">
            Cancel
          </Button>
          <Button color="primary" type="submit">
            {isEditing ? 'Save Changes' : 'Add Metric'}
          </Button>
        </ModalFooter>
      </Form>
    </Modal>
  );
};

export default MetricModal;

/** Create a new listMetrics by adding or editing a metric */
export function addOrEditMetric(metric, listMetrics): Metric[] {
  // check if metric is already in listMetrics
  let newListMetrics = [...listMetrics];
  const index = listMetrics.findIndex(m => m.id === metric.id);
  if (index !== -1) {
    newListMetrics[index] = metric;
  } else {
    newListMetrics.push(metric);
  }
  return newListMetrics;
}

/** Create a new listMetrics by deleting a metric */
export function deleteMetric(metric: Metric, listMetrics: Metric[]): Metric[] {
  return listMetrics.filter((m) => m.id !== metric.id);
}