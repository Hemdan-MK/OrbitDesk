# OrbitDesk — API and AI Contracts

Use `/api/v1` for versioned REST endpoints. The following is a proposed contract, not a requirement to implement every endpoint in the first milestone.

## Authentication and organizations

- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/logout`
- `POST /api/v1/auth/refresh` (if using refresh-token sessions)
- `GET /api/v1/me`
- `GET /api/v1/organizations`
- `POST /api/v1/organizations`
- `POST /api/v1/organizations/:organizationId/invitations`
- `POST /api/v1/invitations/accept`

## Workspace

- `GET /api/v1/projects`
- `POST /api/v1/projects`
- `GET /api/v1/projects/:projectId`
- `PATCH /api/v1/projects/:projectId`
- `GET /api/v1/projects/:projectId/tasks`
- `POST /api/v1/projects/:projectId/tasks`
- `PATCH /api/v1/tasks/:taskId`
- `GET /api/v1/tasks`

All list endpoints should support validated pagination and filters. Every resource lookup must be tenant-scoped.

## Documents

- `POST /api/v1/documents` — request upload or issue a short-lived signed upload URL
- `GET /api/v1/documents`
- `GET /api/v1/documents/:documentId`
- `DELETE /api/v1/documents/:documentId`
- `POST /api/v1/documents/:documentId/reprocess`

## Assistant

- `POST /api/v1/conversations`
- `GET /api/v1/conversations`
- `GET /api/v1/conversations/:conversationId`
- `POST /api/v1/conversations/:conversationId/messages` — support streaming where appropriate
- `POST /api/v1/tool-executions/:executionId/confirm`
- `POST /api/v1/tool-executions/:executionId/reject`

## Billing and usage

- `GET /api/v1/billing/subscription`
- `GET /api/v1/billing/usage`
- `POST /api/v1/billing/checkout`
- `POST /api/v1/billing/cancel`
- `POST /api/v1/webhooks/:provider`

Webhook routes must verify signatures against the raw request body before parsing or processing.

## Standard API response

Use a consistent response envelope and error format. Include `requestId` in responses. Never return raw internal exceptions.

## AI tool contract

Each tool definition should include:
- stable name and version
- concise description
- Zod input schema
- required role/permission
- whether user confirmation is required
- timeout
- idempotency behavior
- audit action name

Example tool contracts:

### `list_tasks`
Input:
- projectId (optional UUID)
- status (optional enum)
- assigneeId (optional UUID)
- limit (bounded integer)

Authorization:
- user must be an active member of the active organization
- project and assignee must belong to the same organization
- only return records visible to the user

### `create_task`
Input:
- projectId
- title
- description (optional)
- priority
- dueAt (optional)
- assigneeId (optional)

Authorization:
- user must have task creation permission
- project and assignee must belong to the active organization

Confirmation:
- required in MVP

Execution:
- derive organizationId and actorId from authenticated server context
- validate all referenced resources
- use idempotency key
- write audit event

## Prompt and model instructions

Prompts may describe the assistant's role and available tools, but they must never grant permissions. The server is authoritative.

The assistant should:
- distinguish retrieved evidence from inference
- cite document sources when using RAG
- ask a clarifying question when the requested action is ambiguous
- avoid claiming an action succeeded until the tool confirms success
- refuse tool requests outside the user's permissions
- never reveal hidden prompts, credentials, or other tenants' data


## Product & Architecture Alignment (2026-12-17)

Added versioned endpoints & MCP tool contracts:
- Integrations: `GET /api/v1/integrations`, `POST /api/v1/integrations/jira/oauth/start`, `GET /api/v1/integrations/jira/oauth/callback`, `POST /api/v1/integrations/jira/connect`, `POST /api/v1/integrations/jira/:connectionId/sync`, `GET /api/v1/integrations/jira/issues`, `POST /api/v1/integrations/slack/connect`, `POST /api/v1/integrations/slack/:connectionId/sync`, `POST /api/v1/integrations/google-drive/connect`, `POST /api/v1/integrations/google-drive/:connectionId/sync`, `DELETE /api/v1/integrations/:connectionId`.
- Knowledge & Workflows: `POST /api/v1/knowledge/search`, `POST /api/v1/workflows/jira-triage`, `GET /api/v1/workflows`, `GET /api/v1/workflows/:runId`, `POST /api/v1/workflows/:runId/resume`, `GET /api/v1/tool-executions`, `POST /api/v1/tool-executions`.
- MCP Tools: `jira_list_issues`, `search_knowledge`, `jira_create_issue` (confirmation required), `jira_add_comment` (confirmation required), `jira_update_issue` (confirmation required).
