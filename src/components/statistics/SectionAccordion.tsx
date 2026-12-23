import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

interface SectionAccordionProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  iconClass?: string;
  summary?: string;
  open: boolean;
  onToggle: () => void;
  headerExtra?: ReactNode;
  children: ReactNode;
}

/* Collapsible dark-mode dropdown section with chevron, summary pill and a
   smooth grid-rows expand/collapse. Content stays mounted while collapsed so
   filter changes keep updating every section immediately. */
export default function SectionAccordion({
  title,
  subtitle,
  icon,
  iconClass = 'bg-[#FF1493]/15 text-[#FF1493]',
  summary,
  open,
  onToggle,
  headerExtra,
  children,
}: SectionAccordionProps) {
  return (
    <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#0A0A0A]">
      <div className="flex items-center gap-3 px-6 py-4">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          {icon && (
            <span className={'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ' + iconClass}>
              {icon}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2 text-sm font-semibold tracking-tight text-white sm:text-base">
              {title}
              {summary && (
                <span className="rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-2 py-0.5 text-[10px] font-semibold text-[#FF1493]">
                  {summary}
                </span>
              )}
            </span>
            {subtitle && <span className="mt-0.5 block truncate text-xs text-[#888888]">{subtitle}</span>}
          </span>
        </button>
        {headerExtra}
        <button
          type="button"
          onClick={onToggle}
          aria-label={open ? 'Collapse section' : 'Expand section'}
          aria-expanded={open}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
        >
          <ChevronDown
            size={17}
            className={'transition-transform duration-200 ' + (open ? 'rotate-180' : '')}
          />
        </button>
      </div>
      <div
        className={
          'grid transition-[grid-template-rows] duration-300 ease-in-out ' +
          (open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')
        }
      >
        <div className={'overflow-hidden ' + (open ? '' : 'pointer-events-none')}>
          <div className="border-t border-white/10 px-6 py-5">{children}</div>
        </div>
      </div>
    </section>
  );
}
