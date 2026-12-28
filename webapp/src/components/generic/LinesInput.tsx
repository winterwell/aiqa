import React, { useState } from 'react';
import { FormGroup, Input, Label } from 'reactstrap';
import { asArray } from '../../common/utils/miscutils';
import { toLines } from '../../utils/edit-text';

interface LinesInputProps {
  id: string;
  label: string;
  initialValue?: string | string[];
  onChange: (value: string[]) => void;
  help?: string;
}

/** Text area for a list of text values, one per line. */
export default function LinesInput({ id, label, initialValue, onChange, help }: LinesInputProps) {
  const [text, setText] = useState(() => asArray(initialValue).join('\n'));
  return (
    <FormGroup>
      <Label for={id}>{label}</Label>
      <Input
        type="textarea"
        id={id}
        rows={2}
        value={text}
        placeholder="One per line"
        onChange={(e) => {
          setText(e.target.value);
          onChange(toLines(e.target.value));
        }}
      />
      {help && <small className="text-muted">{help}</small>}
    </FormGroup>
  );
}
