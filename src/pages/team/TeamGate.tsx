import { useEffect, useState, type ReactNode } from 'react';
import { Clock } from 'lucide-react';
import TeamShellPage from '@/pages/team/TeamShellPage';
import { TEAM_PAGES } from '@/lib/teamPages';
import { subscribe } from '@/lib/snapshotStore';
import { loadActiveTeamMember } from '@/lib/teamViewing';

/* Shared gate for Team pages behind onboarding: they stay locked behind the
   pending-approval screen until the application is approved. Pass `path` for
   the standard shell pages or `children` for a custom approved view. */
export default function TeamGate({
  path,
  children,
}: {
  path?: string;
  children?: ReactNode;
}) {
  const [member, setMember] = useState(() => loadActiveTeamMember());

  useEffect(() => {
    const recheck = () => setMember(loadActiveTeamMember());
    recheck();
    window.addEventListener('focus', recheck);
    window.addEventListener('storage', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      window.removeEventListener('storage', recheck);
    };
  }, []);

  const page = TEAM_PAGES.find((entry) => entry.path === path) ?? TEAM_PAGES[0];

  if (member?.status !== 'approved') {
    return (
      <div className="flex min-h-[420px] flex-col items-center justify-center gap-4 rounded-3xl border border-white/10 bg-[#0A0A0A] p-10 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#FF1493]/15">
          <Clock size={24} className="text-[#FF1493]" />
        </span>
        <h1 className="text-2xl font-bold text-white">
          Application Submitted — Waiting for Admin Approval
        </h1>
        <p className="max-w-md text-sm leading-relaxed text-[#888888]">
          {member?.status === 'pending'
            ? 'Your application is in. This page unlocks once an administrator approves your requested role.'
            : 'Finish your onboarding first — the Team portal unlocks once an administrator approves your application.'}
        </p>
        <p className="text-xs text-[#666666]">Submitted on: {member?.submittedAt || '—'}</p>
      </div>
    );
  }

  return children ? <>{children}</> : <TeamShellPage page={page} />;
}
