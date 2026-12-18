import type { Citation, EvidenceReport } from '@orbitdesk/contracts';

export interface EvidenceReportSectionProps {
  answer?: string;
  verifiedFacts?: EvidenceReport['verifiedFacts'];
  inferences?: string[];
  recommendations?: string[];
  unknowns?: string[];
  citations?: Citation[];
}

export function EvidenceReportCard({
  answer,
  verifiedFacts,
  inferences,
  recommendations,
  unknowns,
  citations,
}: EvidenceReportSectionProps) {
  return (
    <div className="space-y-3">
      {answer && (
        <p className="whitespace-pre-line text-sm leading-relaxed orbit-text-primary">{answer}</p>
      )}

      {verifiedFacts && verifiedFacts.length > 0 && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
            Verified Facts
          </h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm orbit-text-primary">
            {verifiedFacts.map((fact, idx) => (
              <li key={idx}>
                {fact.statement}{' '}
                <span className="font-mono text-xs text-emerald-400">
                  [{fact.sourceRefs.join(', ')}]
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {inferences && inferences.length > 0 && (
        <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/10 p-3.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
            Inferences
          </h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm orbit-text-primary">
            {inferences.map((inf, idx) => (
              <li key={idx}>{inf}</li>
            ))}
          </ul>
        </div>
      )}

      {recommendations && recommendations.length > 0 && (
        <div className="rounded-xl border border-cyan-500/35 bg-cyan-500/10 p-3.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-cyan-400">
            Recommendations
          </h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm orbit-text-primary">
            {recommendations.map((rec, idx) => (
              <li key={idx}>{rec}</li>
            ))}
          </ul>
        </div>
      )}

      {unknowns && unknowns.length > 0 && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
            Unknowns
          </h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm orbit-text-secondary">
            {unknowns.map((u, idx) => (
              <li key={idx}>{u}</li>
            ))}
          </ul>
        </div>
      )}

      {citations && citations.length > 0 && (
        <div className="border-t border-[var(--border-subtle)] pt-3">
          <h3 className="text-[11px] font-bold uppercase tracking-wider orbit-text-muted">
            Citations
          </h3>
          <ul className="mt-2 space-y-1.5 text-xs orbit-text-secondary">
            {citations.map((c, idx) => (
              <li key={`${c.sourceRef}-${idx}`} className="flex flex-wrap items-baseline gap-1.5">
                <span className="rounded-md border border-indigo-400/30 bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-400">
                  [{c.sourceRef}]
                </span>
                <span className="font-medium orbit-text-primary">
                  {c.provider} · {c.title}
                </span>
                {c.excerpt && <span className="orbit-text-secondary">— {c.excerpt}</span>}
                {c.url && (
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-cyan-400 hover:underline"
                  >
                    source ↗
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
