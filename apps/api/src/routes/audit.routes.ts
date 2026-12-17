import { Router } from 'express';
import type { Pool } from 'pg';
import { PaginationQuerySchema, buildSuccessResponse } from '@orbitdesk/contracts';
import { createAuthMiddleware, requirePermission } from '../middleware/auth.js';
import { listAuditEvents } from '../services/audit.service.js';

export function createAuditRouter(pool: Pool): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(pool);

  router.get('/audit-events', requireAuth, requirePermission('audit:read'), (req, res, next) => {
    void (async () => {
      const { limit } = PaginationQuerySchema.parse(req.query);
      const events = await listAuditEvents(pool, req.auth!.organizationId, limit);
      res.status(200).json(buildSuccessResponse({ events }, req.requestId));
    })().catch(next);
  });

  return router;
}
