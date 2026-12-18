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
        <p className="whitespace-pre-line text-sm leading-relaxed text-slate-800">{answer}</p>
      )}

      {verifiedFacts && verifiedFacts.length > 0 && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
            Verified Facts
          </h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {verifiedFacts.map((fact, idx) => (
              <li key={idx}>
                {fact.statement}{' '}
                <span className="font-mono text-xs text-emerald-900">
                  [{fact.sourceRefs.join(', ')}]
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {inferences && inferences.length > 0 && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-indigo-800">
            Inferences
          </h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {inferences.map((inf, idx) => (
              <li key={idx}>{inf}</li>
            ))}
          </ul>
        </div>
      )}

      {recommendations && recommendations.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
            Recommendations
          </h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {recommendations.map((rec, idx) => (
              <li key={idx}>{rec}</li>
            ))}
          </ul>
        </div>
      )}

      {unknowns && unknowns.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-amber-800">Unknowns</h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-slate-600">
            {unknowns.map((u, idx) => (
              <li key={idx}>{u}</li>
            ))}
          </ul>
        </div>
      )}

      {citations && citations.length > 0 && (
        <div className="border-t border-slate-100 pt-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Citations
          </h3>
          <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
            {citations.map((c, idx) => (
              <li key={`${c.sourceRef}-${idx}`} className="flex flex-wrap items-baseline gap-1.5">
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                  [{c.sourceRef}]
                </span>
                <span className="font-medium text-slate-800">
                  {c.provider} · {c.title}
                </span>
                {c.excerpt && <span className="text-slate-600">— {c.excerpt}</span>}
                {c.url && (
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-indigo-600 hover:underline"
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
