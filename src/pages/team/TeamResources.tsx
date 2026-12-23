import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Clock,
  Download,
  FileText,
  Library,
  Lock,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import TeamGate from '@/pages/team/TeamGate';
import { subscribe } from '@/lib/snapshotStore';
import { safeTrim } from '@/lib/strings';
import { loadActiveTeamMember } from '@/lib/teamViewing';
import { type TeamOnboardingRecord } from '@/lib/teamOnboarding';
import {
  MAX_FILE_BYTES,
  RESOURCE_ROLE_TAGS,
  addResource,
  canDeleteResource,
  canManageResources,
  deleteResource,
  downloadResource,
  hasSessionFile,
  loadResources,
  readResourceFile,
  registerSessionUrl,
  type TeamResource,
} from '@/lib/teamResources';

const ACCENT = '#FF1493';

function fmtSize(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function fmtDdMmYyyy(iso: string): string {
  const value = safeTrim(iso);
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return pad(date.getDate()) + '/' + pad(date.getMonth() + 1) + '/' + date.getFullYear();
}

/* ---------- Upload sheet ---------- */

function UploadSheet({
  member,
  onClose,
  onSaved,
}: {
  member: TeamOnboardingRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [tags, setTags] = useState<string[]>(['All']);
  const [file, setFile] = useState<{ name: string; type: string; size: number; dataUrl: string; sessionUrl: string } | null>(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const pickFile = async (incoming: File | null | undefined) => {
    if (!incoming) return;
    if (incoming.size > MAX_FILE_BYTES) {
      setError('That file is larger than 10 MB. Please pick a smaller PDF.');
      return;
    }
    setError('');
    setReading(true);
    try {
      const read = await readResourceFile(incoming);
      setFile({
        name: read.fileName,
        type: read.fileType,
        size: read.fileSize,
        dataUrl: read.dataUrl,
        sessionUrl: read.sessionUrl,
      });
      if (!title.trim()) setTitle(incoming.name.replace(/\.[^.]+$/i, ''));
    } catch {
      setError('Could not read that file. Please try again.');
    } finally {
      setReading(false);
    }
  };

  const toggleTag = (tag: string) =>
    setTags((prev) => (prev.includes(tag) ? prev.filter((entry) => entry !== tag) : [...prev, tag]));

  const save = () => {
    if (!file || saving) return;
    const saved = addResource(
      {
        title: title.trim(),
        notes: notes.trim(),
        roleTags: tags.length > 0 ? tags : ['All'],
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
        dataUrl: file.dataUrl,
      },
      member
    );
    if (!saved) {
      setError('Could not save the resource. Please try again.');
      return;
    }
    if (file.sessionUrl) registerSessionUrl(saved.id, file.sessionUrl);
    onSaved();
    onClose();
  };

  const canSave = file !== null && !reading && !saving;
  const fieldClass =
    'min-h-[52px] w-full rounded-xl border border-white/10 bg-black/50 px-4 py-3.5 text-base text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493]/60';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} aria-label="Close upload" />
      <div className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-white/10 bg-[#0A0A0A] p-6 sm:max-w-lg sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[22px] font-bold text-white">Upload PDF Resource</h2>
            <p className="mt-1.5 text-sm text-[#888888]">Share a guide, SOP or script with the team.</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-xl p-2.5 text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        <label className="mt-6 flex min-h-[96px] cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[#FF1493]/40 bg-[#FF1493]/5 px-4 text-center">
          <Upload size={22} style={{ color: ACCENT }} />
          <span className="mt-2 text-sm font-semibold text-white">
            {reading ? 'Reading file…' : file ? file.name : 'Choose a PDF file'}
          </span>
          <span className="mt-1 text-xs text-[#888888]">
            {file ? fmtSize(file.size) + ' — click to replace' : 'Up to 10 MB · stays on this device'}
          </span>
          <input
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            onChange={(event) => {
              void pickFile(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
        </label>

        {file && !file.dataUrl && (
          <p className="mt-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-xs leading-relaxed text-amber-200">
            This file is too large to keep saved on this device ({fmtSize(file.size)}). It will be
            downloadable for the rest of this session only and may not survive a refresh.
          </p>
        )}

        <div className="mt-5 space-y-4">
          <label className="block">
            <span className="mb-2 block text-base font-semibold text-white">Title</span>
            <input
              className={fieldClass}
              placeholder="e.g. Chatter Onboarding SOP"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>

          <label className="block">
            <span className="mb-2 block text-base font-semibold text-white">
              Notes <span className="font-normal text-[#666666]">(optional)</span>
            </span>
            <textarea
              className={fieldClass + ' min-h-[88px] resize-none py-3'}
              placeholder="What is this document for?"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>

          <div>
            <p className="mb-2 text-base font-semibold text-white">Share With</p>
            <div className="flex flex-wrap gap-2">
              {RESOURCE_ROLE_TAGS.map((tag) => {
                const active = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={
                      'min-h-[44px] rounded-full border px-4 text-sm font-semibold transition-colors ' +
                      (active
                        ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                        : 'border-white/10 bg-[#111111] text-[#888888] hover:text-white')
                    }
                  >
                    {tag === 'All' ? 'All' : tag}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {error && <p className="mt-4 text-sm text-red-400">{error}</p>}

        <button
          onClick={save}
          disabled={!canSave}
          className="mt-6 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-[#FF1493] px-6 text-base font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Upload size={18} />
          Save PDF to Library
        </button>
      </div>
    </div>
  );
}

/* ---------- Resource card ---------- */

function ResourceCard({
  resource,
  member,
  onDownload,
  onDelete,
}: {
  resource: TeamResource;
  member: TeamOnboardingRecord | null;
  onDownload: (resource: TeamResource) => void;
  onDelete: (resource: TeamResource) => void;
}) {
  const canDelete = canDeleteResource(resource, member);
  const sessionOnly = !resource.dataUrl.startsWith('data:');
  return (
    <article className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
            <FileText size={19} />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-white">{resource.title}</h3>
            <p className="mt-1 text-xs text-[#888888]">
              Uploaded {fmtDdMmYyyy(resource.uploadedAt)} · {fmtSize(resource.fileSize)} · by{' '}
              {resource.uploadedByName}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => onDownload(resource)}
            className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#FF1493] px-4 text-xs font-bold text-white transition-opacity hover:opacity-90"
          >
            <Download size={14} /> Download
          </button>
          {canDelete && (
            <button
              onClick={() => onDelete(resource)}
              aria-label={'Delete ' + resource.title}
              className="flex min-h-[44px] items-center justify-center rounded-xl border border-white/10 bg-[#111111] px-3 text-xs font-semibold text-red-300 transition-colors hover:border-red-400/50"
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {resource.roleTags.map((tag) => (
          <span
            key={tag}
            className={
              'rounded-full border px-2.5 py-1 text-[10px] font-semibold ' +
              (tag === 'All'
                ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                : 'border-[#FF1493]/40 bg-[#FF1493]/10 text-[#FF1493]')
            }
          >
            {tag}
          </span>
        ))}
        {sessionOnly && (
          <span className="flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-[10px] font-semibold text-amber-300">
            <Clock size={10} /> Session only
          </span>
        )}
      </div>

      {resource.notes && (
        <p className="mt-3 text-sm leading-relaxed text-[#888888]">{resource.notes}</p>
      )}
    </article>
  );
}

/* ---------- Page body (behind the approval gate) ---------- */

function TeamResourcesInner() {
  const [member, setMember] = useState<TeamOnboardingRecord | null>(() => loadActiveTeamMember());
  const [resources, setResources] = useState<TeamResource[]>([]);
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState<string>('Mine');
  const [uploadOpen, setUploadOpen] = useState(false);

  useEffect(() => {
    const reload = () => {
      setMember(loadActiveTeamMember());
      setResources(loadResources());
    };
    reload();
    return subscribe(reload);
  }, []);

  const canManage = canManageResources(member);
  const myRoleNames = (member?.roles ?? []).filter((role) => role !== 'All');

  const defaultTag = useMemo(() => (myRoleNames.length > 0 ? 'Mine' : 'All'), [myRoleNames.join('|')]);
  const activeTag = tagFilter === 'Mine' ? defaultTag : tagFilter;

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return resources.filter((resource) => {
      if (activeTag === 'All') {
        // shared with everyone only
        if (!(resource.roleTags.length === 1 && resource.roleTags[0] === 'All')) {
          // still keep resources that include the All tag alongside roles
          if (!resource.roleTags.includes('All')) return false;
        }
      } else if (!resource.roleTags.includes(activeTag)) {
        return false;
      }
      if (!term) return true;
      return (
        resource.title.toLowerCase().includes(term) ||
        resource.notes.toLowerCase().includes(term) ||
        resource.fileName.toLowerCase().includes(term)
      );
    });
  }, [resources, search, activeTag]);

  const handleDownload = (resource: TeamResource) => {
    if (!hasSessionFile(resource)) return;
    downloadResource(resource);
  };

  const handleDelete = (resource: TeamResource) => {
    if (deleteResource(resource.id)) {
      setResources(loadResources());
    }
  };

  const pill = (active: boolean) =>
    'min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors ' +
    (active
      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
      : 'border-white/10 bg-[#111111] text-[#888888] hover:text-white');

  const filterTabs = ['Mine', 'All', ...myRoleNames].filter((entry, index, list) => list.indexOf(entry) === index);

  return (
    <div>
      <div className="mb-8">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
            <Library size={20} />
          </span>
          <h1 className="text-3xl font-semibold tracking-tight text-white">Resource Library</h1>
        </div>
        <p className="mt-2 text-sm text-[#888888]">
          {canManage
            ? 'Upload and manage PDF guides, SOPs and scripts for the whole team.'
            : 'Download the guides, SOPs and scripts shared with your role.'}
        </p>
      </div>

      {/* Search + filter + upload */}
      <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#666666]" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search guides, SOPs & scripts"
              className="min-h-[48px] w-full rounded-xl border border-white/10 bg-black/50 pl-10 pr-3 text-sm text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493]/60"
            />
          </div>
          {canManage ? (
            <button
              onClick={() => setUploadOpen(true)}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#FF1493] px-5 text-sm font-bold text-white transition-opacity hover:opacity-90"
            >
              <Plus size={16} /> Upload PDF
            </button>
          ) : (
            <span className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#111111] px-4 py-3 text-xs text-[#666666]">
              <Lock size={13} /> Read-only — Managers & Coaches upload
            </span>
          )}
        </div>

        <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
          {filterTabs.map((tab) => (
            <button key={tab} onClick={() => setTagFilter(tab)} className={pill(tagFilter === tab)}>
              {tab === 'Mine' ? 'My Role' + (myRoleNames.length > 0 ? 's' : '') : tab}
            </button>
          ))}
          <button onClick={() => setTagFilter('All-Only')} className={pill(tagFilter === 'All-Only')}>
            Shared with Everyone
          </button>
        </div>
      </div>

      {/* List */}
      {resources.length === 0 ? (
        <div className="mt-6 flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#0A0A0A] p-10 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
            <BookOpen size={22} />
          </span>
          <p className="text-sm font-medium text-white">No PDF resources uploaded yet</p>
          <p className="max-w-sm text-xs leading-relaxed text-[#666666]">
            {canManage
              ? 'Tap Upload PDF to add your first guide, SOP or script for the team.'
              : 'Once a Manager or Coach uploads a guide, it appears here for download.'}
          </p>
        </div>
      ) : visible.length === 0 ? (
        <div className="mt-6 flex min-h-[200px] items-center justify-center rounded-2xl border border-white/10 bg-[#0A0A0A]">
          <p className="text-sm text-[#666666]">No PDFs match the current filter or search</p>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {visible.map((resource) => (
            <ResourceCard
              key={resource.id}
              resource={resource}
              member={member}
              onDownload={handleDownload}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      {uploadOpen && member && (
        <UploadSheet
          member={member}
          onClose={() => setUploadOpen(false)}
          onSaved={() => setResources(loadResources())}
        />
      )}
    </div>
  );
}

export default function TeamResources() {
  return <TeamGate path="/team/resources">{<TeamResourcesInner />}</TeamGate>;
}
