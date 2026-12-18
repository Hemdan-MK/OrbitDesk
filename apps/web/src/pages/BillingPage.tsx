import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CreditCard, ShieldCheck, Sparkles } from 'lucide-react';
import { useState } from 'react';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  CardTitle,
  PageHeader,
  ProgressBar,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import {
  cancelSubscription,
  completeTestCheckout,
  fetchBillingSnapshot,
  initiateCheckout,
} from '../lib/api';

interface PendingCheckoutState {
  checkoutSessionId: string;
  targetPlanCode: 'free' | 'pro';
  status: string;
  paymentProvider?: string;
}

export function BillingPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(
    null,
  );
  const [pendingCheckout, setPendingCheckout] = useState<PendingCheckoutState | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const billingQuery = useQuery({
    queryKey: ['billing', session?.activeOrganization.id],
    queryFn: () => fetchBillingSnapshot(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const data = billingQuery.data;

  async function handleStartUpgrade() {
    if (!session) return;
    setBusyAction('checkout');
    try {
      const res = await initiateCheckout(apiBaseUrl, session.token, 'pro');
      setPendingCheckout({
        checkoutSessionId: res.checkoutSessionId,
        targetPlanCode: res.targetPlanCode === 'free' ? 'free' : 'pro',
        status: res.status,
        paymentProvider: res.paymentProvider ?? 'stripe_test',
      });
      setNotice({
        tone: 'info',
        text: `Checkout session ${res.checkoutSessionId} (${res.status}).`,
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to initiate checkout',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCompleteTestPayment() {
    if (!session || !pendingCheckout) return;
    setBusyAction('complete-test');
    try {
      const res = await completeTestCheckout(
        apiBaseUrl,
        session.token,
        pendingCheckout.checkoutSessionId,
        pendingCheckout.targetPlanCode,
      );
      setPendingCheckout(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['billing'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] }),
      ]);
      setNotice({
        tone: 'success',
        text: `Signed billing webhook verified — workspace upgraded to ${res.subscription.planName} (${res.subscription.planCode}).`,
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to complete test checkout',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCancel() {
    if (!session) return;
    setBusyAction('cancel');
    try {
      await cancelSubscription(apiBaseUrl, session.token);
      setNotice({ tone: 'info', text: 'Subscription marked to cancel at period end.' });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Cancel request failed',
      });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Usage & Subscription Dashboard"
        description="Server-side usage ledger and plan quotas enforced prior to AI & workflow execution."
      />

      {notice && <AlertBanner tone={notice.tone}>{notice.text}</AlertBanner>}

      {data && (
        <>
          <Card className="space-y-5">
            <dl className="grid gap-4 sm:grid-cols-4">
              <div className="orbit-subsurface rounded-xl p-3.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                  Current Plan
                </dt>
                <dd className="mt-1.5 flex items-center gap-2 text-lg font-bold uppercase text-cyan-400">
                  <span>{data.planCode}</span>
                  <Badge tone={data.planCode === 'pro' ? 'success' : 'neutral'}>
                    {data.planCode === 'pro' ? 'Active Pro' : 'Starter Quota'}
                  </Badge>
                </dd>
              </div>
              <div className="orbit-subsurface rounded-xl p-3.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                  Monthly AI Requests
                </dt>
                <dd className="mt-1.5 space-y-2 text-lg font-bold orbit-text-primary">
                  <div>
                    {data.usage.aiRequests} / {data.limits.aiRequestsPerMonth}
                  </div>
                  <ProgressBar value={data.usage.aiRequests} max={data.limits.aiRequestsPerMonth} />
                </dd>
              </div>
              <div className="orbit-subsurface rounded-xl p-3.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                  Workflow Runs
                </dt>
                <dd className="mt-1.5 text-lg font-bold orbit-text-primary">
                  {data.usage.workflowRuns}
                </dd>
              </div>
              <div className="orbit-subsurface rounded-xl p-3.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                  Input / Output Tokens
                </dt>
                <dd className="mt-1.5 font-mono text-base font-bold orbit-text-primary">
                  {data.usage.tokensInput} / {data.usage.tokensOutput}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-4">
              <Button disabled={busyAction !== null} onClick={() => void handleStartUpgrade()}>
                <Sparkles className="h-4 w-4" />
                {busyAction === 'checkout' ? 'Initiating…' : 'Upgrade to Pro'}
              </Button>
              <Button
                variant="secondary"
                disabled={busyAction !== null}
                onClick={() => void handleCancel()}
              >
                {busyAction === 'cancel' ? 'Updating…' : 'Cancel at Period End'}
              </Button>
            </div>
          </Card>

          {pendingCheckout && (
            <Card className="space-y-3 border-cyan-400/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-cyan-400" />
                  <CardTitle>Interactive Test Checkout Sandbox</CardTitle>
                </div>
                <Badge tone="warning">{pendingCheckout.status}</Badge>
              </div>
              <p className="text-xs leading-relaxed orbit-text-secondary">
                Session{' '}
                <code className="font-mono text-cyan-400">{pendingCheckout.checkoutSessionId}</code>{' '}
                is awaiting a signed webhook confirmation for plan{' '}
                <strong className="uppercase orbit-text-primary">
                  {pendingCheckout.targetPlanCode}
                </strong>
                . Real upgrades never trust client clicks directly; clicking confirm dispatches an
                HMAC-signed <code className="font-mono">checkout.session.completed</code> webhook in{' '}
                <code className="font-mono">
                  {pendingCheckout.paymentProvider ?? 'stripe_test'}
                </code>{' '}
                mode.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {(pendingCheckout.paymentProvider ?? 'stripe_test') === 'stripe_test' && (
                  <Button
                    disabled={busyAction !== null}
                    onClick={() => void handleCompleteTestPayment()}
                  >
                    <ShieldCheck className="h-4 w-4" />
                    {busyAction === 'complete-test'
                      ? 'Verifying Signed Webhook…'
                      : 'Complete Test Payment & Activate Pro'}
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setPendingCheckout(null)}>
                  Dismiss
                </Button>
              </div>
            </Card>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <div className="flex items-center justify-between">
                <CardTitle>Starter Tier</CardTitle>
                {data.planCode === 'free' && <Badge tone="info">Current</Badge>}
              </div>
              <p className="mt-1 text-2xl font-bold orbit-text-primary">$0 / month</p>
              <ul className="mt-3 space-y-2 text-sm orbit-text-secondary">
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-emerald-400" /> 25 AI requests / month
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-emerald-400" /> Up to 3 organization seats
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-emerald-400" /> Human-in-the-loop approvals &amp;
                  audit logs
                </li>
              </ul>
            </Card>

            <Card className="border-indigo-400/40">
              <div className="flex items-center justify-between">
                <CardTitle>OrbitDesk Pro</CardTitle>
                {data.planCode === 'pro' ? (
                  <Badge tone="success">Current</Badge>
                ) : (
                  <Badge tone="info">Recommended</Badge>
                )}
              </div>
              <p className="mt-1 text-2xl font-bold orbit-text-primary">
                Expanded Enterprise Quota
              </p>
              <ul className="mt-3 space-y-2 text-sm orbit-text-secondary">
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-cyan-400" /> High-volume Gemini RAG &amp; workflow
                  runs
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-cyan-400" /> Cross-platform Jira, Slack, Drive
                  &amp; GitHub sync
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-cyan-400" /> Periodic background auto-sync &amp;
                  priority queues
                </li>
              </ul>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
