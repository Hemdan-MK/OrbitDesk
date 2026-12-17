import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { SystemHealthCard } from '../components/SystemHealthCard';
import { useAuth } from '../context/AuthContext';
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

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { apiBaseUrl, setSession } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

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
      navigate('/');
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Sign in failed');
    }
  }

  async function onRegister(values: z.infer<typeof RegisterFormSchema>) {
    setServerError(null);
    try {
      const session = await registerUser(apiBaseUrl, values);
      setSession(session);
      navigate('/');
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Registration failed');
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">
            OrbitDesk · AI Business Workflow Intelligence Platform
          </p>
          <h1 className="text-2xl font-bold text-slate-900">
            Ask once. Understand everything. Execute approved actions across your business tools.
          </h1>
        </header>

        <SystemHealthCard apiBaseUrl={apiBaseUrl} />

        <section
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
          aria-labelledby="auth-heading"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 id="auth-heading" className="text-lg font-semibold text-slate-900">
              {mode === 'login' ? 'Sign In to Workspace' : 'Create Organization'}
            </h2>
            <Link
              to={mode === 'login' ? '/register' : '/login'}
              className="text-sm font-medium text-indigo-600 hover:text-indigo-700"
            >
              {mode === 'login' ? 'Need an organization? Register' : 'Already registered? Sign in'}
            </Link>
          </div>

          {serverError && (
            <div
              className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
              role="alert"
            >
              {serverError}
            </div>
          )}

          {mode === 'login' ? (
            <form
              onSubmit={(e) => void loginForm.handleSubmit(onLogin)(e)}
              className="grid gap-4 sm:grid-cols-2"
            >
              <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                Email
                <input
                  type="email"
                  {...loginForm.register('email')}
                  placeholder="owner@orbitdesk.demo"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {loginForm.formState.errors.email && (
                  <span className="text-xs text-red-600">
                    {loginForm.formState.errors.email.message}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                Password
                <input
                  type="password"
                  {...loginForm.register('password')}
                  placeholder="Minimum 8 characters"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {loginForm.formState.errors.password && (
                  <span className="text-xs text-red-600">
                    {loginForm.formState.errors.password.message}
                  </span>
                )}
              </label>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={loginForm.formState.isSubmitting}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {loginForm.formState.isSubmitting ? 'Signing in…' : 'Sign in'}
                </button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={(e) => void registerForm.handleSubmit(onRegister)(e)}
              className="grid gap-4 sm:grid-cols-2"
            >
              <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                Email
                <input
                  type="email"
                  {...registerForm.register('email')}
                  placeholder="owner@company.com"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {registerForm.formState.errors.email && (
                  <span className="text-xs text-red-600">
                    {registerForm.formState.errors.email.message}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                Password
                <input
                  type="password"
                  {...registerForm.register('password')}
                  placeholder="Minimum 8 characters"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {registerForm.formState.errors.password && (
                  <span className="text-xs text-red-600">
                    {registerForm.formState.errors.password.message}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                Display Name
                <input
                  type="text"
                  {...registerForm.register('displayName')}
                  placeholder="Alex Rivera"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {registerForm.formState.errors.displayName && (
                  <span className="text-xs text-red-600">
                    {registerForm.formState.errors.displayName.message}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                Organization Name
                <input
                  type="text"
                  {...registerForm.register('organizationName')}
                  placeholder="Acme Operations"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {registerForm.formState.errors.organizationName && (
                  <span className="text-xs text-red-600">
                    {registerForm.formState.errors.organizationName.message}
                  </span>
                )}
              </label>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={registerForm.formState.isSubmitting}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {registerForm.formState.isSubmitting ? 'Creating…' : 'Register & Create Org'}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
