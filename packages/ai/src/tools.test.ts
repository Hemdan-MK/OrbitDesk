import { describe, expect, it, vi } from 'vitest';
import {
  McpServerDispatcher,
  ToolRegistry,
  registerOrbitDeskTools,
  type ToolExecutionContext,
} from './index.js';

describe('@orbitdesk/ai MCP & ToolRegistry', () => {
  const managerCtx: ToolExecutionContext = {
    organizationId: 'org-1',
    actorUserId: 'user-1',
    actorEmail: 'mgr@acme.test',
    role: 'manager',
    requestId: 'req-1',
    confirmed: false,
  };

  function setupRegistry() {
    const createJiraIssue = vi.fn(async () => ({ key: 'OPS-999' }));
    const listJiraIssues = vi.fn(async () => [{ key: 'OPS-101' }]);
    const registry = new ToolRegistry();
    registerOrbitDeskTools(registry, {
      listJiraIssues,
      searchKnowledge: async () => [],
      createJiraIssue,
      addJiraComment: async () => ({ id: 'c1' }),
      updateJiraIssue: async () => ({ key: 'OPS-101', updated: true }),
    });
    return { registry, createJiraIssue, listJiraIssues };
  }

  it('allows read tools without confirmation and blocks unconfirmed writes via MCP', async () => {
    const { registry, createJiraIssue, listJiraIssues } = setupRegistry();
    const mcp = new McpServerDispatcher(registry);

    const listResp = await mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, managerCtx);
    expect(listResp.error).toBeUndefined();

    const readResp = await mcp.handle(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'jira_list_issues', arguments: { limit: 5 } },
      },
      managerCtx,
    );
    expect(readResp.error).toBeUndefined();
    expect(listJiraIssues).toHaveBeenCalledTimes(1);

    const unconfirmedWrite = await mcp.handle(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'jira_create_issue',
          arguments: {
            projectKey: 'OPS',
            summary: 'Fix webhook retries',
            description: 'Add backoff',
          },
        },
      },
      managerCtx,
    );
    expect(unconfirmedWrite.error?.code).toBe(-32003);
    expect(createJiraIssue).not.toHaveBeenCalled();

    const confirmedWrite = await mcp.handle(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'jira_create_issue',
          arguments: {
            projectKey: 'OPS',
            summary: 'Fix webhook retries',
            description: 'Add backoff',
          },
        },
      },
      { ...managerCtx, confirmed: true },
    );
    expect(confirmedWrite.error).toBeUndefined();
    expect(createJiraIssue).toHaveBeenCalledTimes(1);
  });

  it('rejects unlisted tools, malformed arguments, and unauthorized roles', async () => {
    const { registry } = setupRegistry();
    const mcp = new McpServerDispatcher(registry);

    const unknown = await mcp.handle(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'drop_database', arguments: {} },
      },
      { ...managerCtx, confirmed: true },
    );
    expect(unknown.error?.code).toBe(-32601);

    const badArgs = await mcp.handle(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'jira_create_issue',
          arguments: { projectKey: 'invalid-lowercase', summary: 'x', description: 'y' },
        },
      },
      { ...managerCtx, confirmed: true },
    );
    expect(badArgs.error?.code).toBe(-32602);

    const memberDenied = await mcp.handle(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'jira_create_issue',
          arguments: {
            projectKey: 'OPS',
            summary: 'Unauthorized task',
            description: 'Should fail RBAC',
          },
        },
      },
      { ...managerCtx, role: 'member', confirmed: true },
    );
    expect(memberDenied.error?.code).toBe(-32003);
  });
});
