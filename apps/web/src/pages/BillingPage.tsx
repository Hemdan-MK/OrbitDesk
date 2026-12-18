import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { AlertBanner, Button, Card, PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { cancelSubscription, fetchBillingSnapshot, initiateCheckout } from '../lib/api';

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
      <PageHeader
        title="Usage & Subscription Dashboard"
        description="Server-side usage ledger and plan quotas enforced prior to AI & workflow execution."
      />

      {notice && <AlertBanner tone="info">{notice}</AlertBanner>}

      {data && (
        <Card className="space-y-4">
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
            <Button
              onClick={() =>
                void initiateCheckout(apiBaseUrl, session!.token, 'pro').then((res) =>
                  setNotice(`Checkout session ${res.checkoutSessionId} (${res.status}).`),
                )
              }
            >
              Upgrade to Pro
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                void cancelSubscription(apiBaseUrl, session!.token).then(() =>
                  setNotice('Subscription marked to cancel at period end.'),
                )
              }
            >
              Cancel at Period End
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
