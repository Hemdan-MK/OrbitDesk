import type { z } from 'zod';
import { assertPermission, type Permission } from '@orbitdesk/auth';
import type { OrgRole } from '@orbitdesk/contracts';

export interface ToolExecutionContext {
  organizationId: string;
  actorUserId: string;
  actorEmail: string;
  role: OrgRole;
  requestId: string;
  confirmed: boolean;
}

export interface ToolDefinition<TInput extends z.ZodTypeAny = z.ZodTypeAny, TOutput = unknown> {
  name: string;
  version: string;
  description: string;
  inputSchema: TInput;
  requiredPermission: Permission;
  requiresConfirmation: boolean;
  timeoutMs: number;
  auditAction: string;
  execute: (input: z.infer<TInput>, ctx: ToolExecutionContext) => Promise<TOutput>;
}

export class ToolNotFoundError extends Error {
  constructor(toolName: string) {
    super(`Tool "${toolName}" is not in the allowlist`);
    this.name = 'ToolNotFoundError';
  }
}

export class ToolInputValidationError extends Error {
  constructor(
    public readonly toolName: string,
    public readonly issues: Array<{ path: string; message: string }>,
  ) {
    super(`Invalid arguments for tool "${toolName}"`);
    this.name = 'ToolInputValidationError';
  }
}

export class ToolConfirmationRequiredError extends Error {
  constructor(toolName: string) {
    super(`Tool "${toolName}" requires explicit human approval before execution`);
    this.name = 'ToolConfirmationRequiredError';
  }
}

/**
 * Allowlisted tool registry enforcing Zod argument validation, server-side RBAC,
 * mandatory confirmation for write tools, and bounded execution timeouts.
 */
export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition<z.ZodTypeAny, unknown>>();

  public register<TInput extends z.ZodTypeAny, TOutput>(
    definition: ToolDefinition<TInput, TOutput>,
  ): void {
    this.tools.set(definition.name, definition as unknown as ToolDefinition<z.ZodTypeAny, unknown>);
  }

  public get(name: string): ToolDefinition<z.ZodTypeAny, unknown> | undefined {
    return this.tools.get(name);
  }

  public list(): Array<{
    name: string;
    version: string;
    description: string;
    requiredPermission: Permission;
    requiresConfirmation: boolean;
  }> {
    return Array.from(this.tools.values()).map((tool) => ({
      name: tool.name,
      version: tool.version,
      description: tool.description,
      requiredPermission: tool.requiredPermission,
      requiresConfirmation: tool.requiresConfirmation,
    }));
  }

  public validateInput(name: string, rawArgs: unknown): unknown {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new ToolNotFoundError(name);
    }
    const parsed = tool.inputSchema.safeParse(rawArgs);
    if (!parsed.success) {
      throw new ToolInputValidationError(
        name,
        parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      );
    }
    return parsed.data;
  }

  public async execute(
    name: string,
    rawArgs: unknown,
    ctx: ToolExecutionContext,
  ): Promise<unknown> {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new ToolNotFoundError(name);
    }

    assertPermission(ctx.role, tool.requiredPermission);
    if (tool.requiresConfirmation && !ctx.confirmed) {
      throw new ToolConfirmationRequiredError(name);
    }

    const validatedArgs = this.validateInput(name, rawArgs);

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        tool.execute(validatedArgs, ctx),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`Tool "${name}" timed out after ${tool.timeoutMs}ms`));
          }, tool.timeoutMs);
        }),
      ]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
}
