/* Local-only Profile & Bio change-request flow.
   All state lives in the shared snapshot store (minicookies_snapshot in
   localStorage, baselined by src/data/projectSnapshot.json) under the
   profileChangeRequests KV namespace. Zero Supabase, zero network. */

import { readKV, writeKV } from '@/lib/snapshotStore';
import { normalizeModelKey } from '@/lib/modelMatch';
import { safeObj, safeTrim } from '@/lib/strings';
import { newId, loadProfile, saveProfile, type ProfileSettings } from '@/lib/modelSettings';

export interface ProfileChangeRequest {
  id: string;
  modelKey: string; // normalized (id, lowercase name, @-stripped handle)
  modelLabel: string; // display name captured at submit time
  suggestedBio: string;
  suggestedStageName: string;
  suggestedNotes: string;
  suggestedUsernames: Record<string, string>; // per-platform username suggestions
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string; // dd/mm/yyyy
  reviewedAt: string; // dd/mm/yyyy
  adminNote: string;
}

export type ProfileChangeStatus = ProfileChangeRequest['status'];

function kvKey(modelKey: string): string {
  return 'minicookies_profile_change_requests_' + normalizeModelKey(modelKey);
}

export function todayDdMmYyyy(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return pad(now.getDate()) + '/' + pad(now.getMonth() + 1) + '/' + now.getFullYear();
}

function normalizeRequest(raw: unknown): ProfileChangeRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = safeObj(raw);
  const usernames = safeObj(source.suggestedUsernames);
  const usernameMap: Record<string, string> = {};
  for (const [key, value] of Object.entries(usernames)) {
    const trimmed = safeTrim(value);
    if (safeTrim(key) && trimmed) usernameMap[key] = trimmed;
  }
  return {
    id: safeTrim(source.id) || newId(),
    modelKey: normalizeModelKey(safeTrim(source.modelKey)),
    modelLabel: safeTrim(source.modelLabel),
    suggestedBio: safeTrim(source.suggestedBio),
    suggestedStageName: safeTrim(source.suggestedStageName),
    suggestedNotes: safeTrim(source.suggestedNotes),
    suggestedUsernames: usernameMap,
    reason: safeTrim(source.reason),
    status:
      (['pending', 'approved', 'rejected'] as const).find((s) => s === source.status) ?? 'pending',
    submittedAt: safeTrim(source.submittedAt),
    reviewedAt: safeTrim(source.reviewedAt),
    adminNote: safeTrim(source.adminNote),
  };
}

function isoOfDdMmYyyy(value: string): string {
  const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return match ? match[3] + match[2] + match[1] : '';
}

export function loadProfileChangeRequests(modelKey: string): ProfileChangeRequest[] {
  const rows = readKV<unknown>(kvKey(modelKey), []);
  if (!Array.isArray(rows)) return [];
  return rows
    .map(normalizeRequest)
    .filter((row): row is ProfileChangeRequest => row !== null)
    .sort((a, b) => isoOfDdMmYyyy(b.submittedAt).localeCompare(isoOfDdMmYyyy(a.submittedAt)));
}

export function pendingProfileChangeCount(modelKey: string): number {
  return loadProfileChangeRequests(modelKey).filter((row) => row.status === 'pending').length;
}

function persist(modelKey: string, rows: ProfileChangeRequest[]): boolean {
  return writeKV(kvKey(modelKey), rows);
}

/* Bidirectional notification hook: a tiny message log both sides read. */
export interface ProfileChangeNotice {
  id: string;
  audience: 'admin' | 'model';
  modelKey: string;
  title: string;
  body: string;
  createdAt: string; // dd/mm/yyyy
  read: boolean;
}

const NOTICE_KEY = 'minicookies_profile_change_notices';

export function loadNotices(): ProfileChangeNotice[] {
  const rows = readKV<unknown>(NOTICE_KEY, []);
  if (!Array.isArray(rows)) return [];
  return rows
    .map((raw) => {
      const source = safeObj(raw);
      return {
        id: safeTrim(source.id) || newId(),
        audience: source.audience === 'model' ? ('model' as const) : ('admin' as const),
        modelKey: normalizeModelKey(safeTrim(source.modelKey)),
        title: safeTrim(source.title),
        body: safeTrim(source.body),
        createdAt: safeTrim(source.createdAt),
        read: source.read === true,
      } satisfies ProfileChangeNotice;
    })
    .sort((a, b) => isoOfDdMmYyyy(b.createdAt).localeCompare(isoOfDdMmYyyy(a.createdAt)));
}

export function pushNotice(audience: 'admin' | 'model', modelKey: string, title: string, body: string): void {
  const notice: ProfileChangeNotice = {
    id: newId(),
    audience,
    modelKey: normalizeModelKey(modelKey),
    title,
    body,
    createdAt: todayDdMmYyyy(),
    read: false,
  };
  writeKV(NOTICE_KEY, [notice, ...loadNotices()]);
}

export function markNoticesRead(audience: 'admin' | 'model', modelKey?: string): void {
  const rows = loadNotices().map((row) =>
    row.audience === audience && (!modelKey || row.modelKey === normalizeModelKey(modelKey))
      ? { ...row, read: true }
      : row
  );
  writeKV(NOTICE_KEY, rows);
}

/* Submit a request from the model side. */
export function submitProfileChangeRequest(input: {
  modelKey: string;
  modelLabel: string;
  suggestedBio: string;
  suggestedStageName: string;
  suggestedNotes: string;
  suggestedUsernames: Record<string, string>;
  reason: string;
}): ProfileChangeRequest {
  const request: ProfileChangeRequest = {
    id: newId(),
    modelKey: normalizeModelKey(input.modelKey),
    modelLabel: safeTrim(input.modelLabel),
    suggestedBio: safeTrim(input.suggestedBio),
    suggestedStageName: safeTrim(input.suggestedStageName),
    suggestedNotes: safeTrim(input.suggestedNotes),
    suggestedUsernames: input.suggestedUsernames,
    reason: safeTrim(input.reason),
    status: 'pending',
    submittedAt: todayDdMmYyyy(),
    reviewedAt: '',
    adminNote: '',
  };
  persist(input.modelKey, [request, ...loadProfileChangeRequests(input.modelKey)]);
  pushNotice(
    'admin',
    input.modelKey,
    'New Profile / Bio Change Request',
    (safeTrim(input.modelLabel) || 'A model') + ' requested changes to their profile & bio.'
  );
  return request;
}

/* Approve & Apply (optionally with admin edits) or Reject. Applying writes
   the suggested values straight onto the live profile. */
export function resolveProfileChangeRequest(
  modelKey: string,
  requestId: string,
  decision: 'approve' | 'reject',
  adminNote = '',
  edited?: {
    suggestedBio?: string;
    suggestedStageName?: string;
    suggestedNotes?: string;
    suggestedUsernames?: Record<string, string>;
  }
): ProfileChangeRequest | null {
  const key = normalizeModelKey(modelKey);
  const rows = loadProfileChangeRequests(key);
  const idx = rows.findIndex((row) => row.id === requestId);
  if (idx < 0) return null;
  const current = rows[idx];
  const approved = decision === 'approve';
  const finalBio = safeTrim(edited?.suggestedBio ?? current.suggestedBio);
  const finalStageName = safeTrim(edited?.suggestedStageName ?? current.suggestedStageName);
  const finalNotes = safeTrim(edited?.suggestedNotes ?? current.suggestedNotes);
  const finalUsernames = edited?.suggestedUsernames ?? current.suggestedUsernames;

  if (approved) {
    const profile = loadProfile(key);
    const next: ProfileSettings = { ...profile };
    if (finalStageName) next.stageName = finalStageName;
    if (finalBio) next.bio = finalBio;
    if (finalNotes) next.personaNotes = finalNotes;
    const mergedUsernames = { ...profile.platformUsernames, ...finalUsernames };
    if (Object.keys(mergedUsernames).length > 0) next.platformUsernames = mergedUsernames;
    saveProfile(key, next);
  }

  const next: ProfileChangeRequest = {
    ...current,
    suggestedBio: finalBio,
    suggestedStageName: finalStageName,
    suggestedNotes: finalNotes,
    suggestedUsernames: finalUsernames,
    status: approved ? 'approved' : 'rejected',
    reviewedAt: todayDdMmYyyy(),
    adminNote: safeTrim(adminNote),
  };
  rows[idx] = next;
  persist(key, rows);
  pushNotice(
    'model',
    key,
    approved ? 'Profile Change Approved' : 'Profile Change Rejected',
    approved
      ? 'Your profile / bio change was applied by the agency.'
      : 'Your profile / bio change was not approved.' + (safeTrim(adminNote) ? ' Note: ' + safeTrim(adminNote) : '')
  );
  return next;
}
