import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { generateOpaqueToken, hashToken } from '@orbitdesk/auth';
import {
  AcceptInvitationRequestSchema,
  CreateInvitationRequestSchema,
  CreateOrganizationRequestSchema,
  UpdateMemberRoleRequestSchema,
  UpdateOrganizationRequestSchema,
  buildSuccessResponse,
} from '@orbitdesk/contracts';
import { AppError } from '../errors.js';
import { createAuthMiddleware, requirePermission } from '../middleware/auth.js';
import { recordAuditEvent } from '../services/audit.service.js';

const OrganizationIdParamSchema = z.object({
  organizationId: z.string().uuid(),
});

const MemberParamSchema = z.object({
  organizationId: z.string().uuid(),
  userId: z.string().uuid(),
});

const InvitationParamSchema = z.object({
  organizationId: z.string().uuid(),
  invitationId: z.string().uuid(),
});

function buildSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'org'}-${randomUUID().slice(0, 8)}`;
}

export function createOrganizationsRouter(pool: Pool): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(pool);

  router.get('/organizations', requireAuth, (req, res, next) => {
    void (async () => {
      const result = await pool.query<{
        id: string;
        name: string;
        slug: string;
        role: string;
      }>(
        `
        SELECT o.id, o.name, o.slug, m.role
        FROM memberships m
        JOIN organizations o ON o.id = m.organization_id
        WHERE m.user_id = $1 AND m.status = 'active'
        ORDER BY o.created_at ASC
        `,
        [req.auth!.userId],
      );

      res.status(200).json(
        buildSuccessResponse(
          {
            organizations: result.rows,
            activeOrganizationId: req.auth!.organizationId,
          },
          req.requestId,
        ),
      );
    })().catch(next);
  });

  router.post('/organizations', requireAuth, (req, res, next) => {
    void (async () => {
      const input = CreateOrganizationRequestSchema.parse(req.body);
      const auth = req.auth!;
      const client = await pool.connect();

      try {
        await client.query('BEGIN');
        const orgResult = await client.query<{ id: string; name: string; slug: string }>(
          `
          INSERT INTO organizations (name, slug)
          VALUES ($1, $2)
          RETURNING id, name, slug
          `,
          [input.name, buildSlug(input.name)],
        );
        const org = orgResult.rows[0]!;

        await client.query(
          `
          INSERT INTO memberships (organization_id, user_id, role, status)
          VALUES ($1, $2, 'owner', 'active')
          `,
          [org.id, auth.userId],
        );

        await client.query(
          `
          UPDATE sessions
          SET active_organization_id = $1
          WHERE id = $2 AND user_id = $3
          `,
          [org.id, auth.sessionId, auth.userId],
        );

        await recordAuditEvent(client, {
          organizationId: org.id,
          actorUserId: auth.userId,
          action: 'organization.create',
          resourceType: 'organization',
          resourceId: org.id,
          requestId: req.requestId,
        });

        await client.query('COMMIT');
        res.status(201).json(
          buildSuccessResponse(
            {
              organization: { ...org, role: 'owner' as const },
            },
            req.requestId,
          ),
        );
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    })().catch(next);
  });

  router.patch(
    '/organizations/:organizationId',
    requireAuth,
    requirePermission('org:manage'),
    (req, res, next) => {
      void (async () => {
        const { organizationId } = OrganizationIdParamSchema.parse(req.params);
        if (organizationId !== req.auth!.organizationId) {
          throw new AppError(404, 'NOT_FOUND', 'Organization not found in active context');
        }
        const input = UpdateOrganizationRequestSchema.parse(req.body);
        const updated = await pool.query<{ id: string; name: string; slug: string }>(
          `
          UPDATE organizations
          SET name = $1, updated_at = NOW()
          WHERE id = $2
          RETURNING id, name, slug
          `,
          [input.name, organizationId],
        );
        const org = updated.rows[0];
        if (!org) {
          throw new AppError(404, 'NOT_FOUND', 'Organization not found');
        }

        await recordAuditEvent(pool, {
          organizationId,
          actorUserId: req.auth!.userId,
          action: 'organization.update',
          resourceType: 'organization',
          resourceId: organizationId,
          requestId: req.requestId,
          metadata: { name: org.name },
        });

        res.status(200).json(buildSuccessResponse({ organization: org }, req.requestId));
      })().catch(next);
    },
  );

  router.post('/organizations/:organizationId/switch', requireAuth, (req, res, next) => {
    void (async () => {
      const { organizationId } = OrganizationIdParamSchema.parse(req.params);
      const auth = req.auth!;

      const membershipResult = await pool.query<{
        id: string;
        name: string;
        slug: string;
        role: 'owner' | 'admin' | 'manager' | 'member';
      }>(
        `
        SELECT o.id, o.name, o.slug, m.role
        FROM memberships m
        JOIN organizations o ON o.id = m.organization_id
        WHERE m.organization_id = $1 AND m.user_id = $2 AND m.status = 'active'
        LIMIT 1
        `,
        [organizationId, auth.userId],
      );

      const membership = membershipResult.rows[0];
      if (!membership) {
        throw new AppError(404, 'NOT_FOUND', 'Organization membership not found');
      }

      await pool.query(
        'UPDATE sessions SET active_organization_id = $1 WHERE id = $2 AND user_id = $3',
        [organizationId, auth.sessionId, auth.userId],
      );

      await recordAuditEvent(pool, {
        organizationId,
        actorUserId: auth.userId,
        action: 'organization.switch',
        resourceType: 'organization',
        resourceId: organizationId,
        requestId: req.requestId,
      });

      res.status(200).json(
        buildSuccessResponse(
          {
            activeOrganization: membership,
          },
          req.requestId,
        ),
      );
    })().catch(next);
  });

  router.get(
    '/organizations/:organizationId/members',
    requireAuth,
    requirePermission('integration:read'),
    (req, res, next) => {
      void (async () => {
        const { organizationId } = OrganizationIdParamSchema.parse(req.params);
        if (organizationId !== req.auth!.organizationId) {
          throw new AppError(404, 'NOT_FOUND', 'Organization not found in active context');
        }

        const result = await pool.query<{
          user_id: string;
          email: string;
          display_name: string;
          role: string;
          status: string;
          created_at: Date;
        }>(
          `
          SELECT u.id AS user_id, u.email, u.display_name, m.role, m.status, m.created_at
          FROM memberships m
          JOIN users u ON u.id = m.user_id
          WHERE m.organization_id = $1
          ORDER BY m.created_at ASC
          `,
          [organizationId],
        );

        res.status(200).json(
          buildSuccessResponse(
            {
              members: result.rows.map((r) => ({
                userId: r.user_id,
                email: r.email,
                displayName: r.display_name,
                role: r.role,
                status: r.status,
                joinedAt: r.created_at.toISOString(),
              })),
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.patch(
    '/organizations/:organizationId/members/:userId',
    requireAuth,
    requirePermission('org:manage'),
    (req, res, next) => {
      void (async () => {
        const { organizationId, userId } = MemberParamSchema.parse(req.params);
        if (organizationId !== req.auth!.organizationId) {
          throw new AppError(404, 'NOT_FOUND', 'Organization not found in active context');
        }
        const input = UpdateMemberRoleRequestSchema.parse(req.body);
        if (input.role === 'owner' && req.auth!.role !== 'owner') {
          throw new AppError(403, 'FORBIDDEN', 'Only an owner can assign the owner role');
        }

        const currentRes = await pool.query<{ role: string }>(
          'SELECT role FROM memberships WHERE organization_id = $1 AND user_id = $2 LIMIT 1',
          [organizationId, userId],
        );
        const current = currentRes.rows[0];
        if (!current) {
          throw new AppError(404, 'NOT_FOUND', 'Member not found');
        }

        if (current.role === 'owner' && input.role !== 'owner') {
          const owners = await pool.query<{ count: string }>(
            `SELECT COUNT(*)::text AS count FROM memberships WHERE organization_id = $1 AND role = 'owner' AND status = 'active'`,
            [organizationId],
          );
          if (Number(owners.rows[0]?.count ?? '0') <= 1) {
            throw new AppError(409, 'CONFLICT', 'Cannot demote the sole organization owner');
          }
        }

        await pool.query(
          `UPDATE memberships SET role = $1, updated_at = NOW() WHERE organization_id = $2 AND user_id = $3`,
          [input.role, organizationId, userId],
        );

        await recordAuditEvent(pool, {
          organizationId,
          actorUserId: req.auth!.userId,
          action: 'member.role_updated',
          resourceType: 'membership',
          resourceId: userId,
          requestId: req.requestId,
          metadata: { previousRole: current.role, nextRole: input.role },
        });

        res.status(200).json(buildSuccessResponse({ userId, role: input.role }, req.requestId));
      })().catch(next);
    },
  );

  router.delete(
    '/organizations/:organizationId/members/:userId',
    requireAuth,
    requirePermission('org:manage'),
    (req, res, next) => {
      void (async () => {
        const { organizationId, userId } = MemberParamSchema.parse(req.params);
        if (organizationId !== req.auth!.organizationId) {
          throw new AppError(404, 'NOT_FOUND', 'Organization not found in active context');
        }

        const currentRes = await pool.query<{ role: string }>(
          'SELECT role FROM memberships WHERE organization_id = $1 AND user_id = $2 LIMIT 1',
          [organizationId, userId],
        );
        const current = currentRes.rows[0];
        if (!current) {
          throw new AppError(404, 'NOT_FOUND', 'Member not found');
        }
        if (current.role === 'owner') {
          const owners = await pool.query<{ count: string }>(
            `SELECT COUNT(*)::text AS count FROM memberships WHERE organization_id = $1 AND role = 'owner' AND status = 'active'`,
            [organizationId],
          );
          if (Number(owners.rows[0]?.count ?? '0') <= 1) {
            throw new AppError(409, 'CONFLICT', 'Cannot remove the sole organization owner');
          }
        }

        await pool.query(
          `UPDATE memberships SET status = 'suspended', updated_at = NOW() WHERE organization_id = $1 AND user_id = $2`,
          [organizationId, userId],
        );

        await recordAuditEvent(pool, {
          organizationId,
          actorUserId: req.auth!.userId,
          action: 'member.suspended',
          resourceType: 'membership',
          resourceId: userId,
          requestId: req.requestId,
        });

        res.status(200).json(buildSuccessResponse({ userId, status: 'suspended' }, req.requestId));
      })().catch(next);
    },
  );

  router.get(
    '/organizations/:organizationId/invitations',
    requireAuth,
    requirePermission('org:invite'),
    (req, res, next) => {
      void (async () => {
        const { organizationId } = OrganizationIdParamSchema.parse(req.params);
        if (organizationId !== req.auth!.organizationId) {
          throw new AppError(404, 'NOT_FOUND', 'Organization not found in active context');
        }

        const result = await pool.query<{
          id: string;
          email: string;
          role: string;
          expires_at: Date;
          accepted_at: Date | null;
          revoked_at: Date | null;
          created_at: Date;
        }>(
          `
          SELECT id, email, role, expires_at, accepted_at, revoked_at, created_at
          FROM invitations
          WHERE organization_id = $1
          ORDER BY created_at DESC
          LIMIT 50
          `,
          [organizationId],
        );

        res.status(200).json(
          buildSuccessResponse(
            {
              invitations: result.rows.map((i) => ({
                id: i.id,
                email: i.email,
                role: i.role,
                expiresAt: i.expires_at.toISOString(),
                acceptedAt: i.accepted_at ? i.accepted_at.toISOString() : null,
                revokedAt: i.revoked_at ? i.revoked_at.toISOString() : null,
                createdAt: i.created_at.toISOString(),
              })),
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/organizations/:organizationId/invitations',
    requireAuth,
    requirePermission('org:invite'),
    (req, res, next) => {
      void (async () => {
        const { organizationId } = OrganizationIdParamSchema.parse(req.params);
        const auth = req.auth!;

        if (organizationId !== auth.organizationId) {
          throw new AppError(404, 'NOT_FOUND', 'Organization not found in active context');
        }

        const input = CreateInvitationRequestSchema.parse(req.body);
        const rawToken = generateOpaqueToken(32);
        const tokenHash = hashToken(rawToken);

        const inviteResult = await pool.query<{
          id: string;
          email: string;
          role: string;
          expires_at: Date;
        }>(
          `
          INSERT INTO invitations (organization_id, email, role, token_hash, expires_at, created_by)
          VALUES ($1, $2, $3, $4, NOW() + INTERVAL '7 days', $5)
          RETURNING id, email, role, expires_at
          `,
          [organizationId, input.email.toLowerCase(), input.role, tokenHash, auth.userId],
        );
        const invite = inviteResult.rows[0]!;

        await recordAuditEvent(pool, {
          organizationId,
          actorUserId: auth.userId,
          action: 'invitation.create',
          resourceType: 'invitation',
          resourceId: invite.id,
          requestId: req.requestId,
          metadata: { invitedEmail: invite.email, role: invite.role },
        });

        res.status(201).json(
          buildSuccessResponse(
            {
              invitation: {
                id: invite.id,
                organizationId,
                email: invite.email,
                role: invite.role,
                expiresAt: invite.expires_at.toISOString(),
              },
              inviteToken: rawToken,
            },
            req.requestId,
          ),
        );
      })().catch(next);
    },
  );

  router.delete(
    '/organizations/:organizationId/invitations/:invitationId',
    requireAuth,
    requirePermission('org:invite'),
    (req, res, next) => {
      void (async () => {
        const { organizationId, invitationId } = InvitationParamSchema.parse(req.params);
        if (organizationId !== req.auth!.organizationId) {
          throw new AppError(404, 'NOT_FOUND', 'Organization not found in active context');
        }

        const resDel = await pool.query<{ id: string }>(
          `
          UPDATE invitations
          SET revoked_at = NOW()
          WHERE id = $1 AND organization_id = $2 AND accepted_at IS NULL AND revoked_at IS NULL
          RETURNING id
          `,
          [invitationId, organizationId],
        );
        if (!resDel.rows[0]) {
          throw new AppError(404, 'NOT_FOUND', 'Active invitation not found');
        }

        await recordAuditEvent(pool, {
          organizationId,
          actorUserId: req.auth!.userId,
          action: 'invitation.revoked',
          resourceType: 'invitation',
          resourceId: invitationId,
          requestId: req.requestId,
        });

        res
          .status(200)
          .json(buildSuccessResponse({ revoked: true, id: invitationId }, req.requestId));
      })().catch(next);
    },
  );

  router.post('/invitations/accept', requireAuth, (req, res, next) => {
    void (async () => {
      const input = AcceptInvitationRequestSchema.parse(req.body);
      const auth = req.auth!;
      const tokenHash = hashToken(input.token);

      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const inviteResult = await client.query<{
          id: string;
          organization_id: string;
          email: string;
          role: 'admin' | 'manager' | 'member';
          expires_at: Date;
          accepted_at: Date | null;
          revoked_at: Date | null;
        }>(
          `
          SELECT id, organization_id, email, role, expires_at, accepted_at, revoked_at
          FROM invitations
          WHERE token_hash = $1
          FOR UPDATE
          `,
          [tokenHash],
        );

        const invite = inviteResult.rows[0];
        if (
          !invite ||
          invite.accepted_at !== null ||
          invite.revoked_at !== null ||
          invite.expires_at.getTime() <= Date.now()
        ) {
          throw new AppError(400, 'VALIDATION_ERROR', 'Invitation token is invalid or expired');
        }

        if (invite.email.toLowerCase() !== auth.email.toLowerCase()) {
          throw new AppError(403, 'FORBIDDEN', 'Invitation email does not match signed-in user');
        }

        await client.query(
          `
          INSERT INTO memberships (organization_id, user_id, role, status)
          VALUES ($1, $2, $3, 'active')
          ON CONFLICT (organization_id, user_id)
          DO UPDATE SET role = EXCLUDED.role, status = 'active', updated_at = NOW()
          `,
          [invite.organization_id, auth.userId, invite.role],
        );

        await client.query('UPDATE invitations SET accepted_at = NOW() WHERE id = $1', [invite.id]);

        await client.query(
          'UPDATE sessions SET active_organization_id = $1 WHERE id = $2 AND user_id = $3',
          [invite.organization_id, auth.sessionId, auth.userId],
        );

        await recordAuditEvent(client, {
          organizationId: invite.organization_id,
          actorUserId: auth.userId,
          action: 'invitation.accept',
          resourceType: 'invitation',
          resourceId: invite.id,
          requestId: req.requestId,
          metadata: { role: invite.role },
        });

        await client.query('COMMIT');
        res.status(200).json(
          buildSuccessResponse(
            {
              organizationId: invite.organization_id,
              role: invite.role,
            },
            req.requestId,
          ),
        );
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    })().catch(next);
  });

  return router;
}
