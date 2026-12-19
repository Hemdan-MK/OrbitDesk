import { CheckCircle2, Cloud, Database, Loader2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './ui';

function isLocalApiUrl(apiBaseUrl: string): boolean {
  try {
    const parsed = new URL(apiBaseUrl);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1' ||
      parsed.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

function shouldEnableColdStartGate(apiBaseUrl: string, explicitEnabled?: boolean): boolean {
  if (typeof explicitEnabled === 'boolean') return explicitEnabled;
  if (import.meta.env.VITE_ENABLE_COLD_START_LOADER === 'true') return true;
  return !isLocalApiUrl(apiBaseUrl);
}

export function ColdStartGate({
  apiBaseUrl,
  enabled,
  graceDelayMs = 450,
  pollIntervalMs = 2500,
  children,
}: {
  apiBaseUrl: string;
  enabled?: boolean;
  graceDelayMs?: number;
  pollIntervalMs?: number;
  children: ReactNode;
}) {
  const active = shouldEnableColdStartGate(apiBaseUrl, enabled);
  const [ready, setReady] = useState(!active);
  const [showOverlay, setShowOverlay] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [checkingNow, setCheckingNow] = useState(false);

  const startedAtRef = useRef<number>(Date.now());
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountedRef = useRef(false);

  const clearPollTimer = () => {
    if (pollTimerRef.current !== null) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const probeHealth = useCallback(async (): Promise<boolean> => {
    const normalizedBase = apiBaseUrl.replace(/\/+$/, '');
    const controller = new AbortController();
    const abortTimer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(`${normalizedBase}/health`, {
        method: 'GET',
        signal: controller.signal,
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(abortTimer);
    }
  }, [apiBaseUrl]);

  const scheduleCheck = useCallback(
    (delayMs: number) => {
      clearPollTimer();
      pollTimerRef.current = setTimeout(() => {
        if (unmountedRef.current) return;
        setAttempts((prev) => prev + 1);
        void probeHealth().then((ok) => {
          if (unmountedRef.current) return;
          if (ok) {
            clearPollTimer();
            setReady(true);
            setShowOverlay(false);
            return;
          }
          setShowOverlay(true);
          scheduleCheck(pollIntervalMs);
        });
      }, delayMs);
    },
    [pollIntervalMs, probeHealth],
  );

  useEffect(() => {
    unmountedRef.current = false;
    if (!active) {
      setReady(true);
      return () => {
        unmountedRef.current = true;
      };
    }

    startedAtRef.current = Date.now();
    const graceTimer = setTimeout(() => {
      if (!unmountedRef.current) {
        setShowOverlay(true);
      }
    }, graceDelayMs);

    const elapsedTimer = setInterval(() => {
      if (!unmountedRef.current) {
        setElapsedSeconds(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }
    }, 1000);

    setAttempts(1);
    void probeHealth().then((ok) => {
      if (unmountedRef.current) return;
      clearTimeout(graceTimer);
      if (ok) {
        setReady(true);
        setShowOverlay(false);
        return;
      }
      setShowOverlay(true);
      scheduleCheck(pollIntervalMs);
    });

    return () => {
      unmountedRef.current = true;
      clearTimeout(graceTimer);
      clearInterval(elapsedTimer);
      clearPollTimer();
    };
  }, [active, graceDelayMs, pollIntervalMs, probeHealth, scheduleCheck]);

  async function handleCheckNow() {
    if (checkingNow) return;
    setCheckingNow(true);
    clearPollTimer();
    setAttempts((prev) => prev + 1);
    const ok = await probeHealth();
    if (unmountedRef.current) return;
    setCheckingNow(false);
    if (ok) {
      setReady(true);
      setShowOverlay(false);
    } else {
      scheduleCheck(pollIntervalMs);
    }
  }

  if (ready) {
    return <>{children}</>;
  }

  if (!showOverlay) {
    return <div className="orbit-backdrop min-h-screen" aria-busy="true" />;
  }

  const stage = elapsedSeconds >= 12 ? 2 : elapsedSeconds >= 4 ? 1 : 0;
  const steps = [
    { label: 'Waking cloud container', icon: Cloud, done: stage > 0, active: stage === 0 },
    {
      label: 'Connecting PostgreSQL & Redis',
      icon: Database,
      done: stage > 1,
      active: stage === 1,
    },
    { label: 'Opening OrbitDesk workspace', icon: CheckCircle2, done: false, active: stage === 2 },
  ];

  return (
    <main
      className="orbit-backdrop flex min-h-screen items-center justify-center p-6"
      role="status"
      aria-live="polite"
    >
      <div className="orbit-surface w-full max-w-lg space-y-6 rounded-[28px] p-8 text-center">
        <div className="relative mx-auto flex h-16 w-16 items-center justify-center">
          <div className="absolute inset-0 animate-spin rounded-full border-2 border-[var(--accent-soft)] border-t-[var(--accent-primary)]" />
          <div className="orbit-accent-bg flex h-11 w-11 items-center justify-center rounded-2xl text-lg font-bold">
            O
          </div>
        </div>

        <div className="space-y-2">
          <span className="orbit-pill-glass inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider orbit-accent">
            <Cloud className="h-3.5 w-3.5" /> Free-Tier Cloud Startup
          </span>
          <h1 className="text-xl font-bold tracking-tight orbit-text-primary">
            Waking Up OrbitDesk Server…
          </h1>
          <p className="text-sm leading-relaxed orbit-text-secondary">
            OrbitDesk is hosted on a free cloud tier, so the backend spins down when idle. Please
            wait a few seconds while it finishes a cold start — the workspace will open
            automatically.
          </p>
        </div>

        <ul className="space-y-2 text-left">
          {steps.map((item) => {
            const Icon = item.icon;
            return (
              <li
                key={item.label}
                className="orbit-subsurface flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs"
              >
                <span className="flex items-center gap-2.5 font-semibold orbit-text-primary">
                  <Icon
                    className={`h-4 w-4 ${
                      item.done
                        ? 'text-emerald-500'
                        : item.active
                          ? 'orbit-accent'
                          : 'orbit-text-muted'
                    }`}
                  />
                  {item.label}
                </span>
                {item.done ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                ) : item.active ? (
                  <Loader2 className="h-4 w-4 animate-spin orbit-accent" />
                ) : (
                  <span className="h-2 w-2 rounded-full bg-slate-400/40" />
                )}
              </li>
            );
          })}
        </ul>

        <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
          <p className="font-mono text-xs orbit-text-muted">
            Elapsed: {elapsedSeconds}s · Attempt #{attempts} · Typical cold start: 15–45s
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={checkingNow}
              onClick={() => void handleCheckNow()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingNow ? 'animate-spin' : ''}`} />
              {checkingNow ? 'Checking…' : 'Check Again Now'}
            </Button>
            {elapsedSeconds >= 20 && (
              <Button size="sm" variant="ghost" onClick={() => setReady(true)}>
                Continue to App Anyway
              </Button>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
