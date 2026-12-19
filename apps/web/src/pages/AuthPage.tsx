import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowRight,
  Building2,
  ExternalLink,
  GitBranch,
  Layers,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { SystemHealthCard } from '../components/SystemHealthCard';
import { AlertBanner, Button, Card } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { loginUser, registerUser } from '../lib/api';

const PORTFOLIO_URL = 'https://hemdan-iota.vercel.app/';
const GITHUB_URL = 'https://github.com/Hemdan-MK/OrbitDesk';

const LoginFormSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const RegisterFormSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  displayName: z.string().min(1, 'Display name is required'),
  organizationName: z.string().min(2, 'Organization name must be at least 2 characters'),
});

const HIGHLIGHTS = [
  {
    icon: Layers,
    title: 'Cross-Platform Context',
    description: 'Correlate Jira, Slack, Google Drive, and GitHub with strict tenant ACLs.',
  },
  {
    icon: ShieldCheck,
    title: 'Human-Approved Execution',
    description: 'Every external write pauses in the Approval Center before running.',
  },
  {
    icon: GitBranch,
    title: 'Durable Checkpointed Workflows',
    description: 'BullMQ orchestration with citations, abstention, and append-only audit logs.',
  },
];

function resolveSafeRedirectTarget(state: unknown): string {
  if (!state || typeof state !== 'object' || !('from' in state)) {
    return '/';
  }
  const candidate = (state as { from?: unknown }).from;
  if (
    typeof candidate === 'string' &&
    candidate.startsWith('/') &&
    !candidate.startsWith('//') &&
    !candidate.startsWith('/login') &&
    !candidate.startsWith('/register')
  ) {
    return candidate;
  }
  return '/';
}

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { apiBaseUrl, setSession } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState<string | null>(null);
  const redirectTarget = resolveSafeRedirectTarget(location.state);

  const loginForm = useForm<z.infer<typeof LoginFormSchema>>({
    resolver: zodResolver(LoginFormSchema),
    defaultValues: { email: '', password: '' },
  });

  const registerForm = useForm<z.infer<typeof RegisterFormSchema>>({
    resolver: zodResolver(RegisterFormSchema),
    defaultValues: { email: '', password: '', displayName: '', organizationName: '' },
  });

  async function onLogin(values: z.infer<typeof LoginFormSchema>) {
    setServerError(null);
    try {
      const session = await loginUser(apiBaseUrl, values);
      setSession(session);
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Sign in failed');
    }
  }

  async function onRegister(values: z.infer<typeof RegisterFormSchema>) {
    setServerError(null);
    try {
      const session = await registerUser(apiBaseUrl, values);
      setSession(session);
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Registration failed');
    }
  }

  return (
    <div className="orbit-backdrop flex min-h-screen flex-col justify-between px-4 py-8 md:px-8">
      <div className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-8 lg:grid-cols-12">
        <section className="space-y-6 lg:col-span-6">
          <div className="flex items-center gap-3">
            <div className="orbit-accent-bg flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-lg font-bold">
              O
            </div>
            <div>
              <p className="text-lg font-bold tracking-tight orbit-text-primary">OrbitDesk</p>
              <p className="orbit-accent text-xs font-semibold uppercase tracking-wider">
                Cross-Platform Workflow Intelligence
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl font-bold leading-tight tracking-tight orbit-text-primary sm:text-4xl">
              Ask once. Understand everything. Execute approved actions across your business tools.
            </h1>
            <p className="max-w-xl text-sm leading-relaxed orbit-text-secondary">
              One secure multi-tenant workspace connecting your engineering tickets, team
              conversations, documentation, and pull requests into evidence-backed workflows.
            </p>
          </div>

          <ul className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.title}
                  className="orbit-surface flex items-start gap-3 rounded-2xl px-4 py-3"
                >
                  <span className="orbit-accent-soft mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold orbit-text-primary">{item.title}</p>
                    <p className="mt-0.5 text-xs orbit-text-secondary">{item.description}</p>
                  </div>
                </li>
              );
            })}
          </ul>

          <SystemHealthCard apiBaseUrl={apiBaseUrl} />
        </section>

        <section className="lg:col-span-6 lg:pl-6">
          <Card as="div" className="mx-auto w-full max-w-md space-y-6 rounded-[28px] p-7">
            <div
              className="orbit-pill-glass grid grid-cols-2 p-1"
              role="navigation"
              aria-label="Authentication Mode"
            >
              <Link
                to="/login"
                className={`rounded-full py-2 text-center text-xs font-semibold transition ${
                  mode === 'login'
                    ? 'orbit-pill-active'
                    : 'orbit-text-secondary hover:text-[var(--text-primary)]'
                }`}
              >
                Sign In
              </Link>
              <Link
                to="/register"
                className={`rounded-full py-2 text-center text-xs font-semibold transition ${
                  mode === 'register'
                    ? 'orbit-pill-active'
                    : 'orbit-text-secondary hover:text-[var(--text-primary)]'
                }`}
              >
                Create Account
              </Link>
            </div>

            <div className="space-y-1">
              <h2 id="auth-heading" className="text-xl font-bold tracking-tight orbit-text-primary">
                {mode === 'login' ? 'Sign In to Workspace' : 'Create Organization'}
              </h2>
              <p className="text-xs orbit-text-secondary">
                {mode === 'login'
                  ? 'Enter your credentials to open your tenant workspace.'
                  : 'Spin up an isolated multi-tenant organization in seconds.'}
              </p>
            </div>

            {serverError && <AlertBanner tone="error">{serverError}</AlertBanner>}

            {mode === 'login' ? (
              <form onSubmit={(e) => void loginForm.handleSubmit(onLogin)(e)} className="space-y-4">
                <label className="flex flex-col gap-1.5 text-xs font-semibold orbit-label">
                  Email
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 orbit-text-muted" />
                    <input
                      type="email"
                      {...loginForm.register('email')}
                      placeholder="owner@orbitdesk.demo"
                      className="w-full rounded-xl py-2.5 pl-9 pr-3 text-sm font-normal"
                    />
                  </div>
                  {loginForm.formState.errors.email && (
                    <span className="text-xs font-normal text-red-500">
                      {loginForm.formState.errors.email.message}
                    </span>
                  )}
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold orbit-label">
                  Password
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 orbit-text-muted" />
                    <input
                      type="password"
                      {...loginForm.register('password')}
                      placeholder="Minimum 8 characters"
                      className="w-full rounded-xl py-2.5 pl-9 pr-3 text-sm font-normal"
                    />
                  </div>
                  {loginForm.formState.errors.password && (
                    <span className="text-xs font-normal text-red-500">
                      {loginForm.formState.errors.password.message}
                    </span>
                  )}
                </label>

                <Button
                  type="submit"
                  className="w-full py-2.5"
                  disabled={loginForm.formState.isSubmitting}
                >
                  {loginForm.formState.isSubmitting ? 'Signing in…' : 'Sign in'}
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </form>
            ) : (
              <form
                onSubmit={(e) => void registerForm.handleSubmit(onRegister)(e)}
                className="space-y-3.5"
              >
                <label className="flex flex-col gap-1.5 text-xs font-semibold orbit-label">
                  Email
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 orbit-text-muted" />
                    <input
                      type="email"
                      {...registerForm.register('email')}
                      placeholder="owner@company.com"
                      className="w-full rounded-xl py-2.5 pl-9 pr-3 text-sm font-normal"
                    />
                  </div>
                  {registerForm.formState.errors.email && (
                    <span className="text-xs font-normal text-red-500">
                      {registerForm.formState.errors.email.message}
                    </span>
                  )}
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold orbit-label">
                  Password
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 orbit-text-muted" />
                    <input
                      type="password"
                      {...registerForm.register('password')}
                      placeholder="Minimum 8 characters"
                      className="w-full rounded-xl py-2.5 pl-9 pr-3 text-sm font-normal"
                    />
                  </div>
                  {registerForm.formState.errors.password && (
                    <span className="text-xs font-normal text-red-500">
                      {registerForm.formState.errors.password.message}
                    </span>
                  )}
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold orbit-label">
                  Display Name
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 orbit-text-muted" />
                    <input
                      type="text"
                      {...registerForm.register('displayName')}
                      placeholder="Alex Rivera"
                      className="w-full rounded-xl py-2.5 pl-9 pr-3 text-sm font-normal"
                    />
                  </div>
                  {registerForm.formState.errors.displayName && (
                    <span className="text-xs font-normal text-red-500">
                      {registerForm.formState.errors.displayName.message}
                    </span>
                  )}
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold orbit-label">
                  Organization Name
                  <div className="relative">
                    <Building2 className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 orbit-text-muted" />
                    <input
                      type="text"
                      {...registerForm.register('organizationName')}
                      placeholder="Acme Operations"
                      className="w-full rounded-xl py-2.5 pl-9 pr-3 text-sm font-normal"
                    />
                  </div>
                  {registerForm.formState.errors.organizationName && (
                    <span className="text-xs font-normal text-red-500">
                      {registerForm.formState.errors.organizationName.message}
                    </span>
                  )}
                </label>

                <Button
                  type="submit"
                  className="w-full py-2.5"
                  disabled={registerForm.formState.isSubmitting}
                >
                  {registerForm.formState.isSubmitting ? 'Creating…' : 'Register & Create Org'}
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </form>
            )}

            <div className="border-t border-[var(--border-subtle)] pt-4 text-center">
              <Link
                to={mode === 'login' ? '/register' : '/login'}
                className="orbit-accent text-xs font-semibold hover:underline"
              >
                {mode === 'login'
                  ? 'Need an organization? Register'
                  : 'Already registered? Sign in'}
              </Link>
              <p className="mt-2 text-[11px] orbit-text-muted">
                Protected by scrypt password hashing, tenant isolation &amp; AES-256-GCM vault.
              </p>
            </div>
          </Card>
        </section>
      </div>

      <footer className="mx-auto mt-8 flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3 text-xs orbit-surface">
        <p className="orbit-text-secondary">
          Done by <strong className="orbit-text-primary">Hemdan</strong> · OrbitDesk AI Workflow
          Intelligence Platform
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={PORTFOLIO_URL}
            target="_blank"
            rel="noreferrer"
            className="orbit-pill-glass orbit-accent inline-flex items-center gap-1.5 px-3 py-1 font-semibold transition hover:border-[var(--accent-primary)]"
          >
            Portfolio <ExternalLink className="h-3 w-3" />
          </a>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            className="orbit-pill-glass inline-flex items-center gap-1.5 px-3 py-1 font-semibold orbit-text-secondary transition hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
          >
            GitHub <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </footer>
    </div>
  );
}
