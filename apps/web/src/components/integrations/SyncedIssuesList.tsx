import type { JiraIssueItem } from '../../lib/api';
import { Badge, Card, CardTitle } from '../ui';

export function SyncedIssuesList({ issues }: { issues: JiraIssueItem[] }) {
  return (
    <Card as="section">
      <CardTitle className="mb-3">Synced Jira Issues ({issues.length})</CardTitle>
      {issues.length === 0 ? (
        <p className="text-sm text-slate-500">Sync a Jira connection to view indexed issues.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {issues.map((issue) => (
            <li
              key={issue.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5"
            >
              <div>
                <strong className="text-slate-900">{issue.key}</strong> ·{' '}
                <span className="text-slate-800">{issue.title}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge
                  tone={
                    issue.priority === 'High' || issue.priority === 'Highest'
                      ? 'warning'
                      : 'neutral'
                  }
                >
                  {issue.priority ?? 'Medium'}
                </Badge>
                <Badge tone="neutral">{issue.status ?? 'Open'}</Badge>
                <Badge tone={issue.visibility === 'restricted' ? 'danger' : 'info'}>
                  {issue.visibility}
                </Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
