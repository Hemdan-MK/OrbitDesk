import type { JiraIssueItem } from '../../lib/api';
import { Badge, Card, CardTitle } from '../ui';

export function SyncedIssuesList({ issues }: { issues: JiraIssueItem[] }) {
  return (
    <Card as="section">
      <CardTitle className="mb-3">Synced Jira Issues ({issues.length})</CardTitle>
      {issues.length === 0 ? (
        <p className="text-sm orbit-text-muted">Sync a Jira connection to view indexed issues.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {issues.map((issue) => (
            <li
              key={issue.id}
              className="orbit-subsurface flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-2.5"
            >
              <div>
                <strong className="font-mono text-cyan-400">{issue.key}</strong>{' '}
                <span className="orbit-text-muted">·</span>{' '}
                <span className="orbit-text-primary">{issue.title}</span>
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
