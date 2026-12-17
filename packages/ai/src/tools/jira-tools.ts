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

export const JiraGetIssueInputSchema = z
  .object({
    issueKey: z
      .string()
      .trim()
      .regex(/^[A-Z][A-Z0-9_]+-\d+$/, 'Invalid Jira issue key'),
  })
  .strict();

export const SearchKnowledgeInputSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
    providers: z.array(IntegrationProviderSchema).optional(),
    limit: z.coerce.number().int().min(1).max(20).default(8),
  })
  .strict();

export const ProviderSearchInputSchema = z
  .object({
    query: z.string().trim().min(1).max(500),
    limit: z.coerce.number().int().min(1).max(20).default(8),
  })
  .strict();

export const ProviderGetByRefInputSchema = z
  .object({
    ref: z.string().trim().min(1).max(240),
  })
  .strict();

export const GitHubRepoInputSchema = z
  .object({
    owner: z.string().trim().min(1).max(120),
    repo: z.string().trim().min(1).max(120),
  })
  .strict();

export const GitHubPullRequestInputSchema = z
  .object({
    owner: z.string().trim().min(1).max(120),
    repo: z.string().trim().min(1).max(120),
    pullNumber: z.coerce.number().int().min(1),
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
  getJiraIssue?: (
    input: z.infer<typeof JiraGetIssueInputSchema>,
    ctx: ToolExecutionContext,
  ) => Promise<unknown>;
  searchKnowledge: (
    input: z.infer<typeof SearchKnowledgeInputSchema>,
    ctx: ToolExecutionContext,
  ) => Promise<unknown>;
  getItemByRef?: (
    provider: 'slack' | 'google_drive' | 'github',
    ref: string,
    ctx: ToolExecutionContext,
  ) => Promise<unknown>;
  getGitHubRepository?: (
    input: z.infer<typeof GitHubRepoInputSchema>,
    ctx: ToolExecutionContext,
  ) => Promise<unknown>;
  getGitHubPullRequest?: (
    input: z.infer<typeof GitHubPullRequestInputSchema>,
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
 * Registers allowlisted OrbitDesk MCP tools across Jira, Slack, Google Drive, and GitHub,
 * maintaining backward-compatible aliases and strict human-approval enforcement for writes.
 */
export function registerOrbitDeskTools(
  registry: ToolRegistry,
  handlers: OrbitDeskToolHandlers,
): void {
  // Jira tools (canonical dot-namespaced + underscore aliases)
  for (const name of ['jira.search_issues', 'jira_list_issues'] as const) {
    registry.register({
      name,
      version: '1.0.0',
      description: 'Search synced Jira issues visible to the authenticated user.',
      inputSchema: JiraListIssuesInputSchema,
      requiredPermission: 'integration:read',
      requiresConfirmation: false,
      timeoutMs: 10_000,
      auditAction: 'tool.jira.search_issues',
      execute: handlers.listJiraIssues,
    });
  }

  registry.register({
    name: 'jira.get_issue',
    version: '1.0.0',
    description: 'Fetch a single authorized Jira issue by key.',
    inputSchema: JiraGetIssueInputSchema,
    requiredPermission: 'integration:read',
    requiresConfirmation: false,
    timeoutMs: 10_000,
    auditAction: 'tool.jira.get_issue',
    execute: async (input, ctx) => {
      if (handlers.getJiraIssue) {
        return handlers.getJiraIssue(input, ctx);
      }
      return handlers.searchKnowledge(
        { query: input.issueKey, providers: ['jira'], limit: 3 },
        ctx,
      );
    },
  });

  for (const name of ['jira.create_issue', 'jira_create_issue'] as const) {
    registry.register({
      name,
      version: '1.0.0',
      description: 'Create a follow-up Jira issue (requires explicit human approval).',
      inputSchema: JiraCreateIssueInputSchema,
      requiredPermission: 'workflow:approve',
      requiresConfirmation: true,
      timeoutMs: 15_000,
      auditAction: 'tool.jira.create_issue',
      execute: handlers.createJiraIssue,
    });
  }

  for (const name of ['jira.add_comment', 'jira_add_comment'] as const) {
    registry.register({
      name,
      version: '1.0.0',
      description: 'Add a comment to a Jira issue (requires explicit human approval).',
      inputSchema: JiraAddCommentInputSchema,
      requiredPermission: 'workflow:approve',
      requiresConfirmation: true,
      timeoutMs: 15_000,
      auditAction: 'tool.jira.add_comment',
      execute: handlers.addJiraComment,
    });
  }

  for (const name of ['jira.update_issue', 'jira_update_issue'] as const) {
    registry.register({
      name,
      version: '1.0.0',
      description: 'Update fields on a Jira issue (requires explicit human approval).',
      inputSchema: JiraUpdateIssueInputSchema,
      requiredPermission: 'workflow:approve',
      requiresConfirmation: true,
      timeoutMs: 15_000,
      auditAction: 'tool.jira.update_issue',
      execute: handlers.updateJiraIssue,
    });
  }

  // Cross-platform knowledge search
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

  // Slack tools
  registry.register({
    name: 'slack.search_messages',
    version: '1.0.0',
    description: 'Search authorized Slack channel messages.',
    inputSchema: ProviderSearchInputSchema,
    requiredPermission: 'assistant:use',
    requiresConfirmation: false,
    timeoutMs: 10_000,
    auditAction: 'tool.slack.search_messages',
    execute: (input, ctx) => handlers.searchKnowledge({ ...input, providers: ['slack'] }, ctx),
  });

  registry.register({
    name: 'slack.get_thread',
    version: '1.0.0',
    description: 'Retrieve an authorized Slack channel digest or thread reference.',
    inputSchema: ProviderGetByRefInputSchema,
    requiredPermission: 'integration:read',
    requiresConfirmation: false,
    timeoutMs: 10_000,
    auditAction: 'tool.slack.get_thread',
    execute: async (input, ctx) =>
      handlers.getItemByRef
        ? handlers.getItemByRef('slack', input.ref, ctx)
        : handlers.searchKnowledge({ query: input.ref, providers: ['slack'], limit: 3 }, ctx),
  });

  // Google Drive tools
  registry.register({
    name: 'drive.search_documents',
    version: '1.0.0',
    description: 'Search authorized Google Drive documents.',
    inputSchema: ProviderSearchInputSchema,
    requiredPermission: 'assistant:use',
    requiresConfirmation: false,
    timeoutMs: 10_000,
    auditAction: 'tool.drive.search_documents',
    execute: (input, ctx) =>
      handlers.searchKnowledge({ ...input, providers: ['google_drive'] }, ctx),
  });

  registry.register({
    name: 'drive.get_document',
    version: '1.0.0',
    description: 'Retrieve an authorized Google Drive document by reference.',
    inputSchema: ProviderGetByRefInputSchema,
    requiredPermission: 'integration:read',
    requiresConfirmation: false,
    timeoutMs: 10_000,
    auditAction: 'tool.drive.get_document',
    execute: async (input, ctx) =>
      handlers.getItemByRef
        ? handlers.getItemByRef('google_drive', input.ref, ctx)
        : handlers.searchKnowledge(
            { query: input.ref, providers: ['google_drive'], limit: 3 },
            ctx,
          ),
  });

  // GitHub tools
  registry.register({
    name: 'github.get_repository',
    version: '1.0.0',
    description: 'Fetch metadata and README context for an authorized GitHub repository.',
    inputSchema: GitHubRepoInputSchema,
    requiredPermission: 'integration:read',
    requiresConfirmation: false,
    timeoutMs: 10_000,
    auditAction: 'tool.github.get_repository',
    execute: async (input, ctx) => {
      if (handlers.getGitHubRepository) {
        return handlers.getGitHubRepository(input, ctx);
      }
      return handlers.searchKnowledge(
        { query: `${input.owner}/${input.repo}`, providers: ['github'], limit: 5 },
        ctx,
      );
    },
  });

  registry.register({
    name: 'github.get_pull_request',
    version: '1.0.0',
    description: 'Fetch details for an authorized GitHub pull request.',
    inputSchema: GitHubPullRequestInputSchema,
    requiredPermission: 'integration:read',
    requiresConfirmation: false,
    timeoutMs: 10_000,
    auditAction: 'tool.github.get_pull_request',
    execute: async (input, ctx) => {
      if (handlers.getGitHubPullRequest) {
        return handlers.getGitHubPullRequest(input, ctx);
      }
      return handlers.searchKnowledge(
        {
          query: `${input.owner}/${input.repo}#${input.pullNumber}`,
          providers: ['github'],
          limit: 5,
        },
        ctx,
      );
    },
  });
}
