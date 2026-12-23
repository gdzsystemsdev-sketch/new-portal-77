import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  ChevronDown,
  Clock,
  Loader as Loader2,
  PartyPopper,
} from 'lucide-react';
import {
  TEAM_ROLES,
  fmtDMY,
  loadTeamMember,
  reopenTeamApplication,
  saveTeamMember,
  type TeamRole,
} from '@/lib/teamOnboarding';
import { safeTrim } from '@/lib/strings';

const ACCENT = '#FF1493';

const FIELD_CLASS =
  'min-h-[52px] w-full rounded-xl border border-white/10 bg-black/50 px-4 py-3.5 text-base text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493]/60';

const LABEL_CLASS = 'mb-2 block text-base font-semibold text-[#888888]';

function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="mt-3 text-sm text-red-400">{message}</p>;
}

/* ---------- Pending gate screen ---------- */

function PendingScreen({
  fullName,
  requestedRole,
  submittedAt,
}: {
  fullName: string;
  requestedRole: string;
  submittedAt: string;
}) {
  return (
    <div className="w-full">
      <section className="rounded-3xl border border-white/10 bg-[#0A0A0A] p-6 text-center sm:p-10">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#FF1493]/15">
          <Clock size={28} style={{ color: ACCENT }} />
        </span>
        <h1 className="mt-5 text-2xl font-bold leading-tight text-white sm:text-[28px]">
          Application Submitted — Waiting for Admin Approval
        </h1>
        <p className="mx-auto mt-3 max-w-md text-base leading-relaxed text-[#888888]">
          Thanks{fullName ? ', ' + fullName : ''}! Your application is in. An administrator needs to
          approve your profile before the full Team portal opens up.
        </p>

        <dl className="mx-auto mt-8 max-w-sm space-y-3 text-left">
          {[
            { label: 'Requested Role', value: requestedRole || '—' },
            { label: 'Submitted On', value: submittedAt || '—' },
            { label: 'Status', value: 'Pending Admin Approval' },
          ].map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#111111] px-4 py-3"
            >
              <dt className="text-sm text-[#888888]">{row.label}</dt>
              <dd className="text-sm font-semibold text-white">{row.value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-8 rounded-2xl border border-[#FF1493]/30 bg-[#FF1493]/10 p-4 text-left">
          <p className="flex items-center gap-2 text-sm font-semibold" style={{ color: ACCENT }}>
            <BadgeCheck size={15} />
            What happens next
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-white/80">
            Once an administrator approves your requested role, your Team dashboard, shifts, and
            assigned models unlock automatically. Check back here after you hear from us.
          </p>
        </div>
      </section>
    </div>
  );
}

/* ---------- The page ---------- */

export default function TeamOnboarding() {
  const [record, setRecord] = useState(() => loadTeamMember());
  const [ready, setReady] = useState(false);

  // Draft fields (hydrated once so re-opening a pending/rejected application
  // keeps the previously submitted values).
  const [fullName, setFullName] = useState('');
  const [requestedRole, setRequestedRole] = useState<TeamRole | ''>('');
  const [location, setLocation] = useState('');
  const [timezone, setTimezone] = useState('');
  const [telegram, setTelegram] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [discord, setDiscord] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setFullName(record?.fullName ?? '');
    setRequestedRole(record?.requestedRole ?? '');
    setLocation(record?.location ?? '');
    setTimezone(record?.timezone ?? '');
    setTelegram(record?.telegram ?? '');
    setWhatsapp(record?.whatsapp ?? '');
    setDiscord(record?.discord ?? '');
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isApproved = record?.status === 'approved';
  const isPending = record?.status === 'pending';

  const handleSubmit = () => {
    const name = safeTrim(fullName);
    const tg = safeTrim(telegram);
    const wa = safeTrim(whatsapp);
    const dc = safeTrim(discord);
    if (!name) {
      setError('Please enter your full name.');
      return;
    }
    if (!requestedRole) {
      setError('Please choose the role you are applying for.');
      return;
    }
    if (!safeTrim(location)) {
      setError('Please enter your country / city.');
      return;
    }
    if (!timezone) {
      setError('Please enter your timezone.');
      return;
    }
    if (!tg || !wa || !dc) {
      setError('All three contact handles (Telegram, WhatsApp, Discord) are required.');
      return;
    }
    setError(null);
    setSubmitting(true);
    const next = saveTeamMember({
      fullName: name,
      requestedRole,
      location: safeTrim(location),
      timezone,
      telegram: tg.startsWith('@') ? tg : '@' + tg.replace(/^@+/, ''),
      whatsapp: wa,
      discord: dc,
      status: 'pending',
      roles: [],
      submittedAt: fmtDMY(new Date().toISOString()),
    });
    setRecord(next);
    setSubmitting(false);
  };

  if (!ready) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-3xl border border-white/10 bg-[#0A0A0A]">
        <Loader2 size={22} className="animate-spin text-[#888888]" />
      </div>
    );
  }

  if (isPending) {
    return (
      <PendingScreen
        fullName={record?.fullName ?? ''}
        requestedRole={record?.requestedRole ?? ''}
        submittedAt={record?.submittedAt ?? ''}
      />
    );
  }

  const rolesOptions: Array<TeamRole | ''> = ['', ...TEAM_ROLES];

  return (
    <div className="w-full space-y-8">
      {/* Welcome & progress */}
      <section className="rounded-3xl border border-white/10 bg-[#0A0A0A] p-6 sm:p-8">
        <div className="flex items-start gap-3">
          {!isApproved && (
            <PartyPopper size={26} className="mt-1 shrink-0" style={{ color: ACCENT }} />
          )}
          <div>
            <h1 className="text-[26px] font-bold leading-tight text-white sm:text-[28px]">
              {isApproved ? 'Welcome to the Team!' : 'Welcome to Mini Cookies!'}
            </h1>
            <p className="mt-3 text-base leading-relaxed text-[#888888]">
              {isApproved
                ? 'Your profile has been approved. You can update your details below at any time.'
                : 'Tell us who you are and how to reach you — quick setup, then the agency takes it from there.'}
            </p>
          </div>
        </div>
      </section>

      {/* Application form */}
      <section className="rounded-3xl border border-white/10 bg-[#0A0A0A] p-6 sm:p-8">
        <h2 className="text-xl font-bold text-white">Your Application</h2>
        <p className="mt-2 text-sm text-[#888888]">All fields are required.</p>

        <div className="mt-6 space-y-5">
          <div>
            <label className={LABEL_CLASS} htmlFor="team-full-name">
              Full Name
            </label>
            <input
              id="team-full-name"
              className={FIELD_CLASS}
              placeholder="e.g. Jamie Rivera"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="team-role">
              Requested Role
            </label>
            <div className="relative">
              <select
                id="team-role"
                className={FIELD_CLASS + ' appearance-none pr-10'}
                value={requestedRole}
                onChange={(event) => setRequestedRole(event.target.value as TeamRole | '')}
              >
                {rolesOptions.map((role) => (
                  <option key={role || 'none'} value={role} className="bg-[#111111]">
                    {role || 'Select a role'}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={16}
                className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[#888888]"
              />
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#666666]">
              Roles are granted when an administrator approves your application.
            </p>
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="team-location">
              Location (Country / City)
            </label>
            <input
              id="team-location"
              className={FIELD_CLASS}
              placeholder="e.g. Germany, Berlin"
              value={location}
              onChange={(event) => setLocation(event.target.value)}
            />
          </div>

          <div>
            <label className={LABEL_CLASS} htmlFor="team-timezone">
              Timezone
            </label>
            <input
              id="team-timezone"
              className={FIELD_CLASS}
              placeholder="e.g., CET, UTC+1, EST, America/New_York"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
            />
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
            <p className="text-sm font-semibold uppercase tracking-wide" style={{ color: ACCENT }}>
              Contact Handles
            </p>
            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs text-[#888888]" htmlFor="team-telegram">
                  Telegram
                </label>
                <input
                  id="team-telegram"
                  className={FIELD_CLASS}
                  placeholder="@username"
                  value={telegram}
                  onChange={(event) => setTelegram(event.target.value)}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs text-[#888888]" htmlFor="team-whatsapp">
                  WhatsApp (with country code)
                </label>
                <input
                  id="team-whatsapp"
                  type="tel"
                  className={FIELD_CLASS}
                  placeholder="+49 151 23456789"
                  value={whatsapp}
                  onChange={(event) => setWhatsapp(event.target.value)}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs text-[#888888]" htmlFor="team-discord">
                  Discord
                </label>
                <input
                  id="team-discord"
                  className={FIELD_CLASS}
                  placeholder="username"
                  value={discord}
                  onChange={(event) => setDiscord(event.target.value)}
                />
              </div>
            </div>
          </div>

          <ErrorNote message={error} />

          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl px-6 text-lg font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            style={{ backgroundColor: ACCENT }}
          >
            {submitting && <Loader2 size={18} className="animate-spin" />}
            Submit Application
          </button>
          <p className="text-center text-xs leading-relaxed text-[#666666]">
            Saves your profile with a Pending status — the Team portal unlocks once an administrator
            approves your requested role.
          </p>
        </div>
      </section>

      {/* Rejected: let them fix and resubmit */}
      {record?.status === 'rejected' && (
        <section className="rounded-3xl border border-white/10 bg-[#0A0A0A] p-6 sm:p-8">
          <p className="text-sm font-semibold text-red-400">
            Your previous application was rejected by an administrator.
          </p>
          {record.adminNote && (
            <p className="mt-2 text-sm leading-relaxed text-[#888888]">
              Admin note: {record.adminNote}
            </p>
          )}
          <button
            onClick={() => {
              const next = reopenTeamApplication();
              setRecord(next);
            }}
            className="mt-4 flex min-h-[52px] w-full items-center justify-center rounded-xl border border-[#FF1493]/40 bg-[#FF1493]/10 px-6 text-base font-semibold transition-colors hover:bg-[#FF1493]/20"
            style={{ color: ACCENT }}
          >
            Edit &amp; Resubmit Application
          </button>
        </section>
      )}
    </div>
  );
}
