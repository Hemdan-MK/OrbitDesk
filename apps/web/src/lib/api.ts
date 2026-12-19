import {
  ApiErrorResponseSchema,
  HealthResponseSchema,
  ReadinessResponseSchema,
  createSuccessResponseSchema,
  type AuditEvent,
  type Citation,
  type EvidenceReport,
  type HealthResponse,
  type IntegrationProvider,
  type OrgRole,
  type ReadinessResponse,
} from '@orbitdesk/contracts';

export interface SystemStatusSnapshot {
  health: HealthResponse;
  readiness: ReadinessResponse;
  requestId: string;
}

export interface AuthSession {
  token: string;
  user: { id: string; email: string; displayName: string };
  activeOrganization: { id: string; name: string; slug: string; role: OrgRole };
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  role: OrgRole;
}

export interface OrgMember {
  userId: string;
  email: string;
  displayName: string;
  role: OrgRole;
  status: string;
  joinedAt: string;
}

export interface OrgInvitation {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface IntegrationConnectionSummary {
  id: string;
  provider: IntegrationProvider;
  externalAccountId: string;
  displayName: string;
  baseUrl: string;
  status: string;
  lastSyncedAt: string | null;
}

export interface JiraIssueItem {
  id: string;
  key: string;
  title: string;
  content?: string;
  status: string | null;
  priority: string | null;
  url: string | null;
  visibility: string;
  syncedAt?: string;
  createdAt?: string;
  sourceUpdatedAt?: string | null;
  connectionName?: string | null;
  projectKey?: string | null;
  projectName?: string | null;
  issueType?: string | null;
  assignee?: string | null;
  reporter?: string | null;
  creator?: string | null;
  labels?: string[];
  commentCount?: number;
  securityLevel?: string | null;
}

export interface KnowledgeStatus {
  autoSyncIntervalMinutes?: number;
  itemsByProvider: Record<string, number>;
  chunksByProvider: Record<string, number>;
  connections: Array<{
    id: string;
    provider: string;
    displayName: string;
    status: string;
    lastSyncedAt: string | null;
    nextSyncDueAt?: string | null;
  }>;
}

export interface KnowledgePassage {
  chunkId: string;
  provider: IntegrationProvider;
  sourceRef: string;
  title: string;
  content: string;
  url: string | null;
  score: number;
}

export interface WorkflowSummary {
  id: string;
  workflowType: string;
  status: string;
  errorMessage: string | null;
  latencyMs: number | null;
  createdAt: string;
}

export interface ToolExecutionSummary {
  id: string;
  workflowRunId: string | null;
  toolName: string;
  input: Record<string, unknown>;
  output: unknown;
  status: string;
  confirmationStatus: string;
  expiresAt: string;
  createdAt: string;
}

export interface WorkflowReportSummary extends Partial<EvidenceReport> {
  answer?: string;
  citations?: Citation[];
  recurringThemes?: Array<{ theme: string; count: number; sourceRefs: string[] }>;
}

export interface WorkflowDetail {
  workflowRun: {
    id: string;
    workflowType: string;
    status: string;
    summary: WorkflowReportSummary | null;
    errorMessage: string | null;
    latencyMs: number | null;
    cancelledAt: string | null;
    createdAt: string;
  };
  steps: Array<{
    stepName: string;
    stepOrder: number;
    status: string;
    attempts: number;
    errorMessage: string | null;
  }>;
  toolExecutions: ToolExecutionSummary[];
}

export interface AssistantReply extends EvidenceReport {
  id: string;
  content: string;
  citations: Citation[];
  abstained: boolean;
  model: string;
  latencyMs?: number;
  estimatedCostUsd?: number;
}

export interface BillingSnapshot {
  planCode: string;
  limits: { aiRequestsPerMonth: number; maxSeats: number; maxStorageBytes: number };
  usage: { aiRequests: number; tokensInput: number; tokensOutput: number; workflowRuns: number };
}

export interface DashboardOverview {
  connections: Array<{ provider: string; status: string; count: number }>;
  workflows: {
    total: number;
    completed: number;
    failed: number;
    awaitingApproval: number;
    cancelled: number;
    completionRate: number;
    failureRate: number;
  };
  pendingApprovals: number;
  aiMetrics: {
    avgLatencyMs: number;
    estimatedCostUsd: number;
    monthlyAiRequests: number;
    monthlyAiLimit: number;
    planCode: string;
    aiProvider?: string;
    embeddingProvider?: string;
  };
  recentWorkflows: Array<{
    id: string;
    workflowType: string;
    status: string;
    summary: WorkflowReportSummary | null;
    latencyMs: number | null;
    createdAt: string;
  }>;
}

const HealthSuccessSchema = createSuccessResponseSchema(HealthResponseSchema);
const ReadinessSuccessSchema = createSuccessResponseSchema(ReadinessResponseSchema);

async function apiRequest<T>(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<T> {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${normalizedBase}${path}`, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers: {
      ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const json = (await res.json()) as {
    ok?: boolean;
    data?: T;
    error?: { message?: string };
  };

  if (!res.ok || !json.ok || json.data === undefined) {
    throw new Error(json.error?.message ?? `Request failed (${res.status})`);
  }
  return json.data;
}

export async function fetchSystemStatus(
  baseUrl: string,
  timeoutMs = 10000,
): Promise<SystemStatusSnapshot> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const normalizedBase = baseUrl.replace(/\/+$/, '');

  const fetchLiveness = async (): Promise<HealthResponse | null> => {
    for (const path of ['/health', '/api/v1/status'] as const) {
      try {
        const res = await fetch(`${normalizedBase}${path}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const json: unknown = await res.json();
        const parsed = HealthSuccessSchema.safeParse(json);
        if (res.ok && parsed.success) {
          return parsed.data.data;
        }
        return null;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        // Try /api/v1/status when /health is blocked by a browser extension (net::ERR_BLOCKED_BY_CLIENT).
      }
    }
    return null;
  };

  try {
    const [healthData, readyRes] = await Promise.all([
      fetchLiveness(),
      fetch(`${normalizedBase}/ready`, {
        cache: 'no-store',
        signal: controller.signal,
      }),
    ]);

    const readyJson: unknown = await readyRes.json();
    const readySuccess = ReadinessSuccessSchema.safeParse(readyJson);
    if (readySuccess.success) {
      return {
        health: healthData ?? {
          status: 'ok',
          service: readySuccess.data.data.service,
          version: '0.1.0',
          uptimeSeconds: 0,
        },
        readiness: readySuccess.data.data,
        requestId: readySuccess.data.meta.requestId,
      };
    }

    const readyError = ApiErrorResponseSchema.safeParse(readyJson);
    if (readyError.success && readyError.data.error.details) {
      const degraded = ReadinessResponseSchema.safeParse(readyError.data.error.details);
      if (degraded.success) {
        return {
          health: healthData ?? {
            status: 'ok',
            service: degraded.data.service,
            version: '0.1.0',
            uptimeSeconds: 0,
          },
          readiness: degraded.data,
          requestId: readyError.data.meta.requestId,
        };
      }
    }

    throw new Error('API readiness probe returned an unexpected payload.');
  } finally {
    clearTimeout(timer);
  }
}

export function loginUser(baseUrl: string, payload: { email: string; password: string }) {
  return apiRequest<AuthSession>(baseUrl, '/api/v1/auth/login', { method: 'POST', body: payload });
}

export function registerUser(
  baseUrl: string,
  payload: { email: string; password: string; displayName: string; organizationName: string },
) {
  return apiRequest<AuthSession>(baseUrl, '/api/v1/auth/register', {
    method: 'POST',
    body: payload,
  });
}

export function logoutUser(baseUrl: string, token: string) {
  return apiRequest(baseUrl, '/api/v1/auth/logout', { method: 'POST', token });
}

export function updateProfile(baseUrl: string, token: string, displayName: string) {
  return apiRequest<{ user: { id: string; email: string; displayName: string } }>(
    baseUrl,
    '/api/v1/me',
    { method: 'PATCH', token, body: { displayName } },
  );
}

export function fetchOrganizations(baseUrl: string, token: string) {
  return apiRequest<{ organizations: OrganizationSummary[]; activeOrganizationId: string }>(
    baseUrl,
    '/api/v1/organizations',
    { token },
  );
}

export function createOrganization(baseUrl: string, token: string, name: string) {
  return apiRequest<{ organization: OrganizationSummary }>(baseUrl, '/api/v1/organizations', {
    method: 'POST',
    token,
    body: { name },
  });
}

export function updateOrganization(
  baseUrl: string,
  token: string,
  organizationId: string,
  name: string,
) {
  return apiRequest<{ organization: { id: string; name: string; slug: string } }>(
    baseUrl,
    `/api/v1/organizations/${organizationId}`,
    { method: 'PATCH', token, body: { name } },
  );
}

export function switchOrganization(baseUrl: string, token: string, organizationId: string) {
  return apiRequest<{ activeOrganization: OrganizationSummary }>(
    baseUrl,
    `/api/v1/organizations/${organizationId}/switch`,
    { method: 'POST', token },
  );
}

export function fetchMembers(baseUrl: string, token: string, organizationId: string) {
  return apiRequest<{ members: OrgMember[] }>(
    baseUrl,
    `/api/v1/organizations/${organizationId}/members`,
    { token },
  );
}

export function updateMemberRole(
  baseUrl: string,
  token: string,
  organizationId: string,
  userId: string,
  role: OrgRole,
) {
  return apiRequest(baseUrl, `/api/v1/organizations/${organizationId}/members/${userId}`, {
    method: 'PATCH',
    token,
    body: { role },
  });
}

export function suspendMember(
  baseUrl: string,
  token: string,
  organizationId: string,
  userId: string,
) {
  return apiRequest(baseUrl, `/api/v1/organizations/${organizationId}/members/${userId}`, {
    method: 'DELETE',
    token,
  });
}

export function fetchInvitations(baseUrl: string, token: string, organizationId: string) {
  return apiRequest<{ invitations: OrgInvitation[] }>(
    baseUrl,
    `/api/v1/organizations/${organizationId}/invitations`,
    { token },
  );
}

export function createInvitation(
  baseUrl: string,
  token: string,
  organizationId: string,
  payload: { email: string; role: 'admin' | 'manager' | 'member' },
) {
  return apiRequest<{ invitation: OrgInvitation; inviteToken: string }>(
    baseUrl,
    `/api/v1/organizations/${organizationId}/invitations`,
    { method: 'POST', token, body: payload },
  );
}

export function revokeInvitation(
  baseUrl: string,
  token: string,
  organizationId: string,
  invitationId: string,
) {
  return apiRequest(
    baseUrl,
    `/api/v1/organizations/${organizationId}/invitations/${invitationId}`,
    { method: 'DELETE', token },
  );
}

export function acceptInvitation(baseUrl: string, token: string, inviteToken: string) {
  return apiRequest<{ organizationId: string; role: OrgRole }>(
    baseUrl,
    '/api/v1/invitations/accept',
    { method: 'POST', token, body: { token: inviteToken } },
  );
}

export function fetchDashboardOverview(baseUrl: string, token: string) {
  return apiRequest<DashboardOverview>(baseUrl, '/api/v1/dashboard/overview', { token });
}

export function fetchIntegrations(baseUrl: string, token: string) {
  return apiRequest<{ connections: IntegrationConnectionSummary[] }>(
    baseUrl,
    '/api/v1/integrations',
    { token },
  );
}

export function connectJira(
  baseUrl: string,
  token: string,
  payload: { baseUrl: string; email: string; apiToken: string; displayName?: string },
) {
  return apiRequest(baseUrl, '/api/v1/integrations/jira/connect', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function connectSlack(
  baseUrl: string,
  token: string,
  payload: { baseUrl: string; botToken: string; displayName?: string },
) {
  return apiRequest(baseUrl, '/api/v1/integrations/slack/connect', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function connectGoogleDrive(
  baseUrl: string,
  token: string,
  payload: { baseUrl: string; accessToken: string; displayName?: string },
) {
  return apiRequest(baseUrl, '/api/v1/integrations/google-drive/connect', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function connectGitHub(
  baseUrl: string,
  token: string,
  payload: { baseUrl: string; token: string; owner: string; repo: string; displayName?: string },
) {
  return apiRequest(baseUrl, '/api/v1/integrations/github/connect', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function syncConnection(
  baseUrl: string,
  token: string,
  provider: IntegrationProvider,
  connectionId: string,
) {
  const slug = provider === 'google_drive' ? 'google-drive' : provider;
  return apiRequest<{ connectionId: string; syncedCount: number; chunkCount: number }>(
    baseUrl,
    `/api/v1/integrations/${slug}/${connectionId}/sync`,
    { method: 'POST', token, body: {} },
  );
}

export function syncAllIntegrations(baseUrl: string, token: string) {
  return apiRequest<{
    attempted: number;
    succeeded: number;
    failed: number;
    syncedCount: number;
    chunkCount: number;
  }>(baseUrl, '/api/v1/integrations/sync-all', { method: 'POST', token, body: {} });
}

export function deleteConnection(baseUrl: string, token: string, connectionId: string) {
  return apiRequest(baseUrl, `/api/v1/integrations/${connectionId}`, {
    method: 'DELETE',
    token,
  });
}

export function fetchJiraIssues(baseUrl: string, token: string, limit = 100) {
  const safeLimit = Math.max(1, Math.min(100, limit));
  return apiRequest<{ issues: JiraIssueItem[] }>(
    baseUrl,
    `/api/v1/integrations/jira/issues?limit=${safeLimit}`,
    {
      token,
    },
  );
}

export function fetchKnowledgeStatus(baseUrl: string, token: string) {
  return apiRequest<KnowledgeStatus>(baseUrl, '/api/v1/knowledge/status', { token });
}

export function searchKnowledge(
  baseUrl: string,
  token: string,
  query: string,
  providers?: IntegrationProvider[],
) {
  return apiRequest<{ passages: KnowledgePassage[] }>(baseUrl, '/api/v1/knowledge/search', {
    method: 'POST',
    token,
    body: { query, ...(providers && providers.length > 0 ? { providers } : {}) },
  });
}

export function fetchWorkflows(baseUrl: string, token: string) {
  return apiRequest<{ workflows: WorkflowSummary[] }>(baseUrl, '/api/v1/workflows', { token });
}

export function fetchWorkflowDetail(baseUrl: string, token: string, runId: string) {
  return apiRequest<WorkflowDetail>(baseUrl, `/api/v1/workflows/${runId}`, { token });
}

export function startJiraTriage(baseUrl: string, token: string, projectKey: string) {
  return apiRequest<{ workflowRun: WorkflowSummary }>(baseUrl, '/api/v1/workflows/jira-triage', {
    method: 'POST',
    token,
    body: { projectKey },
  });
}

export function resumeWorkflow(baseUrl: string, token: string, runId: string) {
  return apiRequest(baseUrl, `/api/v1/workflows/${runId}/resume`, { method: 'POST', token });
}

export function cancelWorkflow(baseUrl: string, token: string, runId: string) {
  return apiRequest(baseUrl, `/api/v1/workflows/${runId}/cancel`, { method: 'POST', token });
}

export function fetchToolExecutions(baseUrl: string, token: string) {
  return apiRequest<{ executions: ToolExecutionSummary[] }>(baseUrl, '/api/v1/tool-executions', {
    token,
  });
}

export function confirmToolExecution(baseUrl: string, token: string, executionId: string) {
  return apiRequest(baseUrl, `/api/v1/tool-executions/${executionId}/confirm`, {
    method: 'POST',
    token,
  });
}

export function rejectToolExecution(baseUrl: string, token: string, executionId: string) {
  return apiRequest(baseUrl, `/api/v1/tool-executions/${executionId}/reject`, {
    method: 'POST',
    token,
  });
}

export interface ConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  abstained: boolean;
  model: string | null;
  createdAt: string;
}

export function fetchConversations(baseUrl: string, token: string) {
  return apiRequest<{ conversations: ConversationSummary[] }>(baseUrl, '/api/v1/conversations', {
    token,
  });
}

export function fetchConversationDetail(baseUrl: string, token: string, conversationId: string) {
  return apiRequest<{
    conversation: { id: string; title: string; createdAt: string };
    messages: ConversationMessageItem[];
  }>(baseUrl, `/api/v1/conversations/${conversationId}`, { token });
}

export function createConversation(baseUrl: string, token: string, title: string) {
  return apiRequest<{ conversation: ConversationSummary }>(baseUrl, '/api/v1/conversations', {
    method: 'POST',
    token,
    body: { title },
  });
}

export async function sendConversationMessage(
  baseUrl: string,
  token: string,
  conversationId: string,
  question: string,
  providers?: IntegrationProvider[],
): Promise<AssistantReply> {
  const res = await apiRequest<{ message: AssistantReply }>(
    baseUrl,
    `/api/v1/conversations/${conversationId}/messages`,
    {
      method: 'POST',
      token,
      body: { content: question, ...(providers && providers.length > 0 ? { providers } : {}) },
    },
  );
  return res.message;
}

export async function askAssistant(
  baseUrl: string,
  token: string,
  question: string,
  providers?: IntegrationProvider[],
): Promise<AssistantReply> {
  const conv = await createConversation(baseUrl, token, question.slice(0, 60));
  return sendConversationMessage(baseUrl, token, conv.conversation.id, question, providers);
}

export function fetchBillingSnapshot(baseUrl: string, token: string) {
  return apiRequest<BillingSnapshot>(baseUrl, '/api/v1/billing/usage', { token });
}

export interface UnifiedReportItem {
  id: string;
  sourceType: 'assistant' | 'workflow';
  sourceId: string | null;
  title: string;
  status: string;
  model: string | null;
  latencyMs: number | null;
  summary: WorkflowReportSummary | null;
  deletable?: boolean;
  createdAt: string;
}

export function fetchReports(baseUrl: string, token: string) {
  return apiRequest<{ reports: UnifiedReportItem[] }>(baseUrl, '/api/v1/reports', { token });
}

export function saveEvidenceReport(
  baseUrl: string,
  token: string,
  payload: {
    title: string;
    sourceType?: 'assistant' | 'workflow';
    sourceId?: string;
    model?: string;
    summary: WorkflowReportSummary;
  },
) {
  return apiRequest<{ report: UnifiedReportItem }>(baseUrl, '/api/v1/reports', {
    method: 'POST',
    token,
    body: payload,
  });
}

export function deleteSavedReport(baseUrl: string, token: string, reportId: string) {
  return apiRequest<{ deleted: boolean; id: string }>(baseUrl, `/api/v1/reports/${reportId}`, {
    method: 'DELETE',
    token,
  });
}

export function executeGraphqlQuery(
  baseUrl: string,
  token: string,
  query: string,
  variables?: Record<string, unknown>,
) {
  return apiRequest<{ data?: unknown; errors?: Array<{ message: string }> }>(
    baseUrl,
    '/api/v1/graphql',
    {
      method: 'POST',
      token,
      body: { query, ...(variables ? { variables } : {}) },
    },
  );
}

export function initiateCheckout(baseUrl: string, token: string, planCode: 'free' | 'pro') {
  return apiRequest<{
    checkoutSessionId: string;
    clientSecret?: string | null;
    publishableKey?: string | null;
    mode?: 'stripe_embedded' | 'stripe_test_embedded';
    targetPlanCode: string;
    status: string;
    paymentProvider?: string;
  }>(baseUrl, '/api/v1/billing/checkout', { method: 'POST', token, body: { planCode } });
}

export function completeTestCheckout(
  baseUrl: string,
  token: string,
  checkoutSessionId: string,
  planCode: 'free' | 'pro' = 'pro',
) {
  return apiRequest<{
    webhook: { deduplicated: boolean; status: string };
    subscription: { planCode: string; planName: string; status: string };
  }>(baseUrl, '/api/v1/billing/checkout/complete-test', {
    method: 'POST',
    token,
    body: { checkoutSessionId, planCode },
  });
}

export function cancelSubscription(baseUrl: string, token: string) {
  return apiRequest(baseUrl, '/api/v1/billing/cancel', { method: 'POST', token });
}

export function cancelSubscriptionNow(baseUrl: string, token: string) {
  return apiRequest<{
    subscription: { planCode: string; planName: string; status: string };
    downgradedTo: string;
  }>(baseUrl, '/api/v1/billing/cancel-now', { method: 'POST', token });
}

export function fetchAuditEvents(baseUrl: string, token: string, limit = 50) {
  return apiRequest<{ events: AuditEvent[] }>(baseUrl, `/api/v1/audit-events?limit=${limit}`, {
    token,
  });
}
