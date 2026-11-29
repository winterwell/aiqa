# MCP Setup - build plan

1. todo - Server: add `mcpUsed` to the Organisation type and DB table (migration in createTables), default false.
2. todo - MCP server: send the `X-AIQA-Client: mcp` marker header on every request to server-aiqa.
3. todo - Server: after successful authentication, if the marker is present and the resolved organisation has `mcpUsed` false, set it true (cheap check; no write when already set).
4. todo - Webapp: add `mcp-setup` to `STEP_FLOW` after `api-key`; update `nextPath`s and `getCurrentStepId`; completion = `organisation.mcpUsed`.
5. todo - Webapp: McpSetupPage with URL, OAuth and API key options, tabs for Claude Code / Cursor / Generic, and a "try it" prompt. Route `/organisation/:id/mcp-setup`.
