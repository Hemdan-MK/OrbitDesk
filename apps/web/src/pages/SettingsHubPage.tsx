import { useState } from 'react';
import { OnboardingPage } from './OnboardingPage';
import { OrgSettingsPage } from './OrgSettingsPage';
import { ProfileSettingsPage } from './ProfileSettingsPage';

export type SettingsTab = 'organization' | 'profile' | 'onboarding';

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'organization', label: 'Organization' },
  { id: 'profile', label: 'Profile' },
  { id: 'onboarding', label: 'Onboarding' },
];

export function SettingsHubPage({ initialTab = 'organization' }: { initialTab?: SettingsTab }) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  return (
    <div className="space-y-6">
      <div
        className="orbit-subsurface inline-flex rounded-xl p-1"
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
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              tab === item.id
                ? 'orbit-accent-bg shadow-xs'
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
    </div>
  );
}
