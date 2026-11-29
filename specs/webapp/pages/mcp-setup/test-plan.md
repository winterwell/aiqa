# MCP Setup - test plan

- Server unit: a request with the marker sets `mcpUsed` on its org; without the marker it does not; an already-true flag causes no write.
- Server unit: the flag is set for both API key and OAuth (JWT) callers.
- MCP unit: client requests include the marker header.
- Webapp: step appears 3rd, after API Key; is unticked for a new org and ticked when `mcpUsed` is true.
- Manual: connect Claude Code with each snippet (OAuth and API key), run `list_organisations`, reload the webapp, and check the step is ticked.
