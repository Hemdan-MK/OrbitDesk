import { z } from 'zod';
import { AuthorizationError } from '@orbitdesk/auth';
import {
  ToolConfirmationRequiredError,
  ToolInputValidationError,
  ToolNotFoundError,
  type ToolExecutionContext,
  type ToolRegistry,
} from '../tools/registry.js';

const McpJsonRpcSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]),
  method: z.enum(['tools/list', 'tools/call']),
  params: z.record(z.unknown()).optional(),
});

const McpCallParamsSchema = z.object({
  name: z.string().min(1),
  arguments: z.record(z.unknown()).default({}),
});

export interface McpJsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

/**
 * Dispatches Model Context Protocol (MCP) JSON-RPC 2.0 tool discovery and invocation
 * while enforcing server-derived tenant/actor identity and human-approval policies.
 */
export class McpServerDispatcher {
  constructor(private readonly registry: ToolRegistry) {}

  public async handle(
    rawPayload: unknown,
    trustedCtx: ToolExecutionContext,
  ): Promise<McpJsonRpcResponse> {
    const parsed = McpJsonRpcSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid MCP JSON-RPC request' },
      };
    }

    const req = parsed.data;
    if (req.method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id: req.id,
        result: {
          tools: this.registry.list(),
        },
      };
    }

    const callParams = McpCallParamsSchema.safeParse(req.params ?? {});
    if (!callParams.success) {
      return {
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32602, message: 'Invalid tools/call parameters' },
      };
    }

    try {
      const output = await this.registry.execute(
        callParams.data.name,
        callParams.data.arguments,
        trustedCtx,
      );
      return {
        jsonrpc: '2.0',
        id: req.id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(output) }],
          structuredContent: output,
        },
      };
    } catch (error) {
      if (error instanceof ToolNotFoundError) {
        return { jsonrpc: '2.0', id: req.id, error: { code: -32601, message: error.message } };
      }
      if (error instanceof ToolInputValidationError) {
        return {
          jsonrpc: '2.0',
          id: req.id,
          error: { code: -32602, message: error.message, data: error.issues },
        };
      }
      if (error instanceof AuthorizationError || error instanceof ToolConfirmationRequiredError) {
        return { jsonrpc: '2.0', id: req.id, error: { code: -32003, message: error.message } };
      }
      return {
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32000, message: 'Tool execution failed' },
      };
    }
  }
}
