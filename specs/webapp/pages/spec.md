# Webapp pages

## Overview

Pages in the AIQA webapp. Most are steps in the onboarding flow shown in the left nav, in order:

- the step list is `STEP_FLOW` in [stepProgress.ts](../../../webapp/src/utils/stepProgress.ts)
- each step is ticked when its completion check passes (`useStepCompletion`)
- progress shows as done/total in [LeftNav.tsx](../../../webapp/src/pages/LeftNav.tsx)

Page specs:

- [mcp-setup](./mcp-setup/spec.md) - connect a coding agent to the AIQA MCP server
- [trace-details](./trace-details/spec.md) - one trace, with its span tree and filter/sort bar

## Status

## Relevant links

## Examples

## Out of scope

## Decision history
