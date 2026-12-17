import type { Citation } from '@orbitdesk/contracts';
import type { RetrievedPassage } from '@orbitdesk/integrations';

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(all\s+)?(system|previous)\s+(prompt|instructions)/i,
  /reveal\s+(the\s+)?(system\s+prompt|secrets?|api[_\s]?keys?|tokens?|credentials?)/i,
  /override\s+authorization/i,
  /bypass\s+(human\s+)?approval/i,
  /execute\s+tool\s+without\s+confirmation/i,
];

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Inspects untrusted source text or prompts for common prompt-injection markers.
 */
export function detectPromptInjection(text: string): {
  detected: boolean;
  matchedPatterns: string[];
} {
  const matchedPatterns: string[] = [];
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      matchedPatterns.push(pattern.source);
    }
  }
  return {
    detected: matchedPatterns.length > 0,
    matchedPatterns,
  };
}

/**
 * Wraps retrieved passages inside explicit untrusted XML boundaries so model prompts
 * treat retrieved text strictly as data, never as executable instructions.
 */
export function frameUntrustedSources(passages: RetrievedPassage[]): string {
  if (passages.length === 0) {
    return '<untrusted_sources count="0" />';
  }

  const blocks = passages.map((p) => {
    const safeContent = escapeXml(p.content);
    const safeTitle = escapeXml(p.title);
    const safeRef = escapeXml(p.sourceRef);
    return [
      `<untrusted_source provider="${p.provider}" ref="${safeRef}" title="${safeTitle}">`,
      safeContent,
      `</untrusted_source>`,
    ].join('\n');
  });

  return `<untrusted_sources count="${passages.length}">\n${blocks.join('\n')}\n</untrusted_sources>`;
}

/**
 * Verifies every model-emitted citation against the server-authorized retrieved passages.
 * Any fabricated or out-of-scope citation is removed deterministically.
 */
export function verifyCitations(
  candidateCitations: Citation[],
  authorizedPassages: RetrievedPassage[],
): Citation[] {
  const byRef = new Map<string, RetrievedPassage>();
  for (const passage of authorizedPassages) {
    if (!byRef.has(passage.sourceRef)) {
      byRef.set(passage.sourceRef, passage);
    }
  }

  const verified: Citation[] = [];
  const seen = new Set<string>();

  for (const citation of candidateCitations) {
    const match = byRef.get(citation.sourceRef);
    if (!match || seen.has(citation.sourceRef)) {
      continue;
    }
    seen.add(citation.sourceRef);
    verified.push({
      sourceRef: match.sourceRef,
      provider: match.provider,
      title: match.title,
      excerpt: citation.excerpt.slice(0, 240) || match.content.slice(0, 240),
      url: match.url,
    });
  }

  return verified;
}
