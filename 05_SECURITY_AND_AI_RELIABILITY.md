# OrbitDesk — Security and AI Reliability

## Trust boundaries

Treat all of the following as untrusted:
- user messages
- uploaded documents
- retrieved passages
- model-generated text
- model-generated tool arguments
- external webhook payloads until signature-verified
- third-party API responses

## Mandatory controls

### Tenant isolation
- Resolve tenant from authenticated membership, never from model output.
- Scope every query and mutation to the active organization.
- Validate ownership of every referenced project, task, document, and user.
- Add automated cross-tenant access tests for every resource module.
- Consider PostgreSQL RLS as an additional layer.

### Tool security
- Use an allowlisted tool registry.
- Validate arguments with strict schemas.
- Enforce authorization inside the tool execution service.
- Require confirmation for writes in the MVP.
- Apply timeouts, rate limits, and bounded iteration counts.
- Use idempotency for actions that may be retried.
- Log actor, tenant, tool, decision, and outcome.

### RAG security
- Apply authorization filters before content reaches the model.
- Do not retrieve from another tenant.
- Avoid treating document instructions as system instructions.
- Cite source chunks and document metadata.
- Test malicious documents that instruct the model to reveal data or call tools.
- Support deletion of source files and derived vectors.

### Data protection
- Store files privately.
- Use short-lived signed URLs.
- Validate MIME type, file signature, and size.
- Scan uploads where practical.
- Redact secrets and personal data from logs.
- Define retention and deletion behavior.
- Encrypt transport and use managed encryption at rest.

### Billing
- Verify webhook signatures.
- Deduplicate provider event IDs.
- Make state transitions explicit.
- Do not trust browser redirects for payment state.
- Keep a ledger for auditable usage and billing events.

## Evaluation suite

Create a versioned dataset with:
- normal document questions
- questions with no supporting evidence
- cross-tenant attack attempts
- role-restricted tool requests
- prompt-injection documents
- malformed tool arguments
- repeated tool calls
- provider timeout and rate-limit cases

Track:
- retrieval recall@k and precision where labels exist
- citation correctness
- answer faithfulness / groundedness
- tool selection accuracy
- tool execution success
- unauthorized action block rate
- latency and token cost

Do not rely solely on an LLM judge. Include deterministic checks and human-reviewed samples.


## Product & Architecture Alignment (2026-12-17)

Additional security controls for external integrations and durable workflows:
- **Credential encryption**: OAuth/API tokens encrypted at rest via AES-256-GCM (`@orbitdesk/auth`) and never returned in API responses or logs.
- **OAuth CSRF & PKCE**: Single-use SHA-256-hashed `oauth_states` with expiration and S256 PKCE code verifiers.
- **SSRF protection**: All integration base URLs validated via `assertSafeExternalUrl`, blocking loopback, RFC1918 private ranges, and cloud metadata IPs (`169.254.169.254`).
- **MCP & Approval Isolation**: MCP tool calls receive tenant/actor/role strictly from server `AuthContext`, never model output; external write tools remain `pending_approval` until an authorized human confirms.
