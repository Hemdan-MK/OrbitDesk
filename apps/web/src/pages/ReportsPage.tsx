import { useQuery } from '@tanstack/react-query';
import { EvidenceReportCard } from '../components/EvidenceReportCard';
import { Badge, Card, EmptyState, PageHeader, statusToBadgeTone } from '../components/ui';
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
      <PageHeader
        title="Evidence-Backed Reports"
        description="Structured workflow findings distinguishing verified facts, inferences, recommendations, and unknowns."
      />

      {reports.length === 0 ? (
        <EmptyState message="No generated workflow reports yet." />
      ) : (
        <div className="space-y-4">
          {reports.map((wf) => (
            <Card key={wf.id} as="article" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold orbit-text-primary">
                  {wf.workflowType} ·{' '}
                  <code className="font-mono text-xs text-cyan-400">{wf.id.slice(0, 8)}</code>
                </h2>
                <Badge tone={statusToBadgeTone(wf.status)}>{wf.status}</Badge>
              </div>

              {wf.summary && (
                <EvidenceReportCard
                  answer={wf.summary.answer}
                  verifiedFacts={wf.summary.verifiedFacts}
                  inferences={wf.summary.inferences}
                  recommendations={wf.summary.recommendations}
                  unknowns={wf.summary.unknowns}
                  citations={wf.summary.citations}
                />
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
