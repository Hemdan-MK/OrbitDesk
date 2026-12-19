# OrbitDesk — Testing Strategy and Acceptance

## Test layers

### Unit
- role and permission policies
- tenant context resolver
- subscription state transitions
- usage limit calculations
- chunking and metadata preservation
- tool input schemas
- provider response normalization

### Integration
- repository queries with tenant scope
- document ingestion pipeline
- vector retrieval with authorization filters
- tool execution and confirmation
- webhook signature and idempotency
- usage ledger writes

### End-to-end
- registration → organization → invite member
- create project and tasks
- upload document → wait for ingestion → ask grounded question
- request task creation → confirm → verify task and audit event
- exceed plan limit → verify request blocked
- process webhook twice → verify one effective state transition

### Security tests
- user from tenant A requests tenant B resource ID
- member attempts admin operation
- AI asks tool to access a forbidden document
- model returns unexpected tool arguments
- malicious uploaded document attempts prompt injection
- webhook has invalid signature
- upload uses spoofed MIME type or oversized content

## Definition of done for every feature

- acceptance criteria implemented
- request and response schemas validated
- authorization enforced server-side
- unit and relevant integration tests pass
- errors are typed and sanitized
- logs include request/trace ID without secrets
- documentation updated
- no unrelated changes
