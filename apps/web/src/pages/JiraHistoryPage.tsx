import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FilterX,
  RefreshCw,
  Search,
  Tag,
  User,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardTitle,
  EmptyState,
  PageHeader,
  StatCard,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { fetchJiraIssues, syncAllIntegrations, type JiraIssueItem } from '../lib/api';

const PRIORITY_WEIGHT: Record<string, number> = {
  Highest: 5,
  Critical: 5,
  High: 4,
  Medium: 3,
  Low: 2,
  Lowest: 1,
};

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function escapeCsvCell(value: string): string {
  const escaped = value.replaceAll('"', '""');
  return `"${escaped}"`;
}

export function JiraHistoryPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [whoFilter, setWhoFilter] = useState('all');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'org' | 'restricted'>('all');
  const [dateWindow, setDateWindow] = useState<'all' | '24h' | '7d' | '30d'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortBy, setSortBy] = useState<'syncedAt' | 'updatedAt' | 'createdAt' | 'priority' | 'key'>(
    'syncedAt',
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const issuesQuery = useQuery({
    queryKey: ['jira-issues-history', session?.activeOrganization.id],
    queryFn: () => fetchJiraIssues(apiBaseUrl, session!.token, 100),
    enabled: Boolean(session),
  });

  const issues = useMemo(() => issuesQuery.data?.issues ?? [], [issuesQuery.data?.issues]);

  const filterOptions = useMemo(() => {
    const projects = new Set<string>();
    const statuses = new Set<string>();
    const priorities = new Set<string>();
    const people = new Set<string>();

    for (const issue of issues) {
      const pk = issue.projectKey ?? issue.key.split('-')[0];
      if (pk) projects.add(pk);
      if (issue.status) statuses.add(issue.status);
      if (issue.priority) priorities.add(issue.priority);
      if (issue.assignee) people.add(issue.assignee);
      if (issue.reporter) people.add(issue.reporter);
      if (issue.creator) people.add(issue.creator);
    }

    return {
      projects: [...projects].sort(),
      statuses: [...statuses].sort(),
      priorities: [...priorities].sort(),
      people: [...people].sort(),
    };
  }, [issues]);

  const filteredIssues = useMemo(() => {
    const now = Date.now();
    const q = search.trim().toLowerCase();

    const list = issues.filter((issue) => {
      const pk = issue.projectKey ?? issue.key.split('-')[0] ?? '';
      if (projectFilter !== 'all' && pk !== projectFilter) return false;
      if (statusFilter !== 'all' && (issue.status ?? '') !== statusFilter) return false;
      if (priorityFilter !== 'all' && (issue.priority ?? '') !== priorityFilter) return false;
      if (visibilityFilter !== 'all' && issue.visibility !== visibilityFilter) return false;

      if (whoFilter !== 'all') {
        const matchesWho =
          issue.assignee === whoFilter ||
          issue.reporter === whoFilter ||
          issue.creator === whoFilter;
        if (!matchesWho) return false;
      }

      const refDateIso = issue.sourceUpdatedAt ?? issue.syncedAt ?? issue.createdAt;
      if (refDateIso) {
        const refMs = new Date(refDateIso).getTime();
        if (!Number.isNaN(refMs)) {
          if (dateWindow === '24h' && now - refMs > 86_400_000) return false;
          if (dateWindow === '7d' && now - refMs > 7 * 86_400_000) return false;
          if (dateWindow === '30d' && now - refMs > 30 * 86_400_000) return false;

          if (fromDate) {
            const fromMs = new Date(`${fromDate}T00:00:00`).getTime();
            if (!Number.isNaN(fromMs) && refMs < fromMs) return false;
          }
          if (toDate) {
            const toMs = new Date(`${toDate}T23:59:59`).getTime();
            if (!Number.isNaN(toMs) && refMs > toMs) return false;
          }
        }
      }

      if (q) {
        const haystack = [
          issue.key,
          issue.title,
          issue.content ?? '',
          issue.assignee ?? '',
          issue.reporter ?? '',
          issue.creator ?? '',
          issue.connectionName ?? '',
          ...(issue.labels ?? []),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'priority') {
        return (PRIORITY_WEIGHT[b.priority ?? ''] ?? 0) - (PRIORITY_WEIGHT[a.priority ?? ''] ?? 0);
      }
      if (sortBy === 'key') {
        return a.key.localeCompare(b.key);
      }
      const getTs = (item: JiraIssueItem) => {
        const raw =
          sortBy === 'updatedAt'
            ? (item.sourceUpdatedAt ?? item.syncedAt)
            : sortBy === 'createdAt'
              ? (item.createdAt ?? item.syncedAt)
              : item.syncedAt;
        return raw ? new Date(raw).getTime() : 0;
      };
      return getTs(b) - getTs(a);
    });
    return sorted;
  }, [
    dateWindow,
    fromDate,
    issues,
    priorityFilter,
    projectFilter,
    search,
    sortBy,
    statusFilter,
    toDate,
    visibilityFilter,
    whoFilter,
  ]);

  const highPriorityCount = issues.filter(
    (i) => i.priority === 'High' || i.priority === 'Highest' || i.priority === 'Critical',
  ).length;
  const restrictedCount = issues.filter((i) => i.visibility === 'restricted').length;
  const latestSyncIso = issues[0]?.syncedAt ?? null;

  function resetFilters() {
    setSearch('');
    setProjectFilter('all');
    setStatusFilter('all');
    setPriorityFilter('all');
    setWhoFilter('all');
    setVisibilityFilter('all');
    setDateWindow('all');
    setFromDate('');
    setToDate('');
    setSortBy('syncedAt');
  }

  async function handleRefreshSync() {
    if (!session) return;
    setSyncing(true);
    setNotice(null);
    try {
      const res = await syncAllIntegrations(apiBaseUrl, session.token);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['jira-issues-history'] }),
        queryClient.invalidateQueries({ queryKey: ['jira-issues'] }),
        queryClient.invalidateQueries({ queryKey: ['knowledge-status'] }),
      ]);
      setNotice({
        tone: 'success',
        text: `Refreshed ${res.succeeded}/${res.attempted} connections (${res.syncedCount} items synced).`,
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to sync Jira issues',
      });
    } finally {
      setSyncing(false);
    }
  }

  function handleExportCsv() {
    const header = [
      'Key',
      'Project',
      'Type',
      'Title',
      'Status',
      'Priority',
      'Assignee',
      'Reporter',
      'Creator',
      'Connection',
      'Visibility',
      'SyncedAt',
      'SourceUpdatedAt',
      'CreatedAt',
      'Labels',
    ];
    const rows = filteredIssues.map((i) => [
      i.key,
      i.projectKey ?? i.key.split('-')[0] ?? '',
      i.issueType ?? '',
      i.title,
      i.status ?? '',
      i.priority ?? '',
      i.assignee ?? '',
      i.reporter ?? '',
      i.creator ?? '',
      i.connectionName ?? '',
      i.visibility,
      i.syncedAt ?? '',
      i.sourceUpdatedAt ?? '',
      i.createdAt ?? '',
      (i.labels ?? []).join(';'),
    ]);
    const csv = [header, ...rows]
      .map((line) => line.map((cell) => escapeCsvCell(String(cell))).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orbitdesk-jira-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Synced Jira History"
        description="Full forensic audit of indexed Jira issues with assignee, reporter, creator, dates, timestamps, ACL scope, and payload details."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={filteredIssues.length === 0}
              onClick={handleExportCsv}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={syncing}
              onClick={() => void handleRefreshSync()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing…' : 'Sync Latest Jira Issues'}
            </Button>
          </div>
        }
      />

      {notice && <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>}
      {issuesQuery.error && <AlertBanner tone="error">{issuesQuery.error.message}</AlertBanner>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Synced Issues"
          value={issues.length}
          subtext={`Showing ${filteredIssues.length} after active filters`}
        />
        <StatCard
          label="High Priority Queue"
          value={highPriorityCount}
          accentClass="text-amber-500"
          subtext={`${filterOptions.projects.length} distinct Jira project(s)`}
        />
        <StatCard
          label="Restricted ACL Scope"
          value={restrictedCount}
          subtext={`${issues.length - restrictedCount} org-wide visible`}
        />
        <StatCard
          label="Last Index Timestamp"
          value={
            <span className="text-base font-semibold">
              {latestSyncIso ? formatDateTime(latestSyncIso) : 'No sync yet'}
            </span>
          }
          subtext="Respects RBAC & Jira issue security"
        />
      </div>

      <Card as="section" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Filters, People &amp; Date Window</CardTitle>
          <Button variant="ghost" size="sm" onClick={resetFilters}>
            <FilterX className="h-3.5 w-3.5" />
            Reset Filters
          </Button>
        </div>

        <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-6">
          <label className="relative md:col-span-2">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
              Search Key, Title, Person, Labels
            </span>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 orbit-text-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="KAN-1, timeout, assignee, label…"
                className="w-full rounded-xl py-2 pl-8 pr-3 text-xs"
              />
            </div>
          </label>

          <label>
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
              Project
            </span>
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="w-full rounded-xl px-2.5 py-2 text-xs"
            >
              <option value="all">All Projects</option>
              {filterOptions.projects.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
              Status
            </span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full rounded-xl px-2.5 py-2 text-xs"
            >
              <option value="all">All Statuses</option>
              {filterOptions.statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
              Priority
            </span>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="w-full rounded-xl px-2.5 py-2 text-xs"
            >
              <option value="all">All Priorities</option>
              {filterOptions.priorities.map((pr) => (
                <option key={pr} value={pr}>
                  {pr}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
              Who (Assignee / Reporter)
            </span>
            <select
              value={whoFilter}
              onChange={(e) => setWhoFilter(e.target.value)}
              className="w-full rounded-xl px-2.5 py-2 text-xs"
            >
              <option value="all">Everyone</option>
              {filterOptions.people.map((person) => (
                <option key={person} value={person}>
                  {person}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
              Window:
            </span>
            {(['all', '24h', '7d', '30d'] as const).map((win) => (
              <button
                key={win}
                type="button"
                onClick={() => setDateWindow(win)}
                className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                  dateWindow === win
                    ? 'orbit-accent-bg border-transparent'
                    : 'orbit-subsurface orbit-text-secondary hover:text-[var(--text-primary)]'
                }`}
              >
                {win === 'all' ? 'All Time' : `Last ${win}`}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs">
              <span className="mr-1.5 font-semibold orbit-text-muted">From</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-xl px-2 py-1 text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="mr-1.5 font-semibold orbit-text-muted">To</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-xl px-2 py-1 text-xs"
              />
            </label>
            <label className="text-xs">
              <span className="mr-1.5 font-semibold orbit-text-muted">ACL</span>
              <select
                value={visibilityFilter}
                onChange={(e) =>
                  setVisibilityFilter(e.target.value as 'all' | 'org' | 'restricted')
                }
                className="rounded-xl px-2 py-1 text-xs"
              >
                <option value="all">All</option>
                <option value="org">org</option>
                <option value="restricted">restricted</option>
              </select>
            </label>
            <label className="text-xs">
              <span className="mr-1.5 font-semibold orbit-text-muted">Sort</span>
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value as 'syncedAt' | 'updatedAt' | 'createdAt' | 'priority' | 'key',
                  )
                }
                className="rounded-xl px-2 py-1 text-xs"
              >
                <option value="syncedAt">Last Synced</option>
                <option value="updatedAt">Jira Updated</option>
                <option value="createdAt">Indexed Date</option>
                <option value="priority">Priority</option>
                <option value="key">Issue Key</option>
              </select>
            </label>
          </div>
        </div>
      </Card>

      {filteredIssues.length === 0 ? (
        <EmptyState message="No synced Jira issues match the active filters." />
      ) : (
        <Card as="section" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Detailed Jira Issue Log ({filteredIssues.length})</CardTitle>
            <span className="text-xs orbit-text-muted">Independent scrollable feed</span>
          </div>

          <ul className="orbit-scroll max-h-[600px] space-y-3 overflow-y-auto pr-1.5">
            {filteredIssues.map((issue) => {
              const isExpanded = expandedId === issue.id;
              const pk = issue.projectKey ?? issue.key.split('-')[0] ?? 'JIRA';
              return (
                <li key={issue.id} className="orbit-subsurface space-y-2.5 rounded-2xl p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="orbit-accent-soft rounded-lg px-2 py-0.5 font-mono text-xs font-bold">
                          {issue.key}
                        </span>
                        <Badge tone="neutral">{pk}</Badge>
                        {issue.issueType && <Badge tone="neutral">{issue.issueType}</Badge>}
                        <Badge
                          tone={
                            issue.priority === 'High' ||
                            issue.priority === 'Highest' ||
                            issue.priority === 'Critical'
                              ? 'warning'
                              : 'neutral'
                          }
                        >
                          {issue.priority ?? 'Medium'}
                        </Badge>
                        <Badge tone="info">{issue.status ?? 'Open'}</Badge>
                        <Badge tone={issue.visibility === 'restricted' ? 'danger' : 'success'}>
                          {issue.visibility}
                        </Badge>
                      </div>
                      <p className="text-sm font-semibold orbit-text-primary">{issue.title}</p>
                    </div>

                    <div className="flex items-center gap-2">
                      {issue.url && (
                        <a
                          href={issue.url}
                          target="_blank"
                          rel="noreferrer"
                          className="orbit-subsurface inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-semibold orbit-accent hover:border-[var(--accent-primary)]"
                        >
                          Jira <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setExpandedId(isExpanded ? null : issue.id)}
                      >
                        {isExpanded ? (
                          <>
                            Hide Detail <ChevronUp className="h-3.5 w-3.5" />
                          </>
                        ) : (
                          <>
                            Details <ChevronDown className="h-3.5 w-3.5" />
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  <div className="grid gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs orbit-text-secondary sm:grid-cols-2 lg:grid-cols-4">
                    <div className="flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 shrink-0 orbit-accent" />
                      <span>
                        <strong>Assignee:</strong> {issue.assignee ?? 'Unassigned'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 shrink-0 orbit-text-muted" />
                      <span>
                        <strong>Reporter:</strong> {issue.reporter ?? issue.creator ?? 'Unknown'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 shrink-0 orbit-accent" />
                      <span>
                        <strong>Synced:</strong> {formatDateTime(issue.syncedAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 shrink-0 orbit-text-muted" />
                      <span>
                        <strong>Jira Updated:</strong>{' '}
                        {formatDateTime(issue.sourceUpdatedAt ?? issue.createdAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] orbit-text-muted">
                    <div className="flex flex-wrap items-center gap-2">
                      {issue.connectionName && <span>Source: {issue.connectionName}</span>}
                      {issue.projectName && <span>· Project: {issue.projectName}</span>}
                      {typeof issue.commentCount === 'number' && (
                        <span>· {issue.commentCount} comment(s)</span>
                      )}
                      {issue.securityLevel && <span>· Security: {issue.securityLevel}</span>}
                    </div>
                    {issue.labels && issue.labels.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <Tag className="h-3 w-3 orbit-accent" />
                        {issue.labels.map((lbl) => (
                          <span
                            key={lbl}
                            className="rounded-md border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[10px]"
                          >
                            {lbl}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {isExpanded && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 text-xs">
                      <p className="mb-1 text-[10px] font-bold uppercase tracking-wider orbit-text-muted">
                        Normalized Indexed Payload &amp; Metadata
                      </p>
                      <pre className="orbit-scroll max-h-56 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] orbit-text-primary">
                        {issue.content ?? issue.title}
                      </pre>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
