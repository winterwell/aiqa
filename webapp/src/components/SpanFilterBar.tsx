/** Filter and sort controls for the span tree on the trace details page. */
import React from 'react';
import { Button, ButtonGroup, Input, InputGroup } from 'reactstrap';
import { ChatsIcon, ListNumbersIcon, TimerIcon, WarningIcon } from '@phosphor-icons/react';
import type { SpanFilter } from '../utils/span-filter';

interface SpanFilterBarProps {
  filter: SpanFilter;
  onChange: (change: Partial<SpanFilter>) => void;
}

function IconToggle({ label, active, onClick, children }: { label: string; active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button size="sm" color="primary" outline={!active} title={label} aria-label={label} aria-pressed={active} onClick={onClick}>
      {children}
    </Button>
  );
}

export default function SpanFilterBar({ filter, onChange }: SpanFilterBarProps) {
  return (
    <div className="d-flex flex-wrap gap-2 mb-2">
      <InputGroup size="sm" style={{ flex: '1 1 220px', width: 'auto' }}>
        <Input
          type="select"
          aria-label="Filter by"
          value={filter.field}
          onChange={(e) => onChange({ field: e.target.value as SpanFilter['field'] })}
          style={{ flex: '0 0 auto', width: 'auto' }}
        >
          <option value="name">Span name</option>
          <option value="all">All values</option>
        </Input>
        <Input
          type="text"
          aria-label="Filter text"
          placeholder="Filter..."
          value={filter.text}
          onChange={(e) => onChange({ text: e.target.value })}
        />
      </InputGroup>
      <ButtonGroup size="sm" aria-label="Show only">
        <IconToggle label="Only errors" active={filter.errors} onClick={() => onChange({ errors: !filter.errors })}>
          <WarningIcon size={16} />
        </IconToggle>
        <IconToggle label="Only feedback" active={filter.feedback} onClick={() => onChange({ feedback: !filter.feedback })}>
          <ChatsIcon size={16} />
        </IconToggle>
      </ButtonGroup>
      <ButtonGroup size="sm" aria-label="Sort">
        <IconToggle label="Sort by order" active={filter.sort === 'order'} onClick={() => onChange({ sort: 'order' })}>
          <ListNumbersIcon size={16} />
        </IconToggle>
        <IconToggle label="Sort by duration, longest first" active={filter.sort === 'duration'} onClick={() => onChange({ sort: 'duration' })}>
          <TimerIcon size={16} />
        </IconToggle>
      </ButtonGroup>
    </div>
  );
}
