import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  cancelSubscription,
  fetchAuditEvents,
  fetchBillingSnapshot,
  initiateCheckout,
} from '../lib/api';

export function BillingPage() {
  const { apiBaseUrl, session } = useAuth();
  const [notice, setNotice] = useState<string | null>(null);

  const billingQuery = useQuery({
    queryKey: ['billing', session?.activeOrganization.id],
    queryFn: () => fetchBillingSnapshot(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const data = billingQuery.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Usage &amp; Subscription Dashboard</h1>
        <p className="text-sm text-slate-600">
          Server-side usage ledger and plan quotas enforced prior to AI &amp; workflow execution.
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900">
          {notice}
        </div>
      )}

      {data && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <dl className="grid gap-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs uppercase text-slate-500">Current Plan</dt>
              <dd className="mt-1 text-lg font-bold uppercase text-indigo-700">{data.planCode}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-slate-500">Monthly AI Requests</dt>
              <dd className="mt-1 text-lg font-bold">
                {data.usage.aiRequests} / {data.limits.aiRequestsPerMonth}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-slate-500">Workflow Runs</dt>
              <dd className="mt-1 text-lg font-bold">{data.usage.workflowRuns}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-slate-500">Input / Output Tokens</dt>
              <dd className="mt-1 text-lg font-bold">
                {data.usage.tokensInput} / {data.usage.tokensOutput}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() =>
                void initiateCheckout(apiBaseUrl, session!.token, 'pro').then((res) =>
                  setNotice(`Checkout session ${res.checkoutSessionId} (${res.status}).`),
                )
              }
              className="rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Upgrade to Pro
            </button>
            <button
              type="button"
              onClick={() =>
                void cancelSubscription(apiBaseUrl, session!.token).then(() =>
                  setNotice('Subscription marked to cancel at period end.'),
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700"
            >
              Cancel at Period End
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function AuditLogsPage() {
  const { apiBaseUrl, session } = useAuth();
  const auditQuery = useQuery({
    queryKey: ['audit-events', session?.activeOrganization.id],
    queryFn: () => fetchAuditEvents(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Audit Logs</h1>
        <p className="text-sm text-slate-600">
          Append-only tenant-scoped audit trail for authentication, integrations, approvals, and
          billing.
        </p>
      </div>

      {auditQuery.error && (
        <div
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          role="alert"
        >
          {auditQuery.error.message}
        </div>
      )}

      <ul className="space-y-2">
        {(auditQuery.data?.events ?? []).map((evt) => (
          <li
            key={evt.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-xs"
          >
            <div>
              <strong className="text-slate-900">{evt.action}</strong> ·{' '}
              <span className="text-slate-600">{evt.resourceType}</span>
            </div>
            <div className="text-xs font-mono text-slate-500">{evt.createdAt}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
