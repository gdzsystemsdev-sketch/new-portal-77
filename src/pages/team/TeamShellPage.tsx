import type { TeamPageDef } from '@/lib/teamPages';

/* Shell page shared by the content-only Team sections (Shifts & Schedule,
   Assigned Models, Earnings & Payouts, Meetings, Resource Library, Settings).
   Each shows its heading plus a clean empty shell — real features get added
   per page in later steps without touching Admin or Model portals. */
export default function TeamShellPage({ page }: { page: TeamPageDef }) {
  const Icon = page.icon;
  return (
    <div>
      <div className="mb-8">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
            <Icon size={20} />
          </span>
          <h1 className="text-3xl font-semibold tracking-tight text-white">{page.title}</h1>
        </div>
        <p className="mt-2 text-sm text-[#888888]">{page.subtitle}</p>
      </div>

      <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#0A0A0A] p-10 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/5 text-[#888888]">
          <Icon size={20} />
        </span>
        <p className="text-sm font-medium text-white">Ready to build</p>
        <p className="max-w-sm text-xs leading-relaxed text-[#666666]">
          This {page.label} page is scaffolded and waiting for its features. Nothing is tracked here
          yet.
        </p>
      </div>
    </div>
  );
}
