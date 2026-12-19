import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { ColdStartGate } from './components/ColdStartGate';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ApprovalCenterPage } from './pages/ApprovalCenterPage';
import { AssistantPage } from './pages/AssistantPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { AuthPage } from './pages/AuthPage';
import { BillingPage } from './pages/BillingPage';
import { DashboardPage } from './pages/DashboardPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { JiraHistoryPage } from './pages/JiraHistoryPage';
import { KnowledgePage } from './pages/KnowledgePage';
import { SettingsHubPage } from './pages/SettingsHubPage';
import { TeamPage } from './pages/TeamPage';
import { WorkflowsPage } from './pages/WorkflowsPage';

const DEFAULT_API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000';

function RequireAuth({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const location = useLocation();
  if (!session) {
    return (
      <Navigate to="/login" state={{ from: `${location.pathname}${location.search}` }} replace />
    );
  }
  return <>{children}</>;
}

function PublicOnlyAuth({ mode }: { mode: 'login' | 'register' }) {
  const { session } = useAuth();
  if (session) {
    return <Navigate to="/" replace />;
  }
  return <AuthPage mode={mode} />;
}

export function App({ apiBaseUrl = DEFAULT_API_BASE_URL }: { apiBaseUrl?: string }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <ThemeProvider>
      <ColdStartGate apiBaseUrl={apiBaseUrl}>
        <QueryClientProvider client={queryClient}>
          <AuthProvider apiBaseUrl={apiBaseUrl}>
            <Routes>
              <Route path="/login" element={<PublicOnlyAuth mode="login" />} />
              <Route path="/register" element={<PublicOnlyAuth mode="register" />} />
              <Route
                element={
                  <RequireAuth>
                    <AppShell />
                  </RequireAuth>
                }
              >
                <Route path="/" element={<DashboardPage />} />
                <Route path="/onboarding" element={<SettingsHubPage initialTab="onboarding" />} />
                <Route path="/assistant" element={<AssistantPage />} />
                <Route path="/integrations" element={<IntegrationsPage />} />
                <Route path="/knowledge" element={<KnowledgePage />} />
                <Route path="/workflows" element={<WorkflowsPage initialTab="runs" />} />
                <Route path="/workflows/jira-history" element={<JiraHistoryPage />} />
                <Route path="/approvals" element={<ApprovalCenterPage />} />
                <Route path="/reports" element={<WorkflowsPage initialTab="reports" />} />
                <Route path="/settings" element={<SettingsHubPage initialTab="organization" />} />
                <Route
                  path="/settings/organization"
                  element={<SettingsHubPage initialTab="organization" />}
                />
                <Route
                  path="/settings/profile"
                  element={<SettingsHubPage initialTab="profile" />}
                />
                <Route path="/settings/team" element={<TeamPage />} />
                <Route path="/billing" element={<BillingPage />} />
                <Route path="/audit" element={<AuditLogsPage />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </AuthProvider>
        </QueryClientProvider>
      </ColdStartGate>
    </ThemeProvider>
  );
}
