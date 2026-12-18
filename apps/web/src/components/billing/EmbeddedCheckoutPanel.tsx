import { EmbeddedCheckout, EmbeddedCheckoutProvider } from '@stripe/react-stripe-js';
import { loadStripe } from '@stripe/stripe-js';
import { CreditCard, Lock, ShieldCheck } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { AlertBanner, Badge, Button, Card, CardTitle } from '../ui';

export interface EmbeddedCheckoutSessionState {
  checkoutSessionId: string;
  clientSecret?: string | null;
  publishableKey?: string | null;
  mode?: 'stripe_embedded' | 'stripe_test_embedded';
  targetPlanCode: 'free' | 'pro';
  status: string;
  paymentProvider?: string;
}

export function EmbeddedCheckoutPanel({
  checkout,
  busy,
  onCompleteTestCheckout,
  onDismiss,
}: {
  checkout: EmbeddedCheckoutSessionState;
  busy: boolean;
  onCompleteTestCheckout: () => Promise<void>;
  onDismiss: () => void;
}) {
  const effectivePublishableKey =
    checkout.publishableKey || import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || '';
  const isLiveStripeEmbedded =
    checkout.mode === 'stripe_embedded' &&
    Boolean(checkout.clientSecret) &&
    Boolean(effectivePublishableKey);

  const stripePromise = useMemo(
    () => (isLiveStripeEmbedded ? loadStripe(effectivePublishableKey) : null),
    [isLiveStripeEmbedded, effectivePublishableKey],
  );

  const [email, setEmail] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [cardholder, setCardholder] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  function fillTestCard() {
    setCardNumber('4242 4242 4242 4242');
    setExpiry('12/28');
    setCvc('424');
    setCardholder('OrbitDesk Demo Owner');
    if (!email) setEmail('billing@orbitdesk.demo');
    setFormError(null);
  }

  async function handleSubmitTestForm(e: FormEvent) {
    e.preventDefault();
    const digits = cardNumber.replace(/\s+/g, '');
    if (digits.length < 12) {
      setFormError('Enter a valid card number or click "Fill Test Card 4242".');
      return;
    }
    setFormError(null);
    await onCompleteTestCheckout();
  }

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <div className="flex items-center gap-2">
          <CreditCard className="orbit-accent h-4 w-4" />
          <CardTitle>Stripe Embedded Checkout</CardTitle>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone="warning">{checkout.status}</Badge>
          <Button variant="ghost" size="sm" onClick={onDismiss}>
            Close
          </Button>
        </div>
      </div>

      {isLiveStripeEmbedded && stripePromise && checkout.clientSecret ? (
        <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-white p-2">
          <EmbeddedCheckoutProvider
            stripe={stripePromise}
            options={{ clientSecret: checkout.clientSecret }}
          >
            <EmbeddedCheckout />
          </EmbeddedCheckoutProvider>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-5">
          <div className="orbit-subsurface space-y-3 rounded-xl p-4 md:col-span-2">
            <p className="text-xs font-semibold uppercase tracking-wider orbit-text-muted">
              Subscribe to OrbitDesk Pro
            </p>
            <p className="text-2xl font-bold orbit-text-primary">
              $49.00 <span className="text-sm font-normal orbit-text-secondary">/ month</span>
            </p>
            <p className="text-xs leading-relaxed orbit-text-secondary">
              Embedded test gateway for session{' '}
              <code className="font-mono orbit-accent">{checkout.checkoutSessionId}</code>.
              Submitting completes an HMAC-signed{' '}
              <code className="font-mono">checkout.session.completed</code> webhook through your
              backend ledger.
            </p>
            <Button variant="secondary" size="sm" type="button" onClick={fillTestCard}>
              Fill Test Card 4242
            </Button>
          </div>

          <form onSubmit={(e) => void handleSubmitTestForm(e)} className="space-y-3 md:col-span-3">
            {formError && <AlertBanner tone="error">{formError}</AlertBanner>}

            <label className="flex flex-col gap-1 text-xs font-medium orbit-label">
              Billing Email
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="billing@company.com"
                className="rounded-xl px-3 py-2 text-sm"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium orbit-label">
              Card Information
              <input
                type="text"
                required
                inputMode="numeric"
                value={cardNumber}
                onChange={(e) => setCardNumber(e.target.value)}
                placeholder="4242 4242 4242 4242"
                className="rounded-xl px-3 py-2 font-mono text-sm"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-xs font-medium orbit-label">
                Expiry
                <input
                  type="text"
                  required
                  value={expiry}
                  onChange={(e) => setExpiry(e.target.value)}
                  placeholder="MM / YY"
                  className="rounded-xl px-3 py-2 font-mono text-sm"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium orbit-label">
                CVC
                <input
                  type="text"
                  required
                  value={cvc}
                  onChange={(e) => setCvc(e.target.value)}
                  placeholder="424"
                  className="rounded-xl px-3 py-2 font-mono text-sm"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1 text-xs font-medium orbit-label">
              Cardholder Name
              <input
                type="text"
                required
                value={cardholder}
                onChange={(e) => setCardholder(e.target.value)}
                placeholder="Alex Rivera"
                className="rounded-xl px-3 py-2 text-sm"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="inline-flex items-center gap-1 text-[11px] orbit-text-muted">
                <Lock className="h-3 w-3" /> Secured by Stripe Test Webhook
              </span>
              <Button type="submit" disabled={busy}>
                <ShieldCheck className="h-4 w-4" />
                {busy ? 'Processing Payment…' : 'Pay $49.00 & Subscribe'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </Card>
  );
}
