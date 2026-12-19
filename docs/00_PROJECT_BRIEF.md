# OrbitDesk — Project Brief

## One-line description

OrbitDesk is a multi-tenant SaaS workspace where organizations manage projects, tasks, and internal knowledge, then use a permission-aware AI assistant to search that knowledge and perform approved business actions.

## Target users

- Small and medium-sized teams
- Project and operations managers
- Team members who need answers from internal documentation
- Organization administrators who manage access, usage, and billing

## Core value proposition

Users should be able to ask questions about their organization's workspace and documents, receive answers grounded in retrieved sources, and ask the assistant to perform permitted actions such as creating tasks or generating summaries.

## Portfolio signals

This project should demonstrate:

- SaaS product thinking and end-to-end feature ownership
- Multi-tenant data isolation
- Authentication, RBAC, and secure API design
- Subscription lifecycle and webhook reliability
- RAG ingestion, retrieval, citations, and evaluation
- Tool-calling agents and MCP integration
- Human approval for consequential actions
- AI observability, cost controls, and testing

## MVP boundary

Build these first:

1. Organization registration and membership
2. Login and session management
3. Tenant-scoped projects and tasks
4. Document upload and ingestion
5. RAG-based question answering with citations
6. A small set of permission-aware assistant tools
7. Usage metering and plan limits
8. Basic subscription state management
9. Audit logs and operational dashboard

Defer advanced workflow automation, complex analytics, marketplace integrations, and sophisticated billing proration until the MVP is reliable.

## Non-goals

- Training a foundation model
- Building a general-purpose autonomous agent
- Guaranteeing that generated answers are always correct
- Replacing human approval for sensitive actions
- Supporting every file type or payment provider in the first release


## Product & Architecture Alignment (2026-12-17)

OrbitDesk is positioned as an **integration-first AI business workflow intelligence platform** ("Ask once. Understand everything. Execute approved actions across your business tools").

- **Primary differentiation**: Cross-platform organizational context (Jira first, followed progressively by Slack and Google Drive), permission-aware retrieval, evidence-backed AI summaries, MCP-based controlled tool execution, explicit human approval before external writes, durable multi-step workflow recovery, and full auditability.
- **MVP vertical slice**: Connect Jira -> retrieve unresolved high-priority issues -> analyze recurring problems -> generate evidence-backed summary -> propose follow-up Jira tasks -> present for human approval -> execute approved actions idempotently -> record audit trail.
