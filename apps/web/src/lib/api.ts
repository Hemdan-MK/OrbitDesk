import {
  ApiErrorResponseSchema,
  HealthResponseSchema,
  ReadinessResponseSchema,
  createSuccessResponseSchema,
  type AuditEvent,
  type Citation,
  type HealthResponse,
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

export interface IntegrationConnectionSummary {
  id: string;
  provider: 'jira' | 'slack' | 'google_drive';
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
  status: string | null;
  priority: string | null;
  url: string | null;
  visibility: string;
}

export interface WorkflowSummary {
  id: string;
  workflowType: string;
  status: string;
  errorMessage: string | null;
  createdAt: string;
}

export interface ToolExecutionSummary {
  id: string;
  toolName: string;
  input: Record<string, unknown>;
  output: unknown;
  status: string;
  confirmationStatus: string;
}

export interface WorkflowDetail {
  workflowRun: {
    id: string;
    status: string;
    summary: {
      answer?: string;
      citations?: Citation[];
      recurringThemes?: Array<{ theme: string; count: number; sourceRefs: string[] }>;
    } | null;
    errorMessage: string | null;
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

export interface AssistantReply {
  id: string;
  content: string;
  citations: Citation[];
  abstained: boolean;
  model: string;
}

export interface BillingSnapshot {
  planCode: string;
  limits: { aiRequestsPerMonth: number; maxSeats: number; maxStorageBytes: number };
  usage: { aiRequests: number; tokensInput: number; tokensOutput: number; workflowRuns: number };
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

/**
 * Fetches and validates API liveness and dependency readiness from OrbitDesk API.
 */
export async function fetchSystemStatus(
  baseUrl: string,
  timeoutMs = 4000,
): Promise<SystemStatusSnapshot> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const normalizedBase = baseUrl.replace(/\/+$/, '');

  try {
    const [healthRes, readyRes] = await Promise.all([
      fetch(`${normalizedBase}/health`, { signal: controller.signal }),
      fetch(`${normalizedBase}/ready`, { signal: controller.signal }),
    ]);

    const healthJson: unknown = await healthRes.json();
    const healthParsed = HealthSuccessSchema.safeParse(healthJson);
    if (!healthRes.ok || !healthParsed.success) {
      throw new Error('API liveness probe returned an invalid or failed response.');
    }

    const readyJson: unknown = await readyRes.json();
    const readySuccess = ReadinessSuccessSchema.safeParse(readyJson);
    if (readySuccess.success) {
      return {
        health: healthParsed.data.data,
        readiness: readySuccess.data.data,
        requestId: readySuccess.data.meta.requestId,
      };
    }

    const readyError = ApiErrorResponseSchema.safeParse(readyJson);
    if (readyError.success && readyError.data.error.details) {
      const degraded = ReadinessResponseSchema.safeParse(readyError.data.error.details);
      if (degraded.success) {
        return {
          health: healthParsed.data.data,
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

export async function loginUser(
  baseUrl: string,
  payload: { email: string; password: string },
): Promise<AuthSession> {
  return apiRequest<AuthSession>(baseUrl, '/api/v1/auth/login', {
    method: 'POST',
    body: payload,
  });
}

export async function registerUser(
  baseUrl: string,
  payload: { email: string; password: string; displayName: string; organizationName: string },
): Promise<AuthSession> {
  return apiRequest<AuthSession>(baseUrl, '/api/v1/auth/register', {
    method: 'POST',
    body: payload,
  });
}

export async function logoutUser(baseUrl: string, token: string): Promise<void> {
  await apiRequest(baseUrl, '/api/v1/auth/logout', { method: 'POST', token });
}

export async function fetchOrganizations(
  baseUrl: string,
  token: string,
): Promise<{ organizations: OrganizationSummary[]; activeOrganizationId: string }> {
  return apiRequest(baseUrl, '/api/v1/organizations', { token });
}

export async function switchOrganization(
  baseUrl: string,
  token: string,
  organizationId: string,
): Promise<{ activeOrganization: OrganizationSummary }> {
  return apiRequest(baseUrl, `/api/v1/organizations/${organizationId}/switch`, {
    method: 'POST',
    token,
  });
}

export async function fetchIntegrations(
  baseUrl: string,
  token: string,
): Promise<{ connections: IntegrationConnectionSummary[] }> {
  return apiRequest(baseUrl, '/api/v1/integrations', { token });
}

export async function connectJira(
  baseUrl: string,
  token: string,
  payload: { baseUrl: string; email: string; apiToken: string; displayName?: string },
): Promise<void> {
  await apiRequest(baseUrl, '/api/v1/integrations/jira/connect', {
    method: 'POST',
    token,
    body: payload,
  });
}

export async function syncConnection(
  baseUrl: string,
  token: string,
  provider: 'jira' | 'slack' | 'google_drive',
  connectionId: string,
): Promise<void> {
  const slug = provider === 'google_drive' ? 'google-drive' : provider;
  await apiRequest(baseUrl, `/api/v1/integrations/${slug}/${connectionId}/sync`, {
    method: 'POST',
    token,
    body: {},
  });
}

export async function fetchJiraIssues(
  baseUrl: string,
  token: string,
): Promise<{ issues: JiraIssueItem[] }> {
  return apiRequest(baseUrl, '/api/v1/integrations/jira/issues', { token });
}

export async function fetchWorkflows(
  baseUrl: string,
  token: string,
): Promise<{ workflows: WorkflowSummary[] }> {
  return apiRequest(baseUrl, '/api/v1/workflows', { token });
}

export async function fetchWorkflowDetail(
  baseUrl: string,
  token: string,
  runId: string,
): Promise<WorkflowDetail> {
  return apiRequest(baseUrl, `/api/v1/workflows/${runId}`, { token });
}

export async function startJiraTriage(
  baseUrl: string,
  token: string,
  projectKey: string,
): Promise<{ workflowRun: WorkflowSummary }> {
  return apiRequest(baseUrl, '/api/v1/workflows/jira-triage', {
    method: 'POST',
    token,
    body: { projectKey },
  });
}

export async function confirmToolExecution(
  baseUrl: string,
  token: string,
  executionId: string,
): Promise<void> {
  await apiRequest(baseUrl, `/api/v1/tool-executions/${executionId}/confirm`, {
    method: 'POST',
    token,
  });
}

export async function rejectToolExecution(
  baseUrl: string,
  token: string,
  executionId: string,
): Promise<void> {
  await apiRequest(baseUrl, `/api/v1/tool-executions/${executionId}/reject`, {
    method: 'POST',
    token,
  });
}

export async function resumeWorkflow(baseUrl: string, token: string, runId: string): Promise<void> {
  await apiRequest(baseUrl, `/api/v1/workflows/${runId}/resume`, {
    method: 'POST',
    token,
  });
}

export async function askAssistant(
  baseUrl: string,
  token: string,
  question: string,
): Promise<AssistantReply> {
  const conv = await apiRequest<{ conversation: { id: string } }>(
    baseUrl,
    '/api/v1/conversations',
    {
      method: 'POST',
      token,
      body: { title: question.slice(0, 60) },
    },
  );
  const res = await apiRequest<{ message: AssistantReply }>(
    baseUrl,
    `/api/v1/conversations/${conv.conversation.id}/messages`,
    {
      method: 'POST',
      token,
      body: { content: question },
    },
  );
  return res.message;
}

export async function fetchBillingSnapshot(
  baseUrl: string,
  token: string,
): Promise<BillingSnapshot> {
  return apiRequest(baseUrl, '/api/v1/billing/usage', { token });
}

export async function fetchAuditEvents(
  baseUrl: string,
  token: string,
): Promise<{ events: AuditEvent[] }> {
  return apiRequest(baseUrl, '/api/v1/audit-events', { token });
}
