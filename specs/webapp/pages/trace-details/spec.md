# Trace details page

## Overview

Shows one trace (or conversation): a tree of spans on the left, and the selected span on the right.

## Span filter/sort bar

Sits above the span tree.

- Text filter, with a dropdown for where to look: "Span name" (default) or "All values" (any value in the span, e.g. input, output, attributes, IDs)
- Icon buttons to show only errors, or only feedback. With both on, spans with either are shown. These combine with the text filter.
- Icon buttons to sort by order (start time, default) or duration (longest first). Sorting is among siblings, so the tree structure is kept.

Matching spans are shown with their ancestors, and the tree opens to reveal them.

An error means the span's own error, not one passed up from a child span.

Code: [span-filter.ts](../../../../webapp/src/utils/span-filter.ts), [SpanFilterBar.tsx](../../../../webapp/src/components/SpanFilterBar.tsx)

## Turn story

For an agent turn (a span with thoughts, tool calls or messages below it), the right column has two tabs: "Turn" (default) and "Span".

The Turn tab reads like a transcript:

- What was asked, then the final answer
- Stats: total time, tool calls, errors, time split into thinking, tools and other, tokens and cost
- One line per step, in time order. A tool call and its result are one step. Sub-agent steps are indented
- Gaps of 2s or more between steps are shown
- Click a step to expand it in place, with a link to its span details
- Thinking can be hidden

Step types come from gen_ai.* attributes, not span names, so it works for any agent.

Code: [turn-story.ts](../../../../webapp/src/utils/turn-story.ts), [TurnStoryView.tsx](../../../../webapp/src/components/TurnStoryView.tsx)

## Span tree rows

Each row shows the name, a preview and the duration. For an agent turn the preview is its final answer.
