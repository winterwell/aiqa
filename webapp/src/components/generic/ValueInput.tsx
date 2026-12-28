import React, { useState } from 'react';
import { FormGroup, Input, Label } from 'reactstrap';
import { fromEditText, toEditText } from '../../utils/edit-text';

interface ValueInputProps {
  id: string;
  label: string;
  /** The starting value: text, or anything which can be JSON */
  initialValue: any;
  /** Gets undefined if blank */
  onChange: (value: any) => void;
  rows?: number;
  help?: string;
}

/** Text area for any value. Lists and objects are edited as JSON. */
export default function ValueInput({ id, label, initialValue, onChange, rows = 4, help }: ValueInputProps) {
  const [original] = useState(initialValue);
  const [text, setText] = useState(() => toEditText(initialValue));
  const wasJson = original !== null && typeof original === 'object';
  const isBrokenJson = wasJson && typeof fromEditText(text, original) === 'string';

  return (
    <FormGroup>
      <Label for={id}>{label}</Label>
      <Input
        type="textarea"
        id={id}
        rows={rows}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(fromEditText(e.target.value, original));
        }}
        style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}
      />
      {isBrokenJson && <small className="text-danger">This is not valid JSON, so it will be saved as text.</small>}
      {help && <small className="text-muted d-block">{help}</small>}
    </FormGroup>
  );
}
