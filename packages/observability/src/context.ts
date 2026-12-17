import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContext {
  requestId: string;
  traceId: string;
  organizationId?: string;
  actorUserId?: string;
}

const requestContextStorage = new AsyncLocalStorage<RequestContext>();

/**
 * Executes a callback within an async request/trace context.
 */
export function runWithRequestContext<T>(context: RequestContext, fn: () => T): T {
  return requestContextStorage.run(context, fn);
}

/**
 * Returns the active request context if executing inside one.
 */
export function getRequestContext(): RequestContext | undefined {
  return requestContextStorage.getStore();
}

/**
 * Mutates optional tenant/actor metadata on the active request context.
 */
export function updateRequestContext(
  patch: Partial<Pick<RequestContext, 'organizationId' | 'actorUserId'>>,
): void {
  const store = requestContextStorage.getStore();
  if (!store) {
    return;
  }
  if (patch.organizationId !== undefined) {
    store.organizationId = patch.organizationId;
  }
  if (patch.actorUserId !== undefined) {
    store.actorUserId = patch.actorUserId;
  }
}
