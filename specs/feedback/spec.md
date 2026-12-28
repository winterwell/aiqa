# Feedback

It should be easy for end-users (or guardrail or analytics systems) to provide feedback on a trace, 
which gets added to the trace,
which is easy to convert into Dataset Examples,
which capture the inputs for replay, 
and the outputs from the original trace for use as a good/bad target (though these may be edited).

## OTel alignment

OTel has no user-feedback convention (as of Nov 2026). The nearest match is the GenAI `gen_ai.evaluation.result` event.

- URL: https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-events.md (GenAI conventions moved here from the core semconv repo in v1.42.0)
- Status: Development, so names may change
- It is an event (a log record), not span attributes. It SHOULD be parented to the span being evaluated. If the span ID is not known, set `gen_ai.response.id` instead.
- It is written for automated evaluators. Human feedback is not mentioned, but it fits.

We use the OTel attribute names, but on a span rather than an event (events need an OTLP logs pipeline, which we do not have).

## Feedback span

Feedback is sent as a separate span in the same trace.

- Parent: the root span of the trace, if known. If not known, the client uses the constant parent span ID `ffffffffffffffff` meaning "unknown" (OTel needs a valid parent to keep the trace ID; all-zeros is invalid). The server then finds the root itself.
- Span name: `feedback`
- Attributes:
  - `gen_ai.evaluation.name` (required) - marks this as a feedback span. Default "user_feedback". Guardrails and evaluators use their own name.
  - `gen_ai.evaluation.score.value` (double) - usually 1 for thumbs-up, -1 for thumbs-down, 0 for neutral. Can be another scale, e.g. 1-10.
  - `gen_ai.evaluation.score.label` (low-cardinality string) - e.g. "positive", "negative", "neutral", "pass"
  - `gen_ai.evaluation.explanation` - free-text comment
  - `aiqa.feedback.contains`, `aiqa.feedback.not_contains` (string lists) - optional correction: what the output should / should not have had
  - `aiqa.feedback.field` - optional dot-path of the output field which the correction is about, e.g. "tags". Blank means the whole output.
  - `input`, `output` - optional copy of what the feedback is about. This lets a client send test data only when a user gives feedback, rather than on every span. If not set, the parent span is used.
- No backwards compatibility: the old `feedback.*` and `aiqa.span_type` attributes are not supported.

Client libraries (aiqa-client-js, aiqa-client-python) provide `submitFeedback` / `submit_feedback` which build this span.

## Storage: copy to the root span

On ingest, the server copies a feedback summary onto the root span of the trace, in the top-level `feedback` field:

- `name`, `value`, `label`, `explanation` - from the feedback span
- `span` - the feedback span ID
- `time` - the feedback span start (epoch ms)

Rules:

- Latest feedback wins (by time).
- If there is an explanation but no value, the summary value is -1 (treated as negative). The feedback span itself is not edited.
- Root lookup: the root is the span in the trace with no parent (`parent:unset`), excluding feedback spans.
- Spans can arrive in any order: if the root arrives after the feedback, the stored feedback is applied then.

This makes filtering and sorting cheap: the traces list reads `feedback` straight from root spans.

## UI

The AIQA UI should make it easy to see traces with feedbacks.

- Filter `feedback:positive` = `feedback.value:>0` on root spans. `feedback:negative` = `feedback.value:<0`.
- Thumbs-up / thumbs-down / neutral icon from the sign of the value. Comment shown on hover.

In creating an Example from a trace, the UI should make it easy to find and select the "correct" span for the Example - which might not always be the root span.

Review queue

- The traces list has a "To review" filter, for both positive and negative feedback: `(feedback.value:>0 OR feedback.value:<0) AND -tags:reviewed`. Opening a trace from there goes to the feedback span.
- A trace with feedback shows it at the top of the page, with "Mark reviewed" (sets the tag `reviewed` on the root span).

Add to Dataset

- The user checks and edits the example before it is saved: input, good output, bad output, and the dataset's example-specific metrics.
- Feedback fills in the form:
  - Negative: the output is the bad example. For a correction to a list, the good example is the corrected list.
  - Positive: the output is the good example.
  - `contains` / `not_contains` go in the metrics of that type. The explanation goes in the LLM judge criteria.
- One trace can give several examples, one per span.

## Metrics for examples

- A new dataset starts with: Must contain, Must not contain, LLM as Judge. All are example-specific, and the user can change them.
- An example stores the metric id plus only what it sets. The rest comes from the dataset's metric with that id.
- A metric which the example leaves blank is skipped: no score and no error.
- Contains checks are plain code. Lists match on a whole item, text on a substring. Case is ignored. A missing output or field is an error, not a pass.
- The LLM judge gets the good output, the bad output, and the criteria - whichever are set.
- System metrics (Duration, Token Count, Token Cost, Spans) are always tracked, and are not set per example.

## Future

- Allow several people to provide different feedback (the root summary keeps only the latest).
- Accept OTel `gen_ai.evaluation.result` log events, if customers need it.
