import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { PromotionChange, PromotionEntry } from '@/lib/teamOnboarding';
import { promotionShortSummary } from '@/lib/teamOnboarding';

const ACCENT = '#FF1493';

function diffStyle(change: PromotionChange): string {
  if (change.direction === 'added') return 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300';
  if (change.direction === 'removed') return 'border-red-400/30 bg-red-400/10 text-red-300';
  return 'border-[#FF1493]/40 bg-[#FF1493]/10 text-[#FF1493]';
}

function changeText(change: PromotionChange): string {
  if (change.direction === 'added') return `+ ${change.to}`;
  if (change.direction === 'removed') return `- ${change.from}`;
  return `${change.label}: ${change.from} \u2192 ${change.to}`;
}

function DiffPills({ changes }: { changes: PromotionChange[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {changes.map((change, index) => (
        <span
          key={change.field + '-' + index}
          className={
            'inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold ' +
            diffStyle(change)
          }
        >
          {changeText(change)}
          {change.delta && <span className="ml-1.5 font-bold opacity-80">({change.delta})</span>}
        </span>
      ))}
    </div>
  );
}

function HistoryRow({ entry, modelName }: { entry: PromotionEntry; modelName?: (id: string) => string }) {
  const [open, setOpen] = useState(false);
  const hasChanges = (entry.changes?.length ?? 0) > 0;
  const summary = promotionShortSummary(entry.changes, entry.title || 'Update');

  return (
    <li className="rounded-xl border border-white/5 bg-[#111111]">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-white">
            {entry.date || '\u2014'}
            <span className="ml-2 font-normal text-[#888888]">{summary}</span>
          </span>
        </span>
        <ChevronDown
          size={15}
          className={'shrink-0 text-[#666666] transition-transform duration-200 ' + (open ? 'rotate-180' : '')}
        />
      </button>
      {open && (
        <div className="border-t border-white/5 px-4 pb-3 pt-2.5">
          {!hasChanges ? (
            <p className="text-xs text-[#666666]">
              {'Legacy entry \u2014 details: '}
              {[
                entry.roles.length > 0 ? 'Roles: ' + entry.roles.join(', ') : '',
                entry.pay ? 'Pay: ' + entry.pay.type : '',
                entry.note,
              ]
                .filter(Boolean)
                .join(' \u00b7 ') || entry.title}
            </p>
          ) : (
            <>
              <DiffPills changes={entry.changes ?? []} />
              {entry.assignedModels.length > 0 && modelName && (
                <p className="mt-2 text-xs text-[#888888]">
                  Models on record: {entry.assignedModels.map((id) => modelName(id)).join(', ')}
                </p>
              )}
              {entry.note && <p className="mt-2 text-xs leading-relaxed text-[#BBBBBB]">{entry.note}</p>}
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** Collapsible promotion history with per-entry diff pills — shared by the
    Team modal and Team Overview so both render the exact same format. */
export default function PromotionHistoryDiff({
  entries,
  modelName,
}: {
  entries: PromotionEntry[];
  modelName?: (id: string) => string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-4 py-3 transition-colors hover:border-white/20"
      >
        <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#888888]">
          Promotion History
          <span
            className="rounded-full border px-2 py-0.5 text-[10px] normal-case"
            style={{ borderColor: ACCENT + '66', color: ACCENT, backgroundColor: ACCENT + '1a' }}
          >
            {entries.length} update{entries.length === 1 ? '' : 's'}
          </span>
        </span>
        <ChevronDown
          size={16}
          className={'text-[#666666] transition-transform duration-200 ' + (open ? 'rotate-180' : '')}
        />
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {entries.length === 0 ? (
            <p className="rounded-xl border border-white/5 bg-[#111111] px-4 py-3 text-xs text-[#666666]">
              No changes logged yet
            </p>
          ) : (
            entries.map((entry) => <HistoryRow key={entry.id} entry={entry} modelName={modelName} />)
          )}
        </div>
      )}
    </div>
  );
}
