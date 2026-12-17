import type { Pool } from 'pg';
import type { IntegrationProvider, OrgRole } from '@orbitdesk/contracts';
import { formatPgVector } from './embeddings.js';

export interface RetrievedPassage {
  chunkId: string;
  externalItemId: string;
  provider: IntegrationProvider;
  sourceRef: string;
  title: string;
  content: string;
  sectionTitle: string | null;
  url: string | null;
  status: string | null;
  priority: string | null;
  score: number;
}

export interface RetrieveContextOptions {
  organizationId: string;
  userPrincipals: string[];
  query: string;
  queryEmbedding: number[];
  providers?: IntegrationProvider[];
  limit?: number;
}

/**
 * Builds the canonical server-derived ACL principal list for a user inside an organization.
 */
export function buildUserPrincipals(params: {
  organizationId: string;
  userId: string;
  email: string;
  role: OrgRole;
}): string[] {
  return [
    `org:${params.organizationId}`,
    `user:${params.userId}`,
    `email:${params.email.toLowerCase()}`,
    `role:${params.role}`,
  ];
}

interface RetrievalRow {
  chunk_id: string;
  external_item_id: string;
  provider: IntegrationProvider;
  source_ref: string;
  title: string;
  content: string;
  section_title: string | null;
  url: string | null;
  status: string | null;
  priority: string | null;
  cosine_score: number;
}

/**
 * Executes permission-aware retrieval combining tenant isolation, ACL filtering,
 * pgvector cosine similarity, and lightweight lexical boost.
 */
export async function retrieveAuthorizedContext(
  pool: Pick<Pool, 'query'>,
  options: RetrieveContextOptions,
): Promise<RetrievedPassage[]> {
  const limit = Math.max(1, Math.min(options.limit ?? 8, 25));
  const candidateLimit = Math.max(limit * 3, 24);
  const vectorLiteral = formatPgVector(options.queryEmbedding);
  const principals =
    options.userPrincipals.length > 0 ? options.userPrincipals : [`org:${options.organizationId}`];

  const hasProviderFilter = Array.isArray(options.providers) && options.providers.length > 0;
  const params: unknown[] = [options.organizationId, principals, vectorLiteral, candidateLimit];
  let providerSql = '';
  if (hasProviderFilter) {
    params.push(options.providers);
    providerSql = ` AND kc.provider = ANY($5::text[])`;
  }

  const result = await pool.query<RetrievalRow>(
    `
    SELECT
      kc.id AS chunk_id,
      kc.external_item_id,
      kc.provider,
      kc.source_ref,
      ei.title,
      kc.content,
      kc.section_title,
      ei.url,
      ei.status,
      ei.priority,
      GREATEST(0, 1 - (kc.embedding <=> $3::vector)) AS cosine_score
    FROM knowledge_chunks kc
    JOIN external_items ei
      ON ei.id = kc.external_item_id
     AND ei.organization_id = kc.organization_id
    WHERE kc.organization_id = $1
      AND (kc.visibility = 'org' OR kc.allowed_principals && $2::text[])
      ${providerSql}
    ORDER BY kc.embedding <=> $3::vector ASC
    LIMIT $4
    `,
    params,
  );

  const queryTerms = options.query
    .toLowerCase()
    .split(/[^a-z0-9_-]+/)
    .filter((t) => t.length >= 2);

  const scored = result.rows.map((row) => {
    const haystack = `${row.source_ref} ${row.title} ${row.content}`.toLowerCase();
    let matches = 0;
    for (const term of queryTerms) {
      if (haystack.includes(term)) {
        matches++;
      }
    }
    const lexicalScore = queryTerms.length > 0 ? matches / queryTerms.length : 0;
    const cosine = Number(row.cosine_score);
    const semanticWeight = queryTerms.length > 0 && matches === 0 && cosine < 0.45 ? 0.2 : 0.5;
    const combined = Number((cosine * semanticWeight + lexicalScore * 0.5).toFixed(4));

    return {
      chunkId: row.chunk_id,
      externalItemId: row.external_item_id,
      provider: row.provider,
      sourceRef: row.source_ref,
      title: row.title,
      content: row.content,
      sectionTitle: row.section_title,
      url: row.url,
      status: row.status,
      priority: row.priority,
      score: combined,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}
