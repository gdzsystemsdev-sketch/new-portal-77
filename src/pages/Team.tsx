import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BadgeCheck,
  Briefcase,
  Check,
  Clock,
  GraduationCap,
  History,
  Mail,
  MapPin,
  MessageCircle,
  Search,
  Send,
  UserRound,
  Users,
  View,
  Wallet,
  X,
} from 'lucide-react';
import type { Creator } from '@/lib/supabase';
import { loadCreators } from '@/lib/creatorStore';
import { subscribe } from '@/lib/snapshotStore';
import {
  EMPTY_PAY_STRUCTURE,
  FLAT_PERIODS,
  PAY_STRUCTURE_LABELS,
  PAY_STRUCTURE_TYPES,
  TEAM_ROLES,
  approveTeamMember,
  loadTeamRecords,
  paySummary,
  rejectTeamMember,
  updateTeamMemberAccess,
  type PayStructure,
  type PayStructureType,
  type TeamOnboardingRecord,
} from '@/lib/teamOnboarding';
import PromotionHistoryDiff from '@/components/PromotionHistoryDiff';

type Tab = 'pending' | 'active';

const INPUT_CLASS =
  'min-h-[48px] w-full rounded-xl border border-white/10 bg-[#111111] px-3.5 text-sm text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493]';

const ROLE_PILL_CLASS: Record<string, string> = {
  'Account Manager': 'border-sky-400/30 bg-sky-400/10 text-sky-300',
  'Stream Chatter': 'border-[#FF1493]/30 bg-[#FF1493]/10 text-[#FF1493]',
  'Off-Platform Chatter': 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  'Personal Coach': 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  'Profile Operator': 'border-white/15 bg-white/5 text-[#cccccc]',
  'Tech Support': 'border-white/15 bg-white/5 text-[#888888]',
};

export default function Team() {
  const navigate = useNavigate();
  const [creators, setCreators] = useState<Creator[]>([]);
  const [members, setMembers] = useState<TeamOnboardingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('pending');
  const [search, setSearch] = useState('');
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [manageId, setManageId] = useState<string | null>(null);

  const reload = () => setMembers(loadTeamRecords());

  useEffect(() => {
    (async () => {
      const { creators: rows } = await loadCreators();
      setCreators(rows);
      reload();
      setLoading(false);
    })();
  }, []);

  useEffect(() => {
    return subscribe(reload);
  }, []);

  const pending = useMemo(() => members.filter((m) => m.status === 'pending'), [members]);
  const active = useMemo(() => members.filter((m) => m.status === 'approved'), [members]);

  const filteredPending = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pending;
    return pending.filter(
      (m) =>
        m.fullName.toLowerCase().includes(q) ||
        m.requestedRole.toLowerCase().includes(q) ||
        m.location.toLowerCase().includes(q)
    );
  }, [pending, search]);

  const filteredActive = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return active;
    return active.filter(
      (m) =>
        m.fullName.toLowerCase().includes(q) ||
        m.roles.some((r) => r.toLowerCase().includes(q)) ||
        m.assignedModels.some(
          (id) => (creators.find((c) => c.id === id)?.display_name ?? '').toLowerCase().includes(q)
        )
    );
  }, [active, search, creators]);

  const reviewTarget = pending.find((m) => m.id === reviewId) ?? null;
  const manageTarget = active.find((m) => m.id === manageId) ?? null;

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">Team Management</h1>
          <p className="mt-2 text-sm text-[#888888]">
            Approve registrations, assign models, set pay structures, and manage multi-role access.
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setTab('pending')}
              className={
                'flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-colors ' +
                (tab === 'pending'
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
              }
            >
              Pending Approvals
              {pending.length > 0 && (
                <span className="rounded-full bg-[#FF1493] px-2 py-0.5 text-[10px] font-bold text-white">
                  {pending.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setTab('active')}
              className={
                'flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-colors ' +
                (tab === 'active'
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
              }
            >
              Active Team
              {active.length > 0 && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white">
                  {active.length}
                </span>
              )}
            </button>
          </div>
          <div className="relative w-full lg:max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#666666]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tab === 'pending' ? 'Search pending applicants' : 'Search team members'}
              className="w-full rounded-lg border border-white/10 bg-black/50 py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493]/60"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="mt-6 flex min-h-[200px] items-center justify-center rounded-2xl border border-white/10 bg-[#0A0A0A]">
          <Clock size={18} className="animate-pulse text-[#888888]" />
        </div>
      ) : tab === 'pending' ? (
        <PendingList list={filteredPending} total={pending.length} onReview={setReviewId} />
      ) : (
        <ActiveList
          list={filteredActive}
          creators={creators}
          onManage={setManageId}
          onViewOverview={(id) => navigate('/team-overview/' + id)}
        />
      )}

      {reviewTarget && (
        <ReviewSlideOver member={reviewTarget} creators={creators} onClose={() => setReviewId(null)} />
      )}
      {manageTarget && (
        <ManageRolesSlideOver member={manageTarget} creators={creators} onClose={() => setManageId(null)} />
      )}
    </div>
  );
}

/* ---------- Pending approvals list ---------- */

function PendingList({
  list,
  total,
  onReview,
}: {
  list: TeamOnboardingRecord[];
  total: number;
  onReview: (id: string) => void;
}) {
  if (total === 0) {
    return (
      <div className="mt-6 flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#0A0A0A] p-10 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
          <Users size={22} />
        </span>
        <p className="text-sm font-medium text-white">No pending team registrations</p>
        <p className="max-w-sm text-xs leading-relaxed text-[#666666]">
          Applications submitted from the Team onboarding page appear here for approval.
        </p>
      </div>
    );
  }
  if (list.length === 0) {
    return (
      <div className="mt-6 flex min-h-[160px] items-center justify-center rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <p className="text-sm text-[#666666]">No pending applicants match the search</p>
      </div>
    );
  }
  return (
    <div className="mt-6 space-y-4">
      {list.map((member) => (
        <div key={member.id} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FF1493]/15 text-base font-semibold text-[#FF1493]">
                {member.fullName.charAt(0).toUpperCase() || '?'}
              </span>
              <div>
                <p className="text-sm font-semibold text-white">{member.fullName}</p>
                <p className="mt-0.5 text-xs text-[#888888]">
                  {member.requestedRole || 'No role requested'} · {member.location || 'Location not set'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-[#666666]">Submitted {member.submittedAt || '—'}</span>
              <button
                onClick={() => onReview(member.id)}
                className="flex items-center gap-1.5 rounded-lg bg-[#FF1493] px-4 py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
              >
                Review Application
              </button>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {(member.timezone ? [member.timezone] : [])
              .concat(
                member.telegram ? [member.telegram] : [],
                member.whatsapp ? [member.whatsapp] : [],
                member.discord ? [member.discord] : []
              )
              .map((chip) => (
                <span
                  key={chip}
                  className="rounded-full border border-white/10 bg-black/40 px-3 py-1 text-xs text-[#cccccc]"
                >
                  {chip}
                </span>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Active team list ---------- */

function ActiveList({
  list,
  creators,
  onManage,
  onViewOverview,
}: {
  list: TeamOnboardingRecord[];
  creators: Creator[];
  onManage: (id: string) => void;
  onViewOverview: (id: string) => void;
}) {
  if (list.length === 0) {
    return (
      <div className="mt-6 flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#0A0A0A] p-10 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
          <BadgeCheck size={22} />
        </span>
        <p className="text-sm font-medium text-white">No active team members yet</p>
        <p className="max-w-sm text-xs leading-relaxed text-[#666666]">
          Approve a pending registration to build your active team roster.
        </p>
      </div>
    );
  }
  return (
    <div className="mt-6 grid gap-4 lg:grid-cols-2">
      {list.map((member) => (
        <div key={member.id} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FF1493]/15 text-base font-semibold text-[#FF1493]">
                {member.fullName.charAt(0).toUpperCase() || '?'}
              </span>
              <div>
                <p className="text-sm font-semibold text-white">{member.fullName}</p>
                <p className="mt-0.5 text-xs text-[#888888]">
                  {member.location || 'Location not set'} · {member.timezone}
                </p>
              </div>
            </div>
            <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-[10px] font-semibold text-emerald-300">
              Active
            </span>
          </div>

          <div className="mt-4 flex flex-wrap gap-1.5">
            {member.roles.length === 0 ? (
              <span className="text-xs text-[#666666]">No roles granted yet</span>
            ) : (
              member.roles.map((role) => (
                <span
                  key={role}
                  className={
                    'rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ' +
                    (ROLE_PILL_CLASS[role] ?? 'border-white/15 bg-white/5 text-[#888888]')
                  }
                >
                  {role}
                </span>
              ))
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl border border-white/5 bg-[#111111] p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[#666666]">
                <Users size={11} /> Assigned Models
              </p>
              <p className="mt-1.5 text-sm font-semibold text-white">
                {member.assignedModels.length === 0
                  ? 'None'
                  : member.assignedModels
                      .map((id) => creators.find((c) => c.id === id)?.display_name ?? 'Unknown')
                      .join(', ')}
              </p>
            </div>
            <div className="rounded-xl border border-white/5 bg-[#111111] p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-[#666666]">
                <Wallet size={11} /> Pay Structure
              </p>
              <p className="mt-1.5 text-sm font-semibold text-white">{paySummary(member.pay)}</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              onClick={() => onViewOverview(member.id)}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#FF1493]/60 bg-[#FF1493]/15 px-5 text-sm font-semibold text-[#FF1493] transition-colors hover:bg-[#FF1493]/25"
            >
              <View size={17} /> View Overview
            </button>
            <button
              onClick={() => onManage(member.id)}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#111111] px-5 text-sm font-semibold text-white transition-colors hover:border-[#FF1493]/60 hover:text-[#FF1493]"
            >
              <GraduationCap size={17} /> Promote / Manage Roles &amp; Access
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Shared slide-over shell ---------- */

function SlideOver({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="absolute right-0 top-0 flex h-full w-full max-w-xl flex-col border-l border-white/10 bg-[#0A0A0A] shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-white/10 px-6 py-5">
          <div>
            <h2 className="text-lg font-semibold text-white">{title}</h2>
            <p className="mt-1 text-xs text-[#888888]">{subtitle}</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-2 text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 space-y-6 overflow-y-auto p-6">{children}</div>
      </aside>
    </div>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon: typeof Mail; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-4 py-3">
      <span className="flex items-center gap-2 text-xs text-[#888888]">
        <Icon size={14} className="shrink-0 text-[#FF1493]" />
        {label}
      </span>
      <span className="min-w-0 truncate text-sm font-semibold text-white">{value || '—'}</span>
    </div>
  );
}

function RolePicker({
  selected,
  onToggle,
  accent = false,
}: {
  selected: string[];
  onToggle: (role: string) => void;
  accent?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {TEAM_ROLES.map((role) => {
        const isActive = selected.includes(role);
        return (
          <button
            key={role}
            type="button"
            onClick={() => onToggle(role)}
            className={
              'flex min-h-[48px] items-center justify-between gap-2 rounded-xl border px-3.5 text-left text-sm font-semibold transition-colors ' +
              (isActive
                ? accent
                  ? 'border-[#FF1493] bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-emerald-400/50 bg-emerald-400/10 text-emerald-300'
                : 'border-white/10 bg-[#111111] text-[#888888] hover:border-white/25 hover:text-white')
            }
          >
            {role}
            {isActive && <Check size={15} className="shrink-0" />}
          </button>
        );
      })}
    </div>
  );
}

function ModelPicker({
  creators,
  selected,
  onToggle,
}: {
  creators: Creator[];
  selected: string[];
  onToggle: (id: string) => void;
}) {
  if (creators.length === 0) {
    return (
      <p className="rounded-xl border border-white/10 bg-[#111111] px-4 py-3 text-xs text-[#666666]">
        No models on the roster yet — add creators on the Dashboard first.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {creators.map((creator) => {
        const isActive = selected.includes(creator.id);
        return (
          <button
            key={creator.id}
            type="button"
            onClick={() => onToggle(creator.id)}
            className={
              'rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ' +
              (isActive
                ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
            }
          >
            {creator.display_name}
          </button>
        );
      })}
    </div>
  );
}

function PayEditor({ pay, onChange }: { pay: PayStructure; onChange: (next: PayStructure) => void }) {
  return (
    <div className="space-y-3 rounded-xl border border-white/10 bg-[#111111] p-4">
      <div className="grid grid-cols-2 gap-2">
        {PAY_STRUCTURE_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => onChange({ ...pay, type: type as PayStructureType })}
            className={
              'min-h-[44px] rounded-lg border px-2 text-xs font-semibold transition-colors ' +
              (pay.type === type
                ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
            }
          >
            {PAY_STRUCTURE_LABELS[type]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {pay.type === 'fixed' && (
          <>
            <label className="block text-xs text-[#888888]">
              Flat amount
              <input
                type="number"
                min="0"
                step="0.01"
                value={pay.flatFee || ''}
                onChange={(e) => onChange({ ...pay, flatFee: Number(e.target.value) || 0 })}
                placeholder="0.00"
                className={INPUT_CLASS + ' mt-1.5'}
              />
            </label>
            <label className="block text-xs text-[#888888]">
              Period
              <select
                value={pay.flatPeriod || 'per month'}
                onChange={(e) => onChange({ ...pay, flatPeriod: e.target.value })}
                className={INPUT_CLASS + ' mt-1.5'}
              >
                {FLAT_PERIODS.map((period) => (
                  <option key={period} value={period} className="bg-[#111111] text-white">
                    {period}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {(pay.type === 'hourly' || pay.type === 'hourly_percentage') && (
          <label className="block text-xs text-[#888888]">
            Hourly rate ($/hr)
            <input
              type="number"
              min="0"
              step="0.01"
              value={pay.hourlyRate || ''}
              onChange={(e) => onChange({ ...pay, hourlyRate: Number(e.target.value) || 0 })}
              placeholder="0.00"
              className={INPUT_CLASS + ' mt-1.5'}
            />
          </label>
        )}
        {(pay.type === 'percentage' || pay.type === 'hourly_percentage') && (
          <label className="block text-xs text-[#888888]">
            Percentage (%)
            <input
              type="number"
              min="0"
              max="100"
              value={pay.commissionPct || ''}
              onChange={(e) => onChange({ ...pay, commissionPct: Number(e.target.value) || 0 })}
              placeholder="0"
              className={INPUT_CLASS + ' mt-1.5'}
            />
          </label>
        )}
        <label className="block text-xs text-[#888888]">
          Currency
          <input
            value={pay.currency}
            onChange={(e) => onChange({ ...pay, currency: e.target.value })}
            placeholder="USD"
            className={INPUT_CLASS + ' mt-1.5'}
          />
        </label>
      </div>
      <label className="block text-xs text-[#888888]">
        Pay notes (optional)
        <textarea
          value={pay.notes}
          onChange={(e) => onChange({ ...pay, notes: e.target.value })}
          rows={2}
          placeholder="e.g. Paid weekly via Revolut"
          className={INPUT_CLASS + ' mt-1.5 min-h-[64px] resize-none py-2.5'}
        />
      </label>
    </div>
  );
}

/* ---------- Pending review slide-over ---------- */

function ReviewSlideOver({
  member,
  creators,
  onClose,
}: {
  member: TeamOnboardingRecord;
  creators: Creator[];
  onClose: () => void;
}) {
  const [roles, setRoles] = useState<string[]>(
    member.requestedRole && TEAM_ROLES.includes(member.requestedRole as (typeof TEAM_ROLES)[number])
      ? [member.requestedRole]
      : []
  );
  const [assignedModels, setAssignedModels] = useState<string[]>([]);
  const [pay, setPay] = useState<PayStructure>({ ...EMPTY_PAY_STRUCTURE });
  const [note, setNote] = useState('');
  const [rejectNote, setRejectNote] = useState('');
  const [showReject, setShowReject] = useState(false);
  const [error, setError] = useState('');

  const toggleRole = (role: string) =>
    setRoles((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));
  const toggleModel = (id: string) =>
    setAssignedModels((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]));

  const approve = () => {
    if (roles.length === 0) {
      setError('Confirm or change at least one role before approving.');
      return;
    }
    const saved = approveTeamMember(member.id, roles, assignedModels, pay, note.trim());
    if (saved) onClose();
    else setError('Could not save the approval. Please try again.');
  };

  const reject = () => {
    const saved = rejectTeamMember(member.id, rejectNote.trim());
    if (saved) onClose();
    else setError('Could not save the rejection. Please try again.');
  };

  return (
    <SlideOver
      title="Review Application"
      subtitle={member.fullName + ' · submitted ' + (member.submittedAt || '—')}
      onClose={onClose}
    >
      <section className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wide text-[#888888]">Application Details</h3>
        <InfoRow icon={UserRound} label="Full Name" value={member.fullName} />
        <InfoRow icon={Briefcase} label="Requested Role" value={member.requestedRole} />
        <InfoRow icon={MapPin} label="Location" value={member.location} />
        <InfoRow icon={Clock} label="Timezone" value={member.timezone} />
        <InfoRow icon={Send} label="Telegram" value={member.telegram} />
        <InfoRow icon={MessageCircle} label="WhatsApp" value={member.whatsapp} />
        <InfoRow icon={Users} label="Discord" value={member.discord} />
      </section>

      <section>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[#888888]">
          Confirm / Change Final Role(s)
        </h3>
        <RolePicker selected={roles} onToggle={toggleRole} accent />
      </section>

      <section>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[#888888]">Assign Models</h3>
        <ModelPicker creators={creators} selected={assignedModels} onToggle={toggleModel} />
      </section>

      <section>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[#888888]">Pay Structure</h3>
        <PayEditor pay={pay} onChange={setPay} />
      </section>

      <section>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[#888888]">
          Approval Note (optional)
        </h3>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          placeholder="Welcome note for this team member"
          className={INPUT_CLASS + ' min-h-[64px] resize-none py-2.5'}
        />
      </section>

      {error && (
        <p className="rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2 text-xs text-red-300">{error}</p>
      )}

      <div className="flex items-center gap-3 border-t border-white/10 pt-4">
        {showReject ? (
          <div className="w-full space-y-3">
            <textarea
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              rows={2}
              placeholder="Rejection note (optional)"
              className={INPUT_CLASS + ' min-h-[64px] resize-none py-2.5'}
            />
            <div className="flex gap-3">
              <button
                onClick={reject}
                className="min-h-[52px] flex-1 rounded-xl bg-red-500 text-sm font-bold text-white transition-opacity hover:opacity-90"
              >
                Confirm Reject
              </button>
              <button
                onClick={() => setShowReject(false)}
                className="min-h-[52px] rounded-xl border border-white/10 bg-[#111111] px-5 text-sm font-semibold text-[#888888] transition-colors hover:text-white"
              >
                Back
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              onClick={() => setShowReject(true)}
              className="min-h-[52px] rounded-xl border border-red-400/30 bg-red-400/10 px-5 text-sm font-semibold text-red-300 transition-colors hover:border-red-400/60"
            >
              Reject
            </button>
            <button
              onClick={approve}
              className="flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#FF1493] text-sm font-bold text-white transition-opacity hover:opacity-90"
            >
              <BadgeCheck size={17} /> Approve &amp; Activate
            </button>
          </>
        )}
      </div>
    </SlideOver>
  );
}

/* ---------- Multi-role promotion & access slide-over ---------- */

function ManageRolesSlideOver({
  member,
  creators,
  onClose,
}: {
  member: TeamOnboardingRecord;
  creators: Creator[];
  onClose: () => void;
}) {
  const [roles, setRoles] = useState<string[]>(member.roles);
  const [permissions, setPermissions] = useState<string[]>(member.permissions);
  const [permissionDraft, setPermissionDraft] = useState('');
  const [assignedModels, setAssignedModels] = useState<string[]>(member.assignedModels);
  const [pay, setPay] = useState<PayStructure>(member.pay ?? { ...EMPTY_PAY_STRUCTURE });
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [noChange, setNoChange] = useState(false);

  const toggleRole = (role: string) => {
    setRoles((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));
    setSaved(false);
  };
  const toggleModel = (id: string) => {
    setAssignedModels((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]));
    setSaved(false);
  };
  const togglePermission = (perm: string) => {
    setPermissions((prev) => (prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]));
    setSaved(false);
  };

  const addPermission = () => {
    const value = permissionDraft.trim();
    if (!value || permissions.includes(value)) return;
    setPermissions((prev) => [...prev, value]);
    setPermissionDraft('');
    setSaved(false);
  };

  const save = () => {
    if (roles.length === 0) {
      setError('Keep at least one role granted.');
      setNoChange(false);
      return;
    }
    const result = updateTeamMemberAccess(member.id, roles, assignedModels, pay, note.trim(), permissions);
    if (!result.record) {
      setError('Could not save the update. Please try again.');
      setNoChange(false);
      return;
    }
    setError('');
    if (!result.changed) {
      setSaved(false);
      setNoChange(true);
      return;
    }
    setNoChange(false);
    setSaved(true);
    setNote('');
  };

  return (
    <SlideOver title="Promote / Manage Roles & Access" subtitle={member.fullName} onClose={onClose}>
      <section>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[#888888]">
          Roles (multi-select)
        </h3>
        <RolePicker selected={roles} onToggle={toggleRole} />
      </section>

      <section>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[#888888]">
          Permission Overrides (optional)
        </h3>
        <div className="flex gap-2">
          <input
            value={permissionDraft}
            onChange={(e) => setPermissionDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addPermission();
              }
            }}
            placeholder="e.g. can-issue-payouts"
            className={INPUT_CLASS}
          />
          <button
            type="button"
            onClick={addPermission}
            className="shrink-0 rounded-xl bg-[#FF1493] px-4 text-sm font-bold text-white transition-opacity hover:opacity-90"
          >
            Add
          </button>
        </div>
        {permissions.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {permissions.map((perm) => (
              <span
                key={perm}
                className="flex items-center gap-1.5 rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-3 py-1.5 text-xs font-semibold text-[#FF1493]"
              >
                {perm}
                <button type="button" onClick={() => togglePermission(perm)} aria-label={'Remove ' + perm}>
                  <X size={13} />
                </button>
              </span>
            ))}
          </div>
        )}
      </section>

      <section>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[#888888]">Assigned Models</h3>
        <ModelPicker creators={creators} selected={assignedModels} onToggle={toggleModel} />
      </section>

      <section>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[#888888]">Pay Structure</h3>
        <PayEditor
          pay={pay}
          onChange={(next) => {
            setPay(next);
            setSaved(false);
          }}
        />
      </section>

      <section>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-[#888888]">
          Promotion Note (optional)
        </h3>
        <textarea
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setSaved(false);
          }}
          rows={2}
          placeholder="e.g. Promoted to senior chatter, added Off-Platform role"
          className={INPUT_CLASS + ' min-h-[64px] resize-none py-2.5'}
        />
      </section>

      {error && (
        <p className="rounded-lg border border-red-400/30 bg-red-400/10 px-3 py-2 text-xs text-red-300">{error}</p>
      )}
      {noChange && (
        <p className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-300">
          No changes detected — roles, access and pay are already set exactly like this. Nothing was logged.
        </p>
      )}
      {saved && (
        <p className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
          <Check size={16} /> Saved — change logged to promotion history
        </p>
      )}

      <button
        onClick={save}
        className="flex min-h-[52px] w-full items-center justify-center rounded-xl bg-[#FF1493] text-base font-bold text-white transition-opacity hover:opacity-90"
      >
        Save Roles, Access &amp; Pay
      </button>

      <section className="border-t border-white/10 pt-5">
        <h3 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#888888]">
          <History size={13} /> History
        </h3>
        <PromotionHistoryDiff
          entries={member.promotionHistory ?? []}
          modelName={(id) => creators.find((c) => c.id === id)?.display_name ?? id}
        />
      </section>
    </SlideOver>
  );
}
