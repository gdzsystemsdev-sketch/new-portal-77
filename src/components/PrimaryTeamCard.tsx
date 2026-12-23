import { useState } from 'react';
import { Check, UsersRound, X } from 'lucide-react';
import {
  approvedRoster,
  loadPrimaryTeam,
  loadRequiredRoles,
  savePrimaryTeam,
  saveRequiredRoles,
} from '@/lib/teamAssignments';
import { TEAM_ROLES } from '@/lib/teamOnboarding';

const ACCENT = '#FF1493';

const ROLES = [
  { key: 'primaryChatter', label: 'Primary Stream Chatter', role: 'Stream Chatter' },
  { key: 'primaryManager', label: 'Primary Account Manager', role: 'Account Manager' },
] as const;

function MemberPicker({
  value,
  options,
  onChange,
}: {
  value: string | null;
  options: { id: string; fullName: string }[];
  onChange: (memberId: string | null) => void;
}) {
  const [mode, setMode] = useState<'idle' | 'pick'>('idle');
  const current = options.find((m) => m.id === value) ?? null;

  if (mode === 'idle') {
    return (
      <div className="mt-3 rounded-lg border border-white/10 bg-black/40 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium text-white">{current ? current.fullName : 'Not set'}</span>
            {current ? (
              <span className="shrink-0 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-1.5 py-0.5 text-[10px] text-emerald-300">Default</span>
            ) : (
              <span className="shrink-0 rounded-full border border-white/10 bg-black/40 px-1.5 py-0.5 text-[10px] text-[#888888]">Optional</span>
            )}
          </span>
          <span className="flex shrink-0 gap-2">
            <button
              onClick={() => setMode('pick')}
              className="rounded-lg border border-[#FF1493]/40 bg-[#FF1493]/10 px-3 py-1.5 text-xs font-medium text-[#FF1493] transition-opacity hover:opacity-85"
            >
              {current ? 'Change' : 'Assign'}
            </button>
            {current && (
              <button
                onClick={() => onChange(null)}
                aria-label="Remove default"
                data-skip-delete-confirm
                className="rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-red-400/50 hover:text-red-400"
              >
                Clear
              </button>
            )}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-lg border border-[#FF1493]/40 bg-black/50 p-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-white">Pick an approved team member</p>
        <button
          onClick={() => setMode('idle')}
          aria-label="Cancel"
          className="rounded p-1 text-[#888888] transition-colors hover:text-white"
        >
          <X size={13} />
        </button>
      </div>
      {options.length === 0 ? (
        <p className="mt-2 text-xs text-[#666666]">
          No approved team members hold this role yet — approve a member with this role in Team to assign a default.
        </p>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {options.map((member) => (
            <button
              key={member.id}
              onClick={() => {
                onChange(member.id);
                setMode('idle');
              }}
              className={
                'rounded-full border px-3 py-1.5 text-xs transition-colors ' +
                (member.id === value
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/15 bg-black/40 text-[#CCCCCC] hover:border-[#FF1493]/50 hover:text-white')
              }
            >
              {member.fullName}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PrimaryTeamCard({ creatorId }: { creatorId: string }) {
  const [version, setVersion] = useState(0);
  // Re-read on every render keyed by version bump so saved values always show.
  void version;
  const roster = approvedRoster();
  const config = loadPrimaryTeam(creatorId);
  const requiredRoles = loadRequiredRoles(creatorId);

  const update = (key: 'primaryChatter' | 'primaryManager', memberId: string | null) => {
    const next = { ...loadPrimaryTeam(creatorId), [key]: memberId };
    savePrimaryTeam(creatorId, next);
    setVersion((v) => v + 1);
  };

  const toggleRole = (role: string) => {
    const next = requiredRoles.includes(role)
      ? requiredRoles.filter((entry) => entry !== role)
      : [...requiredRoles, role];
    saveRequiredRoles(creatorId, next);
    setVersion((v) => v + 1);
  };

  return (
    <div className="rounded-xl border border-white/5 bg-black/40 p-4">
      <div className="flex items-center gap-2">
        <UsersRound size={14} style={{ color: ACCENT }} />
        <p className="text-xs font-medium uppercase tracking-wide" style={{ color: ACCENT }}>
          Primary Team
        </p>
      </div>
      <p className="mt-1 text-xs text-[#666666]">
        Default staff who are auto-assigned to this model's booked streams. Streams booked without defaults, or when a
        default is double-booked or on approved leave, are flagged as Needs Cover on the Team Schedule.
      </p>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {ROLES.map((roleEntry) => (
          <div key={roleEntry.key}>
            <p className="text-xs font-medium text-white">{roleEntry.label}</p>
            <MemberPicker
              value={config[roleEntry.key]}
              options={roster
                .filter((member) => member.roles.includes(roleEntry.role))
                .map((member) => ({ id: member.id, fullName: member.fullName }))}
              onChange={(memberId) => update(roleEntry.key, memberId)}
            />
          </div>
        ))}
      </div>

      <div className="mt-4 border-t border-white/5 pt-3">
        <p className="text-xs font-medium text-white">Required Roles</p>
        <p className="mt-1 text-xs text-[#666666]">
          Pick exactly which team roles this model needs on every stream. Only the roles ticked here appear on the
          team schedule and are flagged Needs Cover when unfilled.
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {TEAM_ROLES.map((role) => {
            const active = requiredRoles.includes(role);
            return (
              <button
                key={role}
                onClick={() => toggleRole(role)}
                aria-pressed={active}
                className={
                  'flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ' +
                  (active
                    ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                    : 'border-white/15 bg-black/40 text-[#888888] hover:border-[#FF1493]/50 hover:text-white')
                }
              >
                {active ? <Check size={11} /> : <span className="h-[11px] w-[11px] rounded-full border border-current" />}
                {role}
              </button>
            );
          })}
        </div>
        {requiredRoles.length === 0 && (
          <p className="mt-2 text-[10px] text-[#666666]">
            No roles required — this model's streams will not appear in the Needs Cover queue.
          </p>
        )}
      </div>
    </div>
  );
}
