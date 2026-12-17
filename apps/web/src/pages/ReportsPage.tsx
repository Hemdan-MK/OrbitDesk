import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { fetchDashboardOverview } from '../lib/api';

export function ReportsPage() {
  const { apiBaseUrl, session } = useAuth();
  const overviewQuery = useQuery({
    queryKey: ['dashboard-overview', session?.activeOrganization.id],
    queryFn: () => fetchDashboardOverview(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const reports = (overviewQuery.data?.recentWorkflows ?? []).filter((w) => w.summary !== null);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Evidence-Backed Reports</h1>
        <p className="text-sm text-slate-600">
          Structured workflow findings distinguishing verified facts, inferences, recommendations,
          and unknowns.
        </p>
      </div>

      {reports.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">
          No generated workflow reports yet.
        </p>
      ) : (
        <div className="space-y-4">
          {reports.map((wf) => (
            <article
              key={wf.id}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  {wf.workflowType} · <code className="text-xs">{wf.id.slice(0, 8)}</code>
                </h2>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  {wf.status}
                </span>
              </div>

              {wf.summary?.answer && (
                <p className="whitespace-pre-line text-sm text-slate-800">{wf.summary.answer}</p>
              )}

              {wf.summary?.verifiedFacts && wf.summary.verifiedFacts.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase text-emerald-700">
                    Verified Facts
                  </h3>
                  <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
                    {wf.summary.verifiedFacts.map((fact, idx) => (
                      <li key={idx}>
                        {fact.statement}{' '}
                        <span className="font-mono text-xs">[{fact.sourceRefs.join(', ')}]</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {wf.summary?.inferences && wf.summary.inferences.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase text-indigo-700">Inferences</h3>
                  <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
                    {wf.summary.inferences.map((inf, idx) => (
                      <li key={idx}>{inf}</li>
                    ))}
                  </ul>
                </div>
              )}

              {wf.summary?.recommendations && wf.summary.recommendations.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase text-slate-700">
                    Recommendations
                  </h3>
                  <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
                    {wf.summary.recommendations.map((rec, idx) => (
                      <li key={idx}>{rec}</li>
                    ))}
                  </ul>
                </div>
              )}

              {wf.summary?.unknowns && wf.summary.unknowns.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase text-amber-700">Unknowns</h3>
                  <ul className="mt-1 list-disc pl-5 text-sm text-slate-600">
                    {wf.summary.unknowns.map((u, idx) => (
                      <li key={idx}>{u}</li>
                    ))}
                  </ul>
                </div>
              )}

              {wf.summary?.citations && wf.summary.citations.length > 0 && (
                <div className="border-t border-slate-100 pt-2">
                  <h3 className="text-xs font-semibold uppercase text-slate-500">Citations</h3>
                  <ul className="mt-1 space-y-1 text-xs text-slate-600">
                    {wf.summary.citations.map((c) => (
                      <li key={c.sourceRef}>
                        <strong>
                          [{c.provider}] {c.sourceRef}
                        </strong>
                        : {c.excerpt}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
