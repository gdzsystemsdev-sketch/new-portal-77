/* Role-scoped model detail slide-over. Tabs merge additively from the team
   member's roles[] so a member with several roles sees every relevant tab. */

import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { loadDetailBundle, type AssignedModelSummary } from '@/lib/teamModels';
import type { TeamOnboardingRecord } from '@/lib/teamOnboarding';
import { Pill } from '@/pages/team/teamModelsUi';
import { AccountManagerTab, StreamChatterTab, OffPlatformChatterTab } from '@/pages/team/tabsChatter';
import { PersonalCoachTab, ProfileOperatorTab, TechSupportTab } from '@/pages/team/tabsOps';

interface TabDef {
  key: string;
  label: string;
  roles: string[];
  render: (bundle: ReturnType<typeof loadDetailBundle>, member: TeamOnboardingRecord, model: AssignedModelSummary) => React.ReactNode;
}

const TAB_DEFS: TabDef[] = [
  {
    key: 'account-manager',
    label: 'Account Manager',
    roles: ['Account Manager'],
    render: (bundle) => <AccountManagerTab bundle={bundle} />,
  },
  {
    key: 'stream-chatter',
    label: 'Stream Chatter',
    roles: ['Stream Chatter'],
    render: (bundle, member, model) => (
      <StreamChatterTab bundle={bundle} member={member} modelId={bundle.modelId} modelName={model.stageName} />
    ),
  },
  {
    key: 'off-chatter',
    label: 'Off-Platform Chatter',
    roles: ['Off-Platform Chatter'],
    render: (bundle) => <OffPlatformChatterTab bundle={bundle} />,
  },
  {
    key: 'coach',
    label: 'Personal Coach',
    roles: ['Personal Coach'],
    render: (bundle, member) => (
      <PersonalCoachTab bundle={bundle} memberId={member.id} modelId={bundle.modelId} />
    ),
  },
  {
    key: 'profile-operator',
    label: 'Profile Operator',
    roles: ['Profile Operator'],
    render: (bundle) => <ProfileOperatorTab bundle={bundle} />,
  },
  {
    key: 'tech-support',
    label: 'Tech Support',
    roles: ['Tech Support'],
    render: (bundle) => <TechSupportTab bundle={bundle} />,
  },
];

export function ModelDetailSlideOver({
  model,
  member,
  onClose,
}: {
  model: AssignedModelSummary;
  member: TeamOnboardingRecord;
  onClose: () => void;
}) {
  const bundle = useMemo(() => loadDetailBundle(model.id), [model.id]);
  const visibleTabs = TAB_DEFS.filter((tab) => member.roles.some((role) => tab.roles.includes(role)));
  const [activeKey, setActiveKey] = useState(visibleTabs[0]?.key ?? '');
  const active = visibleTabs.find((tab) => tab.key === activeKey) ?? visibleTabs[0];

  return (
    <div className="fixed inset-0 z-50">
      <button aria-label="Close details" onClick={onClose} className="absolute inset-0 h-full w-full cursor-default bg-black/70 backdrop-blur-sm" />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-xl flex-col border-l border-white/10 bg-[#050505] shadow-2xl">
        {/* Header */}
        <div className="border-b border-white/10 px-6 py-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-xl font-bold text-white">{model.stageName}</h2>
                <Pill tone={model.stage === 'Active' ? 'success' : model.stage === 'Paused' ? 'danger' : 'accent'}>{model.stage}</Pill>
                {model.pendingBioRequests > 0 && <Pill tone="warning">{model.pendingBioRequests} pending request{model.pendingBioRequests > 1 ? 's' : ''}</Pill>}
              </div>
              {model.handle && <p className="mt-1 text-xs text-[#888888]">@{model.handle}</p>}
            </div>
            <button
              onClick={onClose}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#111111] text-[#888888] transition-colors hover:border-white/25 hover:text-white"
            >
              <X size={16} />
            </button>
          </div>

          {/* Role-merged tabs */}
          {visibleTabs.length > 1 && (
            <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1">
              {visibleTabs.map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setActiveKey(tab.key)}
                  className={
                    'shrink-0 rounded-full border px-3.5 py-2 text-[11px] font-semibold transition-colors ' +
                    (active?.key === tab.key
                      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                      : 'border-white/10 bg-[#111111] text-[#888888] hover:border-white/25 hover:text-white')
                  }
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
          {visibleTabs.length === 0 && (
            <p className="mt-3 text-[11px] text-[#666666]">Your roles do not include a detail view for this model.</p>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {active ? active.render(bundle, member, model) : null}
        </div>
      </aside>
    </div>
  );
}
