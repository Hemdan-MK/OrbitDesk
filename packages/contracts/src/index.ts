import { z } from 'zod';

/**
 * Canonical API error codes shared across backend services and frontend clients.
 */
export const ErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
]);

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ResponseMetaSchema = z.object({
  requestId: z.string().min(1),
  timestamp: z.string().datetime(),
});

export type ResponseMeta = z.infer<typeof ResponseMetaSchema>;

/**
 * Wraps a typed payload schema in the standard OrbitDesk API success envelope.
 */
export function createSuccessResponseSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    ok: z.literal(true),
    data: dataSchema,
    meta: ResponseMetaSchema,
  });
}

export interface ApiSuccessResponse<T> {
  ok: true;
  data: T;
  meta: ResponseMeta;
}

export const ApiErrorDetailSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string().min(1),
  details: z.record(z.unknown()).optional(),
});

export const ApiErrorResponseSchema = z.object({
  ok: z.literal(false),
  error: ApiErrorDetailSchema,
  meta: ResponseMetaSchema,
});

export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export const DependencyStatusSchema = z.object({
  status: z.enum(['ok', 'error']),
  latencyMs: z.number().nonnegative(),
  message: z.string().optional(),
});

export type DependencyStatus = z.infer<typeof DependencyStatusSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string().min(1),
  version: z.string().min(1),
  uptimeSeconds: z.number().nonnegative(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ReadinessResponseSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  service: z.string().min(1),
  dependencies: z.record(DependencyStatusSchema),
});

export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;

export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(256).optional(),
});

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

/* ---------- Identity, Tenancy & Audit Contracts ---------- */

export const OrgRoleSchema = z.enum(['owner', 'admin', 'manager', 'member']);
export type OrgRole = z.infer<typeof OrgRoleSchema>;

export const RegisterRequestSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(1).max(120),
  organizationName: z.string().trim().min(2).max(120),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const CreateOrganizationRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
});
export type CreateOrganizationRequest = z.infer<typeof CreateOrganizationRequestSchema>;

export const CreateInvitationRequestSchema = z.object({
  email: z.string().trim().email().max(320),
  role: z.enum(['admin', 'manager', 'member']),
});
export type CreateInvitationRequest = z.infer<typeof CreateInvitationRequestSchema>;

export const AcceptInvitationRequestSchema = z.object({
  token: z.string().trim().min(16).max(256),
});
export type AcceptInvitationRequest = z.infer<typeof AcceptInvitationRequestSchema>;

export const AuditEventSchema = z.object({
  id: z.string().uuid(),
  organizationId: z.string().uuid(),
  actorUserId: z.string().uuid().nullable(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string().nullable(),
  requestId: z.string().nullable(),
  metadata: z.record(z.unknown()),
  createdAt: z.string(),
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;

/**
 * Constructs a standard API success envelope with a UTC ISO timestamp.
 */
export function buildSuccessResponse<T>(data: T, requestId: string): ApiSuccessResponse<T> {
  return {
    ok: true,
    data,
    meta: {
      requestId,
      timestamp: new Date().toISOString(),
    },
  };
}

/**
 * Constructs a standard API error envelope without leaking internal details.
 */
export function buildErrorResponse(
  code: ErrorCode,
  message: string,
  requestId: string,
  details?: Record<string, unknown>,
): ApiErrorResponse {
  return {
    ok: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
    meta: {
      requestId,
      timestamp: new Date().toISOString(),
    },
  };
}

/* ---------- Integration & Knowledge Contracts ---------- */

export const IntegrationProviderSchema = z.enum(['jira', 'slack', 'google_drive', 'github']);
export type IntegrationProvider = z.infer<typeof IntegrationProviderSchema>;

export const ConnectJiraRequestSchema = z.object({
  baseUrl: z.string().trim().url().max(512),
  email: z.string().trim().email().max(320),
  apiToken: z.string().trim().min(1).max(2048),
  displayName: z.string().trim().min(1).max(120).optional(),
});
export type ConnectJiraRequest = z.infer<typeof ConnectJiraRequestSchema>;

export const StartJiraOAuthRequestSchema = z.object({
  baseUrl: z.string().trim().url().max(512).default('https://api.atlassian.com'),
  redirectUri: z.string().trim().url().max(512).optional(),
});

export const SyncJiraRequestSchema = z.object({
  jql: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .default('resolution = Unresolved ORDER BY priority DESC, updated DESC'),
  maxResults: z.coerce.number().int().min(1).max(100).default(25),
});
export type SyncJiraRequest = z.infer<typeof SyncJiraRequestSchema>;

export const JiraIssuesQuerySchema = z.object({
  priority: z.string().trim().max(50).optional(),
  status: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const KnowledgeSearchRequestSchema = z.object({
  query: z.string().trim().min(1).max(1000),
  providers: z.array(IntegrationProviderSchema).optional(),
  limit: z.coerce.number().int().min(1).max(25).default(8),
});
export type KnowledgeSearchRequest = z.infer<typeof KnowledgeSearchRequestSchema>;

/* ---------- Assistant & Grounded Citation Contracts ---------- */

export const CitationSchema = z.object({
  sourceRef: z.string().min(1),
  provider: IntegrationProviderSchema,
  title: z.string().min(1),
  excerpt: z.string().min(1),
  url: z.string().nullable().optional(),
});
export type Citation = z.infer<typeof CitationSchema>;

export const CreateConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(160).default('New Workflow Conversation'),
});

export const SendMessageRequestSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  providers: z.array(IntegrationProviderSchema).optional(),
});

/* ---------- Tool Execution, MCP & Workflow Contracts ---------- */

export const ProposeToolExecutionRequestSchema = z.object({
  toolName: z.string().trim().min(1).max(100),
  input: z.record(z.unknown()),
  idempotencyKey: z.string().trim().min(4).max(128).optional(),
  conversationId: z.string().uuid().optional(),
  workflowRunId: z.string().uuid().optional(),
});

export const StartJiraTriageWorkflowRequestSchema = z.object({
  connectionId: z.string().uuid().optional(),
  jql: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .default('resolution = Unresolved ORDER BY priority DESC, updated DESC'),
  question: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .default('Summarize recurring unresolved high-priority Jira problems and propose follow-ups.'),
  projectKey: z.string().trim().min(1).max(32).default('OPS'),
  maxResults: z.coerce.number().int().min(1).max(50).default(20),
});

export const ConnectSlackRequestSchema = z.object({
  baseUrl: z.string().trim().url().max(512).default('https://slack.com'),
  botToken: z.string().trim().min(1).max(2048),
  displayName: z.string().trim().min(1).max(120).optional(),
});

export const ConnectGoogleDriveRequestSchema = z.object({
  baseUrl: z.string().trim().url().max(512).default('https://www.googleapis.com'),
  accessToken: z.string().trim().min(1).max(2048),
  displayName: z.string().trim().min(1).max(120).optional(),
});

export const UpdateProfileRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
});

export const UpdateOrganizationRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
});

export const UpdateMemberRoleRequestSchema = z.object({
  role: z.enum(['owner', 'admin', 'manager', 'member']),
});

export const ConnectGitHubRequestSchema = z.object({
  baseUrl: z.string().trim().url().max(512).default('https://api.github.com'),
  token: z.string().trim().min(1).max(2048),
  owner: z.string().trim().min(1).max(120),
  repo: z.string().trim().min(1).max(120),
  displayName: z.string().trim().min(1).max(120).optional(),
});

export const EvidenceReportSchema = z.object({
  verifiedFacts: z.array(
    z.object({
      statement: z.string().min(1),
      sourceRefs: z.array(z.string().min(1)),
    }),
  ),
  inferences: z.array(z.string().min(1)),
  recommendations: z.array(z.string().min(1)),
  unknowns: z.array(z.string().min(1)),
});
export type EvidenceReport = z.infer<typeof EvidenceReportSchema>;
