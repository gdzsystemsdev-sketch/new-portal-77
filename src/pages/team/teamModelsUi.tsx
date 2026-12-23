/* Shared presentational bits for the Team Assigned Models detail view.
   Pure UI — no data access, no side effects. */

import type { ReactNode } from 'react';
import { TriangleAlert as AlertTriangle } from 'lucide-react';

export function SectionCard({
  title,
  subtitle,
  icon,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {icon && (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FF1493]/15 text-[#FF1493]">
              {icon}
            </span>
          )}
          <div>
            <h3 className="text-sm font-semibold text-white">{title}</h3>
            {subtitle && <p className="mt-0.5 text-[11px] text-[#888888]">{subtitle}</p>}
          </div>
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );
}

export function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <span className="shrink-0 text-xs text-[#888888]">{label}</span>
      <span className="text-right text-xs font-medium text-white">{value || <span className="text-[#555555]">Not set</span>}</span>
    </div>
  );
}

export function Pill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' }) {
  const tones: Record<string, string> = {
    neutral: 'border-white/15 bg-white/5 text-[#BBBBBB]',
    accent: 'border-[#FF1493]/40 bg-[#FF1493]/10 text-[#FF1493]',
    success: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
    warning: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
    danger: 'border-red-400/30 bg-red-400/10 text-red-300',
  };
  return (
    <span className={'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold ' + tones[tone]}>
      {children}
    </span>
  );
}

export function EmptyBlock({ icon, message }: { icon?: ReactNode; message: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FF1493]/15 text-[#FF1493]">
        {icon ?? <AlertTriangle size={16} />}
      </span>
      <p className="text-xs text-[#888888]">{message}</p>
    </div>
  );
}

export function Progress({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'success' | 'danger' }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const colors: Record<string, string> = {
    accent: 'bg-[#FF1493]',
    success: 'bg-emerald-400',
    danger: 'bg-red-400',
  };
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
      <div className={'h-full rounded-full transition-all ' + colors[tone]} style={{ width: pct + '%' }} />
    </div>
  );
}

export function DetailInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const { className = '', ...rest } = props;
  return (
    <input
      {...rest}
      className={
        'min-h-[44px] w-full rounded-xl border border-white/10 bg-[#111111] px-3.5 text-sm text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493] ' +
        className
      }
    />
  );
}

export function DetailTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { className = '', ...rest } = props;
  return (
    <textarea
      {...rest}
      className={
        'min-h-[72px] w-full resize-none rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5 text-sm text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493] ' +
        className
      }
    />
  );
}

export function PrimaryAction({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#FF1493] px-4 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

export function SecondaryAction({
  children,
  onClick,
  icon,
}: {
  children: ReactNode;
  onClick?: () => void;
  icon?: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#111111] px-4 text-xs font-semibold text-white transition-colors hover:border-white/25"
    >
      {icon}
      {children}
    </button>
  );
}
