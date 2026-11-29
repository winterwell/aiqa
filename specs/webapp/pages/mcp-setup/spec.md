# MCP Setup page

## Overview

A new onboarding step: connect your coding agent (Claude Code, Cursor, or other) to the AIQA MCP server, so the agent can query traces, datasets and experiments.

- Step 3 in the flow, after API Key and before Code Setup.
- Counts toward progress like the other steps.
- Ticked once any agent has used the MCP for this organisation (a simple boolean flag on the organisation).

## Status

draft

## Relevant links

- Step flow: [stepProgress.ts](../../../../webapp/src/utils/stepProgress.ts)
- Similar page: [CodeSetupPage.tsx](../../../../webapp/src/pages/CodeSetupPage.tsx)
- MCP server and connect docs: [mcp/README.md](../../../../mcp/README.md), [mcp/DEPLOYMENT.md](../../../../mcp/DEPLOYMENT.md)

## Examples

Page shows the MCP URL (`https://mcp-aiqa.winterwell.com/sse`) and two ways to connect:

- OAuth (easiest): give the agent the URL; it opens a browser login.
- API key (fallback): use the key from step 2.

Config snippets, one tab per agent:

- Claude Code: `claude mcp add --transport sse aiqa https://mcp-aiqa.winterwell.com/sse --header "Authorization: Bearer YOUR_API_KEY"`
- Cursor: the `mcpServers` block from the MCP README
- Generic: URL + `Authorization: Bearer <key>` header

Plus a "try it" prompt to paste into the agent, e.g. "List my AIQA organisations".

Completion:

- New org, no agent connected yet: step shows not done.
- User connects Claude Code and runs any aiqa tool for this org: on next load the step is ticked.

## Server side

- Organisation gets a boolean `mcpUsed` (default false).
- The MCP server marks its requests to server-aiqa (e.g. an `X-AIQA-Client: mcp` header).
- When an authenticated request with that marker resolves to an organisation whose `mcpUsed` is false, server-aiqa sets it to true. Once set, it is never unset.
- The webapp reads `mcpUsed` from the organisation for the step tick.

The marker is self-reported by the client. That is fine: the flag only drives an onboarding tick, never access.

## Out of scope

- Tracking which agent, which user, or when (just one boolean per organisation).
- Showing MCP usage stats.
- A "test connection" button in the webapp.
- Setup for agents other than Claude Code and Cursor (beyond the generic snippet).

## Decision history

- 2026-11-28: One boolean per organisation for MVP (KISS), not per-user or per-agent tracking.
