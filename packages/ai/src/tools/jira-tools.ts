import { z } from 'zod';
import { IntegrationProviderSchema } from '@orbitdesk/contracts';
import type { ToolExecutionContext, ToolRegistry } from './registry.js';

export const JiraListIssuesInputSchema = z
  .object({
    priority: z.string().trim().max(50).optional(),
    status: z.string().trim().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const SearchKnowledgeInputSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
    providers: z.array(IntegrationProviderSchema).optional(),
    limit: z.coerce.number().int().min(1).max(20).default(8),
  })
  .strict();

export const JiraCreateIssueInputSchema = z
  .object({
    projectKey: z
      .string()
      .trim()
      .regex(/^[A-Z][A-Z0-9_]{1,15}$/, 'Invalid Jira project key'),
    summary: z.string().trim().min(3).max(240),
    description: z.string().trim().min(1).max(4000),
    issueType: z.enum(['Task', 'Bug', 'Story']).default('Task'),
    priority: z.enum(['Highest', 'High', 'Medium', 'Low']).default('High'),
    labels: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  })
  .strict();

export const JiraAddCommentInputSchema = z
  .object({
    issueKey: z
      .string()
      .trim()
      .regex(/^[A-Z][A-Z0-9_]+-\d+$/, 'Invalid Jira issue key'),
    body: z.string().trim().min(1).max(4000),
  })
  .strict();

export const JiraUpdateIssueInputSchema = z
  .object({
    issueKey: z
      .string()
      .trim()
      .regex(/^[A-Z][A-Z0-9_]+-\d+$/, 'Invalid Jira issue key'),
    summary: z.string().trim().min(3).max(240).optional(),
    priority: z.enum(['Highest', 'High', 'Medium', 'Low']).optional(),
    labels: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  })
  .strict();

export interface OrbitDeskToolHandlers {
  listJiraIssues: (
    input: z.infer<typeof JiraListIssuesInputSchema>,
    ctx: ToolExecutionContext,
  ) => Promise<unknown>;
  searchKnowledge: (
    input: z.infer<typeof SearchKnowledgeInputSchema>,
    ctx: ToolExecutionContext,
  ) => Promise<unknown>;
  createJiraIssue: (
    input: z.infer<typeof JiraCreateIssueInputSchema>,
    ctx: ToolExecutionContext,
  ) => Promise<unknown>;
  addJiraComment: (
    input: z.infer<typeof JiraAddCommentInputSchema>,
    ctx: ToolExecutionContext,
  ) => Promise<unknown>;
  updateJiraIssue: (
    input: z.infer<typeof JiraUpdateIssueInputSchema>,
    ctx: ToolExecutionContext,
  ) => Promise<unknown>;
}

/**
 * Registers the allowlisted OrbitDesk read and confirmation-gated write tools.
 */
export function registerOrbitDeskTools(
  registry: ToolRegistry,
  handlers: OrbitDeskToolHandlers,
): void {
  registry.register({
    name: 'jira_list_issues',
    version: '1.0.0',
    description: 'List synced Jira issues visible to the authenticated user.',
    inputSchema: JiraListIssuesInputSchema,
    requiredPermission: 'integration:read',
    requiresConfirmation: false,
    timeoutMs: 10_000,
    auditAction: 'tool.jira_list_issues',
    execute: handlers.listJiraIssues,
  });

  registry.register({
    name: 'search_knowledge',
    version: '1.0.0',
    description: 'Search authorized cross-platform knowledge chunks.',
    inputSchema: SearchKnowledgeInputSchema,
    requiredPermission: 'assistant:use',
    requiresConfirmation: false,
    timeoutMs: 10_000,
    auditAction: 'tool.search_knowledge',
    execute: handlers.searchKnowledge,
  });

  registry.register({
    name: 'jira_create_issue',
    version: '1.0.0',
    description: 'Create a follow-up Jira issue (requires explicit human approval).',
    inputSchema: JiraCreateIssueInputSchema,
    requiredPermission: 'workflow:approve',
    requiresConfirmation: true,
    timeoutMs: 15_000,
    auditAction: 'tool.jira_create_issue',
    execute: handlers.createJiraIssue,
  });

  registry.register({
    name: 'jira_add_comment',
    version: '1.0.0',
    description: 'Add a comment to a Jira issue (requires explicit human approval).',
    inputSchema: JiraAddCommentInputSchema,
    requiredPermission: 'workflow:approve',
    requiresConfirmation: true,
    timeoutMs: 15_000,
    auditAction: 'tool.jira_add_comment',
    execute: handlers.addJiraComment,
  });

  registry.register({
    name: 'jira_update_issue',
    version: '1.0.0',
    description: 'Update fields on a Jira issue (requires explicit human approval).',
    inputSchema: JiraUpdateIssueInputSchema,
    requiredPermission: 'workflow:approve',
    requiresConfirmation: true,
    timeoutMs: 15_000,
    auditAction: 'tool.jira_update_issue',
    execute: handlers.updateJiraIssue,
  });
}
