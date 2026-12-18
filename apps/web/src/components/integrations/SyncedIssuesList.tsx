import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { JiraIssueItem } from '../../lib/api';
import { Badge, Card, CardTitle } from '../ui';

export function SyncedIssuesList({ issues }: { issues: JiraIssueItem[] }) {
  return (
    <Card as="section">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <CardTitle>Synced Jira Issues ({issues.length})</CardTitle>
        <Link
          to="/workflows/jira-history"
          className="orbit-accent inline-flex items-center gap-1 text-xs font-semibold hover:underline"
        >
          Open Full Jira History <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      {issues.length === 0 ? (
        <p className="text-sm orbit-text-muted">Sync a Jira connection to view indexed issues.</p>
      ) : (
        <ul className="orbit-scroll max-h-[380px] space-y-2 overflow-y-auto pr-1 text-sm">
          {issues.map((issue) => (
            <li
              key={issue.id}
              className="orbit-subsurface flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-2.5"
            >
              <div className="min-w-0">
                <strong className="orbit-accent font-mono">{issue.key}</strong>{' '}
                <span className="orbit-text-muted">·</span>{' '}
                <span className="orbit-text-primary">{issue.title}</span>
                {(issue.assignee || issue.reporter) && (
                  <p className="mt-0.5 text-xs orbit-text-muted">
                    {issue.assignee ? `Assignee: ${issue.assignee}` : ''}
                    {issue.assignee && issue.reporter ? ' · ' : ''}
                    {issue.reporter ? `Reporter: ${issue.reporter}` : ''}
                  </p>
                )}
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
