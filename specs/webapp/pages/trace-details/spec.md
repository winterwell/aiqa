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
