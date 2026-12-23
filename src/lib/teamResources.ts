/* Local-only data layer for the Team Resource Library (/team/resources).
   Uploaded PDFs are stored in the shared snapshot (team_resources table in
   minicookies_snapshot, baselined by src/data/projectSnapshot.json) so they
   export/import with the rest of the project data. Files at or below
   MAX_PERSIST_BYTES persist as data URLs; larger files stay downloadable for
   the current session only. Starts completely empty — no seeded resources.
   Zero Supabase, zero network. */

import { readTable, writeTable } from '@/lib/snapshotStore';
import { safeObj, safeTrim } from '@/lib/strings';
import {
  TEAM_ROLES,
  type TeamOnboardingRecord,
} from '@/lib/teamOnboarding';

export const RESOURCE_ROLE_TAGS = ['All', ...TEAM_ROLES] as const;
export type ResourceRoleTag = (typeof RESOURCE_ROLE_TAGS)[number];

/** Files up to this size persist inside the snapshot as data URLs. */
export const MAX_PERSIST_BYTES = 2.5 * 1024 * 1024;
/** Hard upload cap — anything bigger is rejected before reading. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface TeamResource {
  id: string;
  title: string;
  notes: string;
  /** 'All' and/or TeamRole values this PDF is shared with. */
  roleTags: string[];
  fileName: string;
  fileType: string;
  fileSize: number;
  /** Persisted data URL when small enough; empty for session-only files. */
  dataUrl: string;
  uploadedById: string;
  uploadedByName: string;
  uploadedAt: string; // ISO — display is strict dd/mm/yyyy
}

const TABLE = 'team_resources';

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'res-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function normalizeResource(raw: unknown): TeamResource | null {
  const source = safeObj(raw);
  const id = safeTrim(source.id);
  if (!id) return null;
  const tags = Array.isArray(source.roleTags)
    ? source.roleTags.map((tag) => safeTrim(tag)).filter(Boolean)
    : [];
  return {
    id,
    title: safeTrim(source.title) || safeTrim(source.fileName) || 'Untitled resource',
    notes: safeTrim(source.notes),
    roleTags: tags.length > 0 ? tags : ['All'],
    fileName: safeTrim(source.fileName) || 'document.pdf',
    fileType: safeTrim(source.fileType) || 'application/pdf',
    fileSize: Number(source.fileSize) || 0,
    dataUrl: safeTrim(source.dataUrl),
    uploadedById: safeTrim(source.uploadedById),
    uploadedByName: safeTrim(source.uploadedByName) || 'Team member',
    uploadedAt: safeTrim(source.uploadedAt),
  };
}

export function loadResources(): TeamResource[] {
  return readTable<Record<string, unknown>>(TABLE)
    .map(normalizeResource)
    .filter((row): row is TeamResource => row !== null)
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

function persist(rows: TeamResource[]): boolean {
  writeTable(TABLE, rows as unknown as Record<string, unknown>[]);
  return true;
}

export interface NewResourceInput {
  title: string;
  notes: string;
  roleTags: string[];
  fileName: string;
  fileType: string;
  fileSize: number;
  dataUrl: string;
}

export function addResource(input: NewResourceInput, member: TeamOnboardingRecord): TeamResource | null {
  const fileName = safeTrim(input.fileName);
  if (!fileName) return null;
  const tags = input.roleTags.map((tag) => safeTrim(tag)).filter(Boolean);
  const resource: TeamResource = {
    id: newId(),
    title: safeTrim(input.title) || fileName,
    notes: safeTrim(input.notes),
    roleTags: tags.length > 0 ? tags : ['All'],
    fileName,
    fileType: safeTrim(input.fileType) || 'application/pdf',
    fileSize: Number(input.fileSize) || 0,
    dataUrl: safeTrim(input.dataUrl),
    uploadedById: safeTrim(member.id),
    uploadedByName: safeTrim(member.fullName) || 'Team member',
    uploadedAt: new Date().toISOString(),
  };
  return persist([resource, ...loadResources()]) ? resource : null;
}

export function deleteResource(id: string): boolean {
  const trimmed = safeTrim(id);
  if (!trimmed) return false;
  return persist(loadResources().filter((row) => row.id !== trimmed));
}

/* ---------- Permissions ---------- */

/* Account Managers and Personal Coaches manage the library (upload + delete
   any resource); everyone else gets read-only download access, and any
   member can always delete their own uploads. */
export function canManageResources(member: TeamOnboardingRecord | null): boolean {
  if (!member || member.status !== 'approved') return false;
  return member.roles.includes('Account Manager') || member.roles.includes('Personal Coach');
}

export function canDeleteResource(resource: TeamResource, member: TeamOnboardingRecord | null): boolean {
  if (!member) return false;
  if (canManageResources(member)) return true;
  return safeTrim(resource.uploadedById) === safeTrim(member.id);
}

/* ---------- File reading ---------- */

export interface ReadResourceFileResult {
  fileName: string;
  fileType: string;
  fileSize: number;
  /** Persisted data URL — empty when the file is session-only. */
  dataUrl: string;
  /** Blob URL for oversized files, valid for this session only. */
  sessionUrl: string;
  persisted: boolean;
}

export function readResourceFile(file: File): Promise<ReadResourceFileResult> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_FILE_BYTES) {
      reject(new Error('size'));
      return;
    }
    const base = {
      fileName: file.name,
      fileType: file.type || 'application/pdf',
      fileSize: file.size,
    };
    if (file.size > MAX_PERSIST_BYTES) {
      resolve({ ...base, dataUrl: '', sessionUrl: URL.createObjectURL(file), persisted: false });
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      resolve({ ...base, dataUrl: String(reader.result ?? ''), sessionUrl: '', persisted: true });
    reader.onerror = () => reject(new Error('read'));
    reader.readAsDataURL(file);
  });
}

/* ---------- Downloads ---------- */

/* Oversized files live only as session blob URLs — kept here (never in the
   snapshot) so downloads keep working within the same session. */
const sessionUrls = new Map<string, string>();

export function registerSessionUrl(resourceId: string, url: string): void {
  const id = safeTrim(resourceId);
  const value = safeTrim(url);
  if (id && value) sessionUrls.set(id, value);
}

export function hasSessionFile(resource: Pick<TeamResource, 'id' | 'dataUrl'>): boolean {
  return safeTrim(resource.dataUrl).startsWith('data:') || sessionUrls.has(safeTrim(resource.id));
}

export function downloadResource(resource: TeamResource): 'started' | 'failed' {
  try {
    const dataUrl = safeTrim(resource.dataUrl);
    const anchor = document.createElement('a');
    if (dataUrl.startsWith('data:')) {
      anchor.href = dataUrl;
    } else {
      const session = sessionUrls.get(safeTrim(resource.id));
      if (!session) return 'failed';
      anchor.href = session;
    }
    anchor.download = safeTrim(resource.fileName) || 'document.pdf';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return 'started';
  } catch {
    return 'failed';
  }
}
