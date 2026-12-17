# Instructions for Codex and Claude Code — OrbitDesk

You are working in the OrbitDesk repository. Read all relevant files in `docs/` before implementing a feature.

## Working rules

1. First inspect the existing repository. Do not overwrite or reorganize working code without explaining why.
2. Read the relevant requirements, architecture, data model, API contracts, security, and testing documents.
3. Before coding, produce a short plan listing files/modules to change, migration impact, security implications, and tests.
4. Implement only the current requested milestone or task. Do not silently expand scope.
5. Prefer simple, maintainable TypeScript and explicit module boundaries.
6. Validate all external input with runtime schemas.
7. Enforce tenant isolation and authorization in server-side services, including AI tools.
8. Treat model output, retrieved text, uploaded files, and tool arguments as untrusted.
9. Never put secrets in code, logs, fixtures, or documentation.
10. Add or update tests with every behavior change.
11. Run formatting, lint, typecheck, unit tests, and relevant integration tests. Report any command not run and why.
12. Update `docs/IMPLEMENTATION_STATUS.md` after each completed milestone.
13. Do not claim a feature is complete unless its acceptance criteria and tests pass.
14. Do not invent benchmark results, usage figures, or performance improvements.
15. Keep dependencies minimal and explain new dependencies.

## AI-specific rules

- The model never decides authorization. Application code does.
- Tenant and user identity come from trusted server context, never model arguments.
- Use allowlisted tools and strict input schemas.
- Require explicit user confirmation for write actions in the MVP.
- Apply bounded model/tool loops, timeouts, and idempotency.
- Keep provider-specific code behind adapters.
- Cite retrieved sources and abstain when evidence is insufficient.
- Add evaluation cases for new prompts, retrieval behavior, or tools.

## Completion report

At the end of each task, report:
- what changed
- important design decisions
- migrations/configuration changes
- tests and commands executed with results
- known limitations
- recommended next task
