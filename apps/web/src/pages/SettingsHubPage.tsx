import { useState } from 'react';
import { SystemHealthCard } from '../components/SystemHealthCard';
import { useAuth } from '../context/AuthContext';
import { OnboardingPage } from './OnboardingPage';
import { OrgSettingsPage } from './OrgSettingsPage';
import { ProfileSettingsPage } from './ProfileSettingsPage';

export type SettingsTab = 'organization' | 'profile' | 'onboarding' | 'health';

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'organization', label: 'Organization' },
  { id: 'profile', label: 'Profile' },
  { id: 'onboarding', label: 'Onboarding' },
  { id: 'health', label: 'System Health' },
];

export function SettingsHubPage({ initialTab = 'organization' }: { initialTab?: SettingsTab }) {
  const { apiBaseUrl } = useAuth();
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  return (
    <div className="space-y-6">
      <div
        className="orbit-subsurface inline-flex flex-wrap rounded-2xl p-1"
        role="tablist"
        aria-label="Workspace Settings Sections"
      >
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === item.id
                ? 'orbit-accent-bg'
                : 'orbit-text-secondary hover:text-[var(--text-primary)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'organization' && <OrgSettingsPage />}
      {tab === 'profile' && <ProfileSettingsPage />}
      {tab === 'onboarding' && <OnboardingPage />}
      {tab === 'health' && <SystemHealthCard apiBaseUrl={apiBaseUrl} />}
    </div>
  );
}
