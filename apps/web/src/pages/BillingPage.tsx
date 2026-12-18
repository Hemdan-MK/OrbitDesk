import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Bot, Check, CheckCircle2, Cpu, CreditCard, DollarSign } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  EmbeddedCheckoutPanel,
  type EmbeddedCheckoutSessionState,
} from '../components/billing/EmbeddedCheckoutPanel';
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
  cancelSubscriptionNow,
  completeTestCheckout,
  fetchBillingSnapshot,
  fetchDashboardOverview,
  initiateCheckout,
} from '../lib/api';

export function BillingPage() {
  const { apiBaseUrl, session } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const [notice, setNotice] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(
    null,
  );
  const [pendingCheckout, setPendingCheckout] = useState<EmbeddedCheckoutSessionState | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const billingQuery = useQuery({
    queryKey: ['billing', session?.activeOrganization.id],
    queryFn: () => fetchBillingSnapshot(apiBaseUrl, session!.token),
    enabled: Boolean(session),
  });

  const overviewQuery = useQuery({
    queryKey: ['dashboard-overview', session?.activeOrganization.id],
    queryFn: () => fetchDashboardOverview(apiBaseUrl, session!.token),
    enabled: Boolean(session),
    retry: false,
  });

  const aiMetrics = overviewQuery.data?.aiMetrics;
  const hasAiTelemetry = Boolean(aiMetrics && typeof aiMetrics.monthlyAiRequests === 'number');

  const returnSessionId = searchParams.get('session_id');
  useEffect(() => {
    if (returnSessionId) {
      setNotice({
        tone: 'success',
        text: `Checkout returned for session ${returnSessionId}. Subscription updates as soon as webhook confirmation arrives.`,
      });
    }
  }, [returnSessionId]);

  const data = billingQuery.data;

  async function handleStartUpgrade() {
    if (!session) return;
    setBusyAction('checkout');
    try {
      const res = await initiateCheckout(apiBaseUrl, session.token, 'pro');
      setPendingCheckout({
        checkoutSessionId: res.checkoutSessionId,
        clientSecret: res.clientSecret,
        publishableKey: res.publishableKey,
        mode: res.mode,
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
        text: `Payment verified — workspace upgraded to ${res.subscription.planName} (${res.subscription.planCode}).`,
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

  async function handleCancelNow() {
    if (!session) return;
    setBusyAction('cancel-now');
    try {
      await cancelSubscriptionNow(apiBaseUrl, session.token);
      setPendingCheckout(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['billing'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] }),
      ]);
      setNotice({
        tone: 'info',
        text: 'Subscription canceled immediately and reverted to Starter (free) plan.',
      });
    } catch (err) {
      setNotice({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Immediate cancellation failed',
      });
    } finally {
      setBusyAction(null);
    }
  }

  const isPro = data?.planCode === 'pro';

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
                <dd className="mt-1.5 flex items-center gap-2 text-lg font-bold uppercase orbit-accent">
                  <span>{data.planCode}</span>
                  <Badge tone={isPro ? 'success' : 'neutral'}>
                    {isPro ? 'Pro Plan Active' : 'Starter Quota'}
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

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-4">
              {isPro ? (
                <Badge tone="success">
                  <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Pro Subscription Active
                </Badge>
              ) : (
                <Button disabled={busyAction !== null} onClick={() => void handleStartUpgrade()}>
                  <CreditCard className="h-4 w-4" />
                  {busyAction === 'checkout' ? 'Initiating…' : 'Upgrade to Pro'}
                </Button>
              )}
              <Button
                variant="secondary"
                disabled={busyAction !== null}
                onClick={() => void handleCancel()}
              >
                {busyAction === 'cancel' ? 'Updating…' : 'Cancel at Period End'}
              </Button>
              <Button
                variant="danger"
                disabled={busyAction !== null || !isPro}
                onClick={() => void handleCancelNow()}
              >
                {busyAction === 'cancel-now' ? 'Canceling…' : 'Subscription Cancel Now'}
              </Button>
            </div>
          </Card>

          {pendingCheckout && !isPro && (
            <EmbeddedCheckoutPanel
              checkout={pendingCheckout}
              busy={busyAction === 'complete-test'}
              onCompleteTestCheckout={handleCompleteTestPayment}
              onDismiss={() => setPendingCheckout(null)}
            />
          )}

          {hasAiTelemetry && aiMetrics && (
            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>AI Usage, Latency &amp; Provider Telemetry</CardTitle>
                  <p className="mt-0.5 text-xs orbit-text-secondary">
                    Real-time LLM inference, vector RAG engine, latency, and estimated monthly
                    spend.
                  </p>
                </div>
                {aiMetrics.aiProvider && (
                  <Badge
                    tone={aiMetrics.aiProvider === 'local_deterministic' ? 'warning' : 'success'}
                  >
                    <Cpu className="mr-1 h-3 w-3" />
                    LLM: {aiMetrics.aiProvider}
                    {aiMetrics.embeddingProvider ? ` · RAG: ${aiMetrics.embeddingProvider}` : ''}
                  </Badge>
                )}
              </div>

              <dl className="grid gap-4 sm:grid-cols-4">
                <div className="orbit-subsurface rounded-xl p-3.5">
                  <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                    <Bot className="h-3.5 w-3.5 orbit-accent" /> AI Requests Quota
                  </dt>
                  <dd className="mt-2 space-y-2 text-lg font-bold orbit-text-primary">
                    <div>
                      {aiMetrics.monthlyAiRequests} / {aiMetrics.monthlyAiLimit}
                    </div>
                    <ProgressBar
                      value={aiMetrics.monthlyAiRequests}
                      max={aiMetrics.monthlyAiLimit}
                    />
                  </dd>
                </div>

                <div className="orbit-subsurface rounded-xl p-3.5">
                  <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                    <Activity className="h-3.5 w-3.5 orbit-accent" /> Average Latency
                  </dt>
                  <dd className="mt-2 font-mono text-lg font-bold orbit-text-primary">
                    {aiMetrics.avgLatencyMs} ms
                  </dd>
                  <p className="mt-0.5 text-[11px] orbit-text-secondary">
                    Mean completion time across workflow &amp; chat turns
                  </p>
                </div>

                <div className="orbit-subsurface rounded-xl p-3.5">
                  <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                    <DollarSign className="h-3.5 w-3.5 orbit-accent" /> Estimated Cost
                  </dt>
                  <dd className="mt-2 font-mono text-lg font-bold orbit-text-primary">
                    ${aiMetrics.estimatedCostUsd.toFixed(4)}
                  </dd>
                  <p className="mt-0.5 text-[11px] orbit-text-secondary">
                    Current billing cycle token estimate
                  </p>
                </div>

                <div className="orbit-subsurface rounded-xl p-3.5">
                  <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider orbit-text-muted">
                    <Cpu className="h-3.5 w-3.5 orbit-accent" /> Active Engine
                  </dt>
                  <dd className="mt-2 text-sm font-semibold orbit-text-primary">
                    {aiMetrics.aiProvider ?? 'gemini'}
                  </dd>
                  <p className="mt-0.5 text-[11px] orbit-text-secondary">
                    Embeddings: {aiMetrics.embeddingProvider ?? 'gemini'}
                  </p>
                </div>
              </dl>
            </Card>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <div className="flex items-center justify-between">
                <CardTitle>Starter Tier</CardTitle>
                {!isPro && <Badge tone="info">Current</Badge>}
              </div>
              <p className="mt-1 text-2xl font-bold orbit-text-primary">$0 / month</p>
              <ul className="mt-3 space-y-2 text-sm orbit-text-secondary">
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-emerald-500" /> 25 AI requests / month
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-emerald-500" /> Up to 3 organization seats
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-emerald-500" /> Human-in-the-loop approvals &amp;
                  audit logs
                </li>
              </ul>
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <CardTitle>OrbitDesk Pro</CardTitle>
                {isPro ? (
                  <Badge tone="success">Current</Badge>
                ) : (
                  <Badge tone="info">$49 / mo</Badge>
                )}
              </div>
              <p className="mt-1 text-2xl font-bold orbit-text-primary">
                Expanded Enterprise Quota
              </p>
              <ul className="mt-3 space-y-2 text-sm orbit-text-secondary">
                <li className="flex items-center gap-2">
                  <Check className="orbit-accent h-4 w-4" /> High-volume Gemini RAG &amp; workflow
                  runs
                </li>
                <li className="flex items-center gap-2">
                  <Check className="orbit-accent h-4 w-4" /> Cross-platform Jira, Slack, Drive &amp;
                  GitHub sync
                </li>
                <li className="flex items-center gap-2">
                  <Check className="orbit-accent h-4 w-4" /> Periodic background auto-sync &amp;
                  GraphQL API access
                </li>
              </ul>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
