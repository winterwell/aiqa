/**
 * View and edit an example's target outputs: what a good and a bad output look like.
 */
import React, { useState } from 'react';
import { Button, Card, CardBody, CardHeader } from 'reactstrap';
import type { Example } from '../common/types';
import { is } from '../common/utils/miscutils';
import JsonObjectViewer from './generic/JsonObjectViewer';
import TextWithStructureViewer from './generic/TextWithStructureViewer';
import ValueInput from './generic/ValueInput';

type Outputs = NonNullable<Example['outputs']>;

const TARGETS: { key: keyof Outputs; label: string }[] = [
  { key: 'good', label: 'Good output' },
  { key: 'bad', label: 'Bad output' },
];

export default function ExampleTargetsCard({ outputs, onUpdate }: { outputs?: Outputs; onUpdate: (outputs: Outputs) => void }) {
  /** The edited copy, or null if not editing */
  const [draft, setDraft] = useState<Outputs | null>(null);

  const save = () => {
    onUpdate({ good: draft?.good ?? null, bad: draft?.bad ?? null });
    setDraft(null);
  };

  return (
    <Card className="mb-3">
      <CardHeader className="d-flex justify-content-between align-items-center">
        <h5 className="mb-0">Target Outputs</h5>
        {!draft && <Button color="primary" size="sm" onClick={() => setDraft({ ...outputs })}>Edit</Button>}
      </CardHeader>
      <CardBody>
        <p className="text-muted small">Optional. The LLM judge checks that the output is like the good one, and avoids being like the bad one.</p>
        {draft ? (
          <>
            {TARGETS.map(({ key, label }) => (
              <ValueInput key={key} id={`target-${key}`} label={label} initialValue={outputs?.[key]}
                onChange={value => setDraft(d => ({ ...d, [key]: value }))} />
            ))}
            <div className="d-flex gap-2">
              <Button color="success" size="sm" onClick={save}>Save</Button>
              <Button color="secondary" size="sm" onClick={() => setDraft(null)}>Cancel</Button>
            </div>
          </>
        ) : TARGETS.map(({ key, label }) => (
          <div key={key} className="mb-2">
            <strong>{label}:</strong>{' '}
            <TargetValue value={outputs?.[key]} />
          </div>
        ))}
      </CardBody>
    </Card>
  );
}

function TargetValue({ value }: { value: any }) {
  if (!is(value)) return <span className="text-muted">None</span>;
  if (typeof value === 'object') return <JsonObjectViewer json={value} textComponent={TextWithStructureViewer} />;
  return <TextWithStructureViewer text={String(value)} />;
}
