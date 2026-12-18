import { zodResolver } from '@hookform/resolvers/zod';
import { Moon, Sparkles, Sun } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { SystemHealthCard } from '../components/SystemHealthCard';
import { AlertBanner, Button, Card } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { loginUser, registerUser } from '../lib/api';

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
  const { theme, toggleTheme } = useTheme();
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
    <div className="orbit-backdrop min-h-screen px-4 py-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/35 bg-indigo-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-cyan-400">
              <Sparkles className="h-3.5 w-3.5" />
              <span>OrbitDesk · AI Business Workflow Intelligence Platform</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight orbit-text-primary sm:text-3xl">
              Ask once. Understand everything. Execute approved actions across your business tools.
            </h1>
          </div>
          <Button variant="secondary" size="sm" onClick={toggleTheme}>
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5 text-amber-400" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-indigo-500" />
            )}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </Button>
        </header>

        <SystemHealthCard apiBaseUrl={apiBaseUrl} />

        <Card as="section" className="p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 id="auth-heading" className="text-lg font-semibold orbit-text-primary">
              {mode === 'login' ? 'Sign In to Workspace' : 'Create Organization'}
            </h2>
            <Link
              to={mode === 'login' ? '/register' : '/login'}
              className="text-sm font-medium text-cyan-400 hover:underline"
            >
              {mode === 'login' ? 'Need an organization? Register' : 'Already registered? Sign in'}
            </Link>
          </div>

          {serverError && (
            <AlertBanner tone="error" className="mb-4">
              {serverError}
            </AlertBanner>
          )}

          {mode === 'login' ? (
            <form
              onSubmit={(e) => void loginForm.handleSubmit(onLogin)(e)}
              className="grid gap-4 sm:grid-cols-2"
            >
              <label className="flex flex-col gap-1.5 text-sm font-medium orbit-label">
                Email
                <input
                  type="email"
                  {...loginForm.register('email')}
                  placeholder="owner@orbitdesk.demo"
                  className="rounded-xl px-3 py-2 text-sm"
                />
                {loginForm.formState.errors.email && (
                  <span className="text-xs text-red-500">
                    {loginForm.formState.errors.email.message}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1.5 text-sm font-medium orbit-label">
                Password
                <input
                  type="password"
                  {...loginForm.register('password')}
                  placeholder="Minimum 8 characters"
                  className="rounded-xl px-3 py-2 text-sm"
                />
                {loginForm.formState.errors.password && (
                  <span className="text-xs text-red-500">
                    {loginForm.formState.errors.password.message}
                  </span>
                )}
              </label>

              <div className="sm:col-span-2">
                <Button type="submit" disabled={loginForm.formState.isSubmitting}>
                  {loginForm.formState.isSubmitting ? 'Signing in…' : 'Sign in'}
                </Button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={(e) => void registerForm.handleSubmit(onRegister)(e)}
              className="grid gap-4 sm:grid-cols-2"
            >
              <label className="flex flex-col gap-1.5 text-sm font-medium orbit-label">
                Email
                <input
                  type="email"
                  {...registerForm.register('email')}
                  placeholder="owner@company.com"
                  className="rounded-xl px-3 py-2 text-sm"
                />
                {registerForm.formState.errors.email && (
                  <span className="text-xs text-red-500">
                    {registerForm.formState.errors.email.message}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1.5 text-sm font-medium orbit-label">
                Password
                <input
                  type="password"
                  {...registerForm.register('password')}
                  placeholder="Minimum 8 characters"
                  className="rounded-xl px-3 py-2 text-sm"
                />
                {registerForm.formState.errors.password && (
                  <span className="text-xs text-red-500">
                    {registerForm.formState.errors.password.message}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1.5 text-sm font-medium orbit-label">
                Display Name
                <input
                  type="text"
                  {...registerForm.register('displayName')}
                  placeholder="Alex Rivera"
                  className="rounded-xl px-3 py-2 text-sm"
                />
                {registerForm.formState.errors.displayName && (
                  <span className="text-xs text-red-500">
                    {registerForm.formState.errors.displayName.message}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1.5 text-sm font-medium orbit-label">
                Organization Name
                <input
                  type="text"
                  {...registerForm.register('organizationName')}
                  placeholder="Acme Operations"
                  className="rounded-xl px-3 py-2 text-sm"
                />
                {registerForm.formState.errors.organizationName && (
                  <span className="text-xs text-red-500">
                    {registerForm.formState.errors.organizationName.message}
                  </span>
                )}
              </label>

              <div className="sm:col-span-2">
                <Button type="submit" disabled={registerForm.formState.isSubmitting}>
                  {registerForm.formState.isSubmitting ? 'Creating…' : 'Register & Create Org'}
                </Button>
              </div>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
