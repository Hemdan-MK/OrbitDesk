import { AlertTriangle, CheckCircle2, Compass, Link2, Sparkles } from 'lucide-react';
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
    <div className="space-y-3.5">
      {answer && (
        <p className="whitespace-pre-line text-[14px] leading-relaxed orbit-text-primary">
          {answer}
        </p>
      )}

      {verifiedFacts && verifiedFacts.length > 0 && (
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 backdrop-blur-sm">
          <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-500">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Verified Facts
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm orbit-text-primary">
            {verifiedFacts.map((fact, idx) => (
              <li key={idx}>
                {fact.statement}{' '}
                <span className="font-mono text-xs font-semibold text-emerald-500">
                  [{fact.sourceRefs.join(', ')}]
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {inferences && inferences.length > 0 && (
        <div className="rounded-2xl border border-indigo-500/35 bg-indigo-500/10 p-3.5 backdrop-blur-sm">
          <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-400">
            <Sparkles className="h-3.5 w-3.5" />
            Inferences
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm orbit-text-primary">
            {inferences.map((inf, idx) => (
              <li key={idx}>{inf}</li>
            ))}
          </ul>
        </div>
      )}

      {recommendations && recommendations.length > 0 && (
        <div className="rounded-2xl border border-sky-500/35 bg-[var(--accent-soft)] p-3.5 backdrop-blur-sm">
          <h3 className="orbit-accent flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider">
            <Compass className="h-3.5 w-3.5" />
            Recommendations
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm orbit-text-primary">
            {recommendations.map((rec, idx) => (
              <li key={idx}>{rec}</li>
            ))}
          </ul>
        </div>
      )}

      {unknowns && unknowns.length > 0 && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 backdrop-blur-sm">
          <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-500">
            <AlertTriangle className="h-3.5 w-3.5" />
            Unknowns
          </h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm orbit-text-secondary">
            {unknowns.map((u, idx) => (
              <li key={idx}>{u}</li>
            ))}
          </ul>
        </div>
      )}

      {citations && citations.length > 0 && (
        <div className="border-t border-[var(--border-subtle)] pt-3">
          <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider orbit-text-muted">
            <Link2 className="h-3.5 w-3.5" />
            Citations
          </h3>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {citations.map((c, idx) => (
              <li
                key={`${c.sourceRef}-${idx}`}
                className="orbit-subsurface flex flex-col justify-between gap-1 rounded-xl p-2.5 text-xs orbit-text-secondary"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="orbit-accent-soft rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                    [{c.sourceRef}]
                  </span>
                  <span className="rounded-md bg-slate-500/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase orbit-text-muted">
                    {c.provider.replaceAll('_', ' ')}
                  </span>
                </div>
                <p className="font-medium orbit-text-primary">{c.title}</p>
                {c.excerpt && <p className="line-clamp-2 text-[11px]">{c.excerpt}</p>}
                {c.url && (
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="orbit-accent mt-0.5 inline-flex w-fit items-center text-[11px] font-semibold hover:underline"
                  >
                    Open source ↗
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
