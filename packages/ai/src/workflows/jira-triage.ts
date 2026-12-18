import type { Pool } from 'pg';
import { decryptSecret } from '@orbitdesk/auth';
import type { OrgRole } from '@orbitdesk/contracts';
import {
  JiraClient,
  buildUserPrincipals,
  chunkText,
  formatPgVector,
  normalizeJiraIssue,
  retrieveAuthorizedContext,
  type EmbeddingProvider,
} from '@orbitdesk/integrations';
import type { AppLogger } from '@orbitdesk/observability';
import { analyzeAndRespond } from '../assistant.js';
import type { LlmProvider } from '../provider.js';

export const WORKFLOW_QUEUE_NAME = 'orbitdesk-workflows';

export interface JiraTriageJobPayload {
  workflowRunId: string;
  organizationId: string;
  actorUserId: string;
  actorEmail: string;
  actorRole: OrgRole;
  requestId: string;
}

export interface WorkflowRunnerDeps {
  pool: Pool;
  encryptionMasterKey: string;
  embeddingProvider: EmbeddingProvider;
  llmProvider: LlmProvider;
  logger: AppLogger;
  allowPrivateForTest?: boolean;
}

interface WorkflowRunRow {
  id: string;
  organization_id: string;
  created_by: string;
  workflow_type: string;
  status: string;
  input_json: {
    connectionId?: string;
    jql?: string;
    question?: string;
    projectKey?: string;
    maxResults?: number;
    simulateStep2FailureOnce?: boolean;
  };
}

interface StepRow {
  id: string;
  status: string;
  output_json: Record<string, unknown> | null;
  attempts: number;
}

async function isRunCancelled(pool: Pool, workflowRunId: string): Promise<boolean> {
  const res = await pool.query<{ status: string }>(
    'SELECT status FROM workflow_runs WHERE id = $1 LIMIT 1',
    [workflowRunId],
  );
  return res.rows[0]?.status === 'cancelled';
}

async function updateRunStage(pool: Pool, workflowRunId: string, stage: string): Promise<void> {
  await pool.query(
    `UPDATE workflow_runs SET status = $1, error_message = NULL, updated_at = NOW() WHERE id = $2 AND status != 'cancelled'`,
    [stage, workflowRunId],
  );
}

async function getCompletedStep(
  pool: Pool,
  workflowRunId: string,
  stepName: string,
): Promise<Record<string, unknown> | null> {
  const res = await pool.query<StepRow>(
    `
    SELECT id, status, output_json, attempts
    FROM workflow_steps
    WHERE workflow_run_id = $1 AND step_name = $2
    LIMIT 1
    `,
    [workflowRunId, stepName],
  );
  const row = res.rows[0];
  if (row && row.status === 'completed') {
    return row.output_json ?? {};
  }
  return null;
}

async function markStepRunning(
  pool: Pool,
  organizationId: string,
  workflowRunId: string,
  stepName: string,
  stepOrder: number,
): Promise<number> {
  const res = await pool.query<{ attempts: number }>(
    `
    INSERT INTO workflow_steps (
      organization_id, workflow_run_id, step_name, step_order, status, attempts, started_at
    )
    VALUES ($1, $2, $3, $4, 'running', 1, NOW())
    ON CONFLICT (workflow_run_id, step_name)
    DO UPDATE SET
      status = 'running',
      attempts = workflow_steps.attempts + 1,
      error_message = NULL,
      started_at = NOW()
    RETURNING attempts
    `,
    [organizationId, workflowRunId, stepName, stepOrder],
  );
  return res.rows[0]?.attempts ?? 1;
}

async function markStepCompleted(
  pool: Pool,
  workflowRunId: string,
  stepName: string,
  output: Record<string, unknown>,
): Promise<void> {
  await pool.query(
    `
    UPDATE workflow_steps
    SET status = 'completed', output_json = $1::jsonb, completed_at = NOW()
    WHERE workflow_run_id = $2 AND step_name = $3
    `,
    [JSON.stringify(output), workflowRunId, stepName],
  );
}

async function markStepFailed(
  pool: Pool,
  workflowRunId: string,
  stepName: string,
  errorMessage: string,
): Promise<void> {
  await pool.query(
    `
    UPDATE workflow_steps
    SET status = 'failed', error_message = $1
    WHERE workflow_run_id = $2 AND step_name = $3
    `,
    [errorMessage, workflowRunId, stepName],
  );
}

/**
 * Executes the durable Jira triage workflow with granular lifecycle stages, cancellation checks,
 * and per-step PostgreSQL checkpoints.
 */
export async function executeJiraTriageWorkflow(
  deps: WorkflowRunnerDeps,
  job: JiraTriageJobPayload,
): Promise<{ status: string }> {
  const startedAt = Date.now();
  const runRes = await deps.pool.query<WorkflowRunRow>(
    `
    SELECT id, organization_id, created_by, workflow_type, status, input_json
    FROM workflow_runs
    WHERE id = $1 AND organization_id = $2
    LIMIT 1
    `,
    [job.workflowRunId, job.organizationId],
  );

  const run = runRes.rows[0];
  if (!run) {
    throw new Error('Workflow run not found');
  }
  if (run.status === 'cancelled') {
    return { status: 'cancelled' };
  }

  await updateRunStage(deps.pool, run.id, 'retrieving_context');

  try {
    // Step 1: Fetch unresolved high-priority Jira issues
    let step1Output = await getCompletedStep(deps.pool, run.id, 'fetch_jira_issues');
    if (!step1Output) {
      await markStepRunning(deps.pool, run.organization_id, run.id, 'fetch_jira_issues', 1);
      try {
        const connRes = run.input_json.connectionId
          ? await deps.pool.query<{ id: string; base_url: string; encrypted_credentials: string }>(
              `
              SELECT id, base_url, encrypted_credentials
              FROM integration_connections
              WHERE id = $1 AND organization_id = $2 AND provider = 'jira'
              LIMIT 1
              `,
              [run.input_json.connectionId, run.organization_id],
            )
          : await deps.pool.query<{ id: string; base_url: string; encrypted_credentials: string }>(
              `
              SELECT id, base_url, encrypted_credentials
              FROM integration_connections
              WHERE organization_id = $1 AND provider = 'jira' AND status = 'active'
              ORDER BY updated_at DESC
              LIMIT 1
              `,
              [run.organization_id],
            );

        const conn = connRes.rows[0];
        if (!conn) {
          throw new Error('No active Jira connection found for organization');
        }

        const creds = JSON.parse(
          decryptSecret(conn.encrypted_credentials, deps.encryptionMasterKey),
        ) as Record<string, string>;

        const safeProjectKey =
          typeof run.input_json.projectKey === 'string' &&
          /^[A-Z][A-Z0-9_]{0,19}$/.test(run.input_json.projectKey.trim().toUpperCase())
            ? run.input_json.projectKey.trim().toUpperCase()
            : undefined;

        const jiraClient = new JiraClient({ allowPrivateForTest: deps.allowPrivateForTest });
        const jiraAuth = {
          baseUrl: conn.base_url,
          email: creds.email,
          apiToken: creds.apiToken,
          accessToken: creds.accessToken,
        };
        const defaultJql = safeProjectKey
          ? `project = "${safeProjectKey}" AND resolution = Unresolved ORDER BY priority DESC, updated DESC`
          : 'resolution = Unresolved ORDER BY priority DESC, updated DESC';

        let rawIssues = await jiraClient.searchIssues(
          jiraAuth,
          run.input_json.jql ?? defaultJql,
          run.input_json.maxResults ?? 20,
        );

        if (rawIssues.length === 0 && !run.input_json.jql && safeProjectKey) {
          rawIssues = await jiraClient.searchIssues(
            jiraAuth,
            `project = "${safeProjectKey}" ORDER BY updated DESC`,
            run.input_json.maxResults ?? 20,
          );
        }

        const normalized = rawIssues.map((issue) =>
          normalizeJiraIssue(issue, conn.base_url, run.organization_id),
        );

        const chunkPlans = normalized.map((item) => ({
          item,
          chunks: chunkText(item.content, {
            maxChars: 600,
            overlapChars: 80,
            sectionTitle: item.title,
          }),
        }));
        const allTexts = chunkPlans.flatMap((p) => p.chunks.map((c) => c.content));
        const embeddings =
          allTexts.length > 0
            ? await deps.embeddingProvider.embed(allTexts, { taskType: 'RETRIEVAL_DOCUMENT' })
            : [];
        let cursor = 0;

        const client = await deps.pool.connect();
        try {
          await client.query('BEGIN');
          for (const plan of chunkPlans) {
            const itemRes = await client.query<{ id: string }>(
              `
              INSERT INTO external_items (
                organization_id, connection_id, provider, item_type, external_id, title, content,
                status, priority, url, visibility, allowed_principals, metadata_json, source_updated_at, synced_at
              )
              VALUES ($1, $2, 'jira', $3, $4, $5, $6, $7, $8, $9, $10, $11::text[], $12::jsonb, $13, NOW())
              ON CONFLICT (organization_id, provider, external_id)
              DO UPDATE SET
                title = EXCLUDED.title,
                content = EXCLUDED.content,
                status = EXCLUDED.status,
                priority = EXCLUDED.priority,
                url = EXCLUDED.url,
                visibility = EXCLUDED.visibility,
                allowed_principals = EXCLUDED.allowed_principals,
                synced_at = NOW()
              RETURNING id
              `,
              [
                run.organization_id,
                conn.id,
                plan.item.itemType,
                plan.item.externalId,
                plan.item.title,
                plan.item.content,
                plan.item.status,
                plan.item.priority,
                plan.item.url,
                plan.item.visibility,
                plan.item.allowedPrincipals,
                JSON.stringify(plan.item.metadata),
                plan.item.sourceUpdatedAt,
              ],
            );
            const externalItemId = itemRes.rows[0]!.id;
            await client.query('DELETE FROM knowledge_chunks WHERE external_item_id = $1', [
              externalItemId,
            ]);
            for (const chunk of plan.chunks) {
              const vec = embeddings[cursor++];
              if (!vec) throw new Error('Embedding mismatch');
              await client.query(
                `
                INSERT INTO knowledge_chunks (
                  organization_id, external_item_id, provider, chunk_index, content,
                  source_ref, section_title, visibility, allowed_principals, embedding, metadata_json
                )
                VALUES ($1, $2, 'jira', $3, $4, $5, $6, $7, $8::text[], $9::vector, $10::jsonb)
                `,
                [
                  run.organization_id,
                  externalItemId,
                  chunk.chunkIndex,
                  chunk.content,
                  plan.item.externalId,
                  chunk.sectionTitle ?? plan.item.title,
                  plan.item.visibility,
                  plan.item.allowedPrincipals,
                  formatPgVector(vec),
                  JSON.stringify({ url: plan.item.url }),
                ],
              );
            }
          }
          await client.query(
            'UPDATE integration_connections SET last_synced_at = NOW(), updated_at = NOW() WHERE id = $1',
            [conn.id],
          );
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }

        step1Output = {
          syncedCount: normalized.length,
          issueKeys: normalized.map((i) => i.externalId),
          issueTitles: normalized.slice(0, 6).map((i) => `${i.externalId}: ${i.title}`),
        };
        await markStepCompleted(deps.pool, run.id, 'fetch_jira_issues', step1Output);
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed fetching Jira issues';
        await markStepFailed(deps.pool, run.id, 'fetch_jira_issues', msg);
        throw error;
      }
    }

    if (await isRunCancelled(deps.pool, run.id)) {
      return { status: 'cancelled' };
    }

    // Step 2: Analyze recurring problems & generate structured evidence-backed report
    await updateRunStage(deps.pool, run.id, 'analyzing');
    let step2Output = await getCompletedStep(deps.pool, run.id, 'analyze_recurring_problems');
    if (!step2Output) {
      const attempt = await markStepRunning(
        deps.pool,
        run.organization_id,
        run.id,
        'analyze_recurring_problems',
        2,
      );
      try {
        if (run.input_json.simulateStep2FailureOnce && attempt === 1) {
          throw new Error('Simulated transient AI analysis failure');
        }

        const safeProjectKey =
          typeof run.input_json.projectKey === 'string' &&
          /^[A-Z][A-Z0-9_]{0,19}$/.test(run.input_json.projectKey.trim().toUpperCase())
            ? run.input_json.projectKey.trim().toUpperCase()
            : undefined;
        const question =
          run.input_json.question ??
          `Triage unresolved Jira issues${safeProjectKey ? ` in project ${safeProjectKey}` : ''}, summarize recurring problems or active work across all priorities (highlighting highest/high first), and propose concrete follow-up Jira tasks.`;
        const principals = buildUserPrincipals({
          organizationId: job.organizationId,
          userId: job.actorUserId,
          email: job.actorEmail,
          role: job.actorRole,
        });

        const issueKeys = Array.isArray(step1Output.issueKeys)
          ? (step1Output.issueKeys as string[])
          : [];
        const issueTitles = Array.isArray(step1Output.issueTitles)
          ? (step1Output.issueTitles as string[]).join('; ')
          : '';

        const directJiraPassages =
          issueKeys.length > 0
            ? (
                await deps.pool.query<{
                  chunk_id: string;
                  external_item_id: string;
                  source_ref: string;
                  title: string;
                  content: string;
                  section_title: string | null;
                  url: string | null;
                  status: string | null;
                  priority: string | null;
                }>(
                  `
                  SELECT kc.id AS chunk_id, kc.external_item_id, kc.source_ref, ei.title,
                         kc.content, kc.section_title, ei.url, ei.status, ei.priority
                  FROM knowledge_chunks kc
                  JOIN external_items ei ON ei.id = kc.external_item_id AND ei.organization_id = kc.organization_id
                  WHERE kc.organization_id = $1
                    AND kc.provider = 'jira'
                    AND kc.source_ref = ANY($3::text[])
                    AND (kc.visibility = 'org' OR kc.allowed_principals && $2::text[])
                  ORDER BY ei.synced_at DESC, kc.chunk_index ASC
                  LIMIT 12
                  `,
                  [job.organizationId, principals, issueKeys],
                )
              ).rows.map((r) => ({
                chunkId: r.chunk_id,
                externalItemId: r.external_item_id,
                provider: 'jira' as const,
                sourceRef: r.source_ref,
                title: r.title,
                content: r.content,
                sectionTitle: r.section_title,
                url: r.url,
                status: r.status,
                priority: r.priority,
                score: 0.85,
              }))
            : [];

        const [qEmbed] = await deps.embeddingProvider.embed(
          [`${question}${issueTitles ? ` Related Jira issues: ${issueTitles}` : ''}`],
          { taskType: 'RETRIEVAL_QUERY' },
        );

        const fallbackJiraPassages =
          directJiraPassages.length === 0
            ? await retrieveAuthorizedContext(deps.pool, {
                organizationId: job.organizationId,
                userPrincipals: principals,
                query: question,
                queryEmbedding: qEmbed ?? [],
                providers: ['jira'],
                limit: 12,
              })
            : [];

        const jiraPassages =
          directJiraPassages.length > 0 ? directJiraPassages : fallbackJiraPassages;

        const crossPlatformPassages = await retrieveAuthorizedContext(deps.pool, {
          organizationId: job.organizationId,
          userPrincipals: principals,
          query: `${question}${issueTitles ? ` Related Jira issues: ${issueTitles}` : ''}`,
          queryEmbedding: qEmbed ?? [],
          providers: ['slack', 'google_drive', 'github'],
          limit: 4,
        });

        const passages = [...jiraPassages, ...crossPlatformPassages];

        const analysis = await analyzeAndRespond({
          question,
          passages,
          provider: deps.llmProvider,
        });

        step2Output = {
          answer: analysis.answer,
          recurringThemes: analysis.recurringThemes,
          verifiedFacts: analysis.verifiedFacts,
          inferences: analysis.inferences,
          recommendations: analysis.recommendations,
          unknowns: analysis.unknowns,
          citations: analysis.citations,
          proposedActions: analysis.proposedActions,
          abstained: analysis.abstained,
          model: analysis.model,
        };
        await markStepCompleted(deps.pool, run.id, 'analyze_recurring_problems', step2Output);
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed analyzing recurring problems';
        await markStepFailed(deps.pool, run.id, 'analyze_recurring_problems', msg);
        throw error;
      }
    }

    if (await isRunCancelled(deps.pool, run.id)) {
      return { status: 'cancelled' };
    }

    // Step 3: Propose follow-up Jira tasks for human approval
    await updateRunStage(deps.pool, run.id, 'preparing_actions');
    let step3Output = await getCompletedStep(deps.pool, run.id, 'propose_followup_actions');
    if (!step3Output) {
      await markStepRunning(deps.pool, run.organization_id, run.id, 'propose_followup_actions', 3);
      try {
        const proposed = Array.isArray(step2Output.proposedActions)
          ? (step2Output.proposedActions as Array<{
              toolName: string;
              rationale: string;
              arguments: Record<string, unknown>;
            }>)
          : [];

        const executionIds: string[] = [];
        for (let i = 0; i < proposed.length; i++) {
          const action = proposed[i]!;
          const args = {
            ...action.arguments,
            ...(run.input_json.projectKey ? { projectKey: run.input_json.projectKey } : {}),
          };
          const idemKey = `wf-${run.id}-${i}`;

          const execRes = await deps.pool.query<{ id: string }>(
            `
            INSERT INTO tool_executions (
              organization_id, workflow_run_id, requested_by, tool_name, input_json,
              status, confirmation_status, idempotency_key, expires_at
            )
            VALUES ($1, $2, $3, $4, $5::jsonb, 'pending_approval', 'pending', $6, NOW() + INTERVAL '24 hours')
            ON CONFLICT (organization_id, idempotency_key)
            DO UPDATE SET workflow_run_id = EXCLUDED.workflow_run_id
            RETURNING id
            `,
            [
              run.organization_id,
              run.id,
              job.actorUserId,
              action.toolName,
              JSON.stringify(args),
              idemKey,
            ],
          );
          if (execRes.rows[0]) {
            executionIds.push(execRes.rows[0].id);
          }
        }

        step3Output = { proposedExecutionIds: executionIds };
        await markStepCompleted(deps.pool, run.id, 'propose_followup_actions', step3Output);

        const nextStatus = executionIds.length > 0 ? 'awaiting_approval' : 'completed';
        const latencyMs = Math.max(0, Date.now() - startedAt);
        await deps.pool.query(
          `
          UPDATE workflow_runs
          SET status = $1, summary_json = $2::jsonb, latency_ms = $3, updated_at = NOW(),
              completed_at = CASE WHEN $1 = 'completed' THEN NOW() ELSE NULL END
          WHERE id = $4 AND status != 'cancelled'
          `,
          [nextStatus, JSON.stringify(step2Output), latencyMs, run.id],
        );

        await deps.pool.query(
          `
          INSERT INTO audit_events (organization_id, actor_user_id, action, resource_type, resource_id, request_id, metadata_json)
          VALUES ($1, $2, $3, 'workflow_run', $4, $5, $6::jsonb)
          `,
          [
            run.organization_id,
            job.actorUserId,
            nextStatus === 'awaiting_approval'
              ? 'workflow.awaiting_approval'
              : 'workflow.completed',
            run.id,
            job.requestId,
            JSON.stringify({ proposedCount: executionIds.length, latencyMs }),
          ],
        );

        return { status: nextStatus };
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed proposing actions';
        await markStepFailed(deps.pool, run.id, 'propose_followup_actions', msg);
        throw error;
      }
    }

    // Step 4: Finalize once all proposed actions are resolved (confirmed/rejected)
    const pendingRes = await deps.pool.query<{ count: string }>(
      `
      SELECT COUNT(*)::text AS count
      FROM tool_executions
      WHERE workflow_run_id = $1 AND status IN ('pending_approval', 'running')
      `,
      [run.id],
    );
    const pendingCount = Number(pendingRes.rows[0]?.count ?? '0');

    if (pendingCount > 0) {
      await updateRunStage(deps.pool, run.id, 'awaiting_approval');
      return { status: 'awaiting_approval' };
    }

    await markStepRunning(deps.pool, run.organization_id, run.id, 'finalize_approvals', 4);
    await markStepCompleted(deps.pool, run.id, 'finalize_approvals', { finalized: true });
    const totalLatencyMs = Math.max(0, Date.now() - startedAt);
    await deps.pool.query(
      `
      UPDATE workflow_runs
      SET status = 'completed', summary_json = $1::jsonb, latency_ms = $2, updated_at = NOW(), completed_at = NOW()
      WHERE id = $3 AND status != 'cancelled'
      `,
      [JSON.stringify(step2Output), totalLatencyMs, run.id],
    );

    await deps.pool.query(
      `
      INSERT INTO audit_events (organization_id, actor_user_id, action, resource_type, resource_id, request_id, metadata_json)
      VALUES ($1, $2, 'workflow.completed', 'workflow_run', $3, $4, '{}'::jsonb)
      `,
      [run.organization_id, job.actorUserId, run.id, job.requestId],
    );

    return { status: 'completed' };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : 'Workflow failed';
    deps.logger.error({ workflowRunId: run.id, err: errMsg }, 'Workflow execution failed');
    await deps.pool.query(
      `UPDATE workflow_runs SET status = 'failed', error_message = $1, updated_at = NOW() WHERE id = $2 AND status != 'cancelled'`,
      [errMsg, run.id],
    );
    throw error;
  }
}
