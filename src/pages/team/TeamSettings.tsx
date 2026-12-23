/* Team Settings — profile/contact, payout preferences (editable) and
   roles/pay/promotion history (read-only). 100% local-only: snapshot store +
   localStorage. Sandbox previews persist edits to a dedicated KV namespace and
   never touch the team_onboarding table. Zero Supabase, zero network. */

import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, CircleCheck as CheckCircle2, History, Save, ShieldCheck, User, Wallet } from 'lucide-react';
import TeamGate from '@/pages/team/TeamGate';
import { DetailInput, Pill, PrimaryAction, SectionCard } from '@/pages/team/teamModelsUi';
import PayoutMethodForm from '@/components/payouts/PayoutMethodForm';
import { readKV, subscribe, writeKV } from '@/lib/snapshotStore';
import { isSandboxTeamId, resolveTeamViewContext } from '@/lib/teamViewing';
import { safeTrim } from '@/lib/strings';
import {
  PAY_STRUCTURE_LABELS,
  normalizeTeamRecord,
  paySummary,
  updateTeamMemberSettings,
  type PayStructureType,
  type TeamOnboardingRecord,
  type TeamSettingsPatch,
} from '@/lib/teamOnboarding';

const ACCENT = '#FF1493';
const FIELD_CLASS =
  'min-h-[52px] w-full rounded-xl border border-white/10 bg-black/50 px-4 py-3.5 text-base text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493]/60';
const LABEL_CLASS = 'mb-2 block text-base font-semibold text-[#888888]';

/* ---------- Sandbox persistence (never writes the table) ---------- */

const SANDBOX_SETTINGS_KV_KEY = 'minicookies_team_sandbox_settings';

type SandboxSettingsMap = Record<string, TeamSettingsPatch>;

function loadSandboxSettings(): SandboxSettingsMap {
  return readKV<SandboxSettingsMap>(SANDBOX_SETTINGS_KV_KEY, {});
}

function saveSandboxSettings(id: string, patch: TeamSettingsPatch): void {
  const all = loadSandboxSettings();
  all[id] = { ...(all[id] ?? {}), ...patch };
  writeKV(SANDBOX_SETTINGS_KV_KEY, all);
}

/* The page's single read: the selected sandbox/real/default member with any
   sandbox settings overrides merged on top. */
function loadMergedMember(): TeamOnboardingRecord | null {
  const member = resolveTeamViewContext().member;
  if (!member) return null;
  if (!isSandboxTeamId(member.id)) return member;
  const overrides = loadSandboxSettings()[member.id];
  return overrides ? normalizeTeamRecord({ ...member, ...overrides }) : member;
}

/* ---------- Small pieces ---------- */

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className={LABEL_CLASS}>{label}</label>
      {children}
    </div>
  );
}

function SavedToast({ show }: { show: boolean }) {
  return (
    <div
      className={
        'pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 transition-all duration-300 ' +
        (show ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0')
      }
    >
      <div className="flex items-center gap-2 rounded-full border border-[#FF1493]/40 bg-[#111111] px-4 py-2.5 shadow-2xl">
        <CheckCircle2 size={15} style={{ color: ACCENT }} />
        <span className="text-xs font-semibold text-white">Changes saved</span>
      </div>
    </div>
  );
}

/* ---------- Inner page (rendered behind the approval gate) ---------- */

function TeamSettingsInner() {
  const [member, setMember] = useState<TeamOnboardingRecord | null>(() => loadMergedMember());

  // Profile & contact drafts
  const [fullName, setFullName] = useState('');
  const [location, setLocation] = useState('');
  const [timezone, setTimezone] = useState('');
  const [telegram, setTelegram] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [discord, setDiscord] = useState('');

  const [profileError, setProfileError] = useState<string | null>(null);
  const [toast, setToast] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const memberId = member?.id ?? null;

  useEffect(() => {
    const reload = () => setMember(loadMergedMember());
    const unsubscribe = subscribe(reload);
    window.addEventListener('focus', reload);
    window.addEventListener('storage', reload);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', reload);
      window.removeEventListener('storage', reload);
    };
  }, []);

  // Hydrate drafts per member — external saves (subscribe) never clobber edits.
  useEffect(() => {
    setFullName(member?.fullName ?? '');
    setLocation(member?.location ?? '');
    setTimezone(member?.timezone ?? '');
    setTelegram(member?.telegram ?? '');
    setWhatsapp(member?.whatsapp ?? '');
    setDiscord(member?.discord ?? '');
    setProfileError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  if (!member) return null;

  const showToast = () => {
    setToast(true);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(false), 2400);
  };

  const persist = (patch: TeamSettingsPatch) => {
    if (isSandboxTeamId(member.id)) saveSandboxSettings(member.id, patch);
    else updateTeamMemberSettings(member.id, patch);
    setMember(loadMergedMember());
    showToast();
  };

  const handleSaveProfile = () => {
    const name = safeTrim(fullName);
    const tg = safeTrim(telegram);
    if (!name) {
      setProfileError('Full Name is required.');
      return;
    }
    setProfileError(null);
    persist({
      fullName: name,
      location: safeTrim(location),
      timezone: safeTrim(timezone),
      telegram: tg ? (tg.startsWith('@') ? tg : '@' + tg.replace(/^@+/, '')) : '',
      whatsapp: safeTrim(whatsapp),
      discord: safeTrim(discord),
    });
  };

  const pay = member.pay;
  const promotions = member.promotionHistory;

  return (
    <div className="w-full space-y-8">
      {/* Header */}
      <section className="rounded-3xl border border-white/10 bg-[#0A0A0A] p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <User size={26} className="mt-1 shrink-0" style={{ color: ACCENT }} />
          <div>
            <h1 className="text-[26px] font-bold leading-tight text-white sm:text-[28px]">
              Settings
            </h1>
            <p className="mt-3 text-base leading-relaxed text-[#888888]">
              Manage your contact details and payout preferences. Roles, pay and
              promotions are controlled by the agency.
            </p>
          </div>
        </div>
      </section>

      {/* 1. Profile & Contact Details */}
      <SectionCard
        title="Profile & Contact Details"
        subtitle="Your name, location and how the agency reaches you."
        icon={<User size={16} />}
      >
        <div className="space-y-5">
          <Field label="Full Name">
            <input
              className={FIELD_CLASS}
              placeholder="e.g. Jamie Rivera"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
            />
          </Field>

          <Field label="Location (Country / City)">
            <input
              className={FIELD_CLASS}
              placeholder="e.g. Spain, Barcelona"
              value={location}
              onChange={(event) => setLocation(event.target.value)}
            />
          </Field>

          <Field label="Timezone">
            <input
              className={FIELD_CLASS}
              placeholder="e.g., CET, UTC+1, EST, America/New_York"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
            />
          </Field>

          <div className="grid gap-5 sm:grid-cols-3">
            <Field label="Telegram">
              <input
                className={FIELD_CLASS}
                placeholder="@username"
                value={telegram}
                onChange={(event) => setTelegram(event.target.value)}
              />
            </Field>
            <Field label="WhatsApp">
              <input
                className={FIELD_CLASS}
                placeholder="+34 600 000 000"
                value={whatsapp}
                onChange={(event) => setWhatsapp(event.target.value)}
              />
            </Field>
            <Field label="Discord">
              <input
                className={FIELD_CLASS}
                placeholder="username"
                value={discord}
                onChange={(event) => setDiscord(event.target.value)}
              />
            </Field>
          </div>

          {profileError && <p className="text-sm text-red-400">{profileError}</p>}

          <PrimaryAction onClick={handleSaveProfile}>
            <Save size={14} />
            Save Changes
          </PrimaryAction>
        </div>
      </SectionCard>

      {/* 2. Payout Method & Details — same component as the Model payout page */}
      <SectionCard
        title="Payout Method & Details"
        subtitle="Choose where and how you receive your agency payouts. Same flow as the model payout page."
        icon={<Wallet size={16} />}
      >
        <PayoutMethodForm ownerId={member.id} saveLabel="Save Payout Details" />
      </SectionCard>

      {/* 3. Roles & Promotion History (read-only) */}
      <SectionCard
        title="Roles & Promotion History"
        subtitle="Managed by the agency — read-only here."
        icon={<ShieldCheck size={16} />}
      >
        <div className="space-y-6">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#888888]">
              Active Roles
            </p>
            {member.roles.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {member.roles.map((role) => (
                  <Pill key={role} tone="accent">
                    <BadgeCheck size={11} />
                    {role}
                  </Pill>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#666666]">
                No roles assigned yet — requested role: {member.requestedRole || '—'}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-[#111111] p-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#888888]">
              Assigned Pay Structure
            </p>
            {pay ? (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <span className="text-sm font-bold text-white">
                  {PAY_STRUCTURE_LABELS[pay.type as PayStructureType] ?? pay.type}
                </span>
                <span className="text-sm font-semibold" style={{ color: ACCENT }}>
                  {paySummary(pay)}
                </span>
                {safeTrim(pay.notes) && (
                  <span className="text-xs text-[#888888]">{safeTrim(pay.notes)}</span>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#666666]">Not set</p>
            )}
          </div>

          <div>
            <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#888888]">
              <History size={13} />
              Promotion History
            </p>
            {promotions.length === 0 ? (
              <p className="text-xs text-[#666666]">No promotions recorded yet.</p>
            ) : (
              <ol className="relative space-y-5 border-l border-white/10 pl-5">
                {promotions.map((entry) => (
                  <li key={entry.id} className="relative">
                    <span
                      className="absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full border-2 border-[#0A0A0A]"
                      style={{ backgroundColor: ACCENT }}
                    />
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-xs font-bold" style={{ color: ACCENT }}>
                        {safeTrim(entry.date) || '—'}
                      </span>
                      <span className="text-sm font-semibold text-white">
                        {safeTrim(entry.title) || 'Update'}
                      </span>
                    </div>
                    {entry.roles.length > 0 && (
                      <p className="mt-1 text-xs text-[#888888]">
                        Roles: {entry.roles.join(', ')}
                      </p>
                    )}
                    {safeTrim(entry.note) && (
                      <p className="mt-1 text-xs leading-relaxed text-[#BBBBBB]">
                        {safeTrim(entry.note)}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </SectionCard>

      <SavedToast show={toast} />
    </div>
  );
}

export default function TeamSettings() {
  return (
    <TeamGate path="/team/settings">
      <TeamSettingsInner />
    </TeamGate>
  );
}
