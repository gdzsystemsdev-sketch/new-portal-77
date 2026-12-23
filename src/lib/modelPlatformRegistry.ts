/* Single platform registry for the model portal — one source of truth that
   merges default platforms, per-model custom/additional platforms (Option 1/2/3+
   slots and agency-wide optional names), and any platform referenced by real
   earnings entries or payout batches for this model. Deduplicated strictly by
   (modelKey, category, normalized platform name). No hardcoded allowlist:
   custom platforms are never filtered out. Zero Supabase, zero network. */

import {
  FIXED_PLATFORMS,
  loadAssignments,
  optionalRows,
  platformRosterForModel,
  type PlatformCategoryKey,
} from '@/lib/platformStore';
import { safeTrim } from '@/lib/strings';
import { findModel } from '@/lib/modelMatch';
import { upsertPayout } from '@/lib/payouts';
import type { Creator } from '@/lib/supabase';

export interface PayoutBatchLike {
  creator_id?: string | null;
  platform?: string | null;
  archived?: boolean;
}

export interface EarningEntryLike {
  platform?: string | null;
  creator_id?: string | null;
  model_name?: string | null;
}

export interface ResolvedModelPlatform {
  modelKey: string;
  category: PlatformCategoryKey;
  platform: string;
  /* True when the platform is not one of the fixed stock names. */
  optional: boolean;
  /* The model has at least one earnings entry on this platform. */
  hasEntries: boolean;
  /* The model has at least one active (non-archived) payout batch here. */
  hasBatch: boolean;
}

const CATEGORY_ORDER: PlatformCategoryKey[] = ['streaming', 'off_platform', 'subscription'];

/* Resolve the category of any platform name: fixed lists first, then this
   model's assigned optionals, then the agency-wide optional registry.
   Unknown names fall back to streaming so nothing is ever dropped. */
export function categoryForPlatformName(
  platform: string,
  assigned: Record<PlatformCategoryKey, string[]>
): PlatformCategoryKey {
  const lower = safeTrim(platform).toLowerCase();
  if (!lower) return 'streaming';
  for (const category of CATEGORY_ORDER) {
    if (FIXED_PLATFORMS[category].some((name) => name.toLowerCase() === lower)) return category;
    if (assigned[category].some((name) => name.toLowerCase() === lower)) return category;
    if (optionalRows(category).some((row) => row.label.toLowerCase() === lower)) return category;
  }
  return 'streaming';
}

/* Merge every platform source for one model into a single deduplicated list.
   `batches` and `earnings` are pre-scoped to this model by the caller. */
export function resolveModelPlatforms(
  modelKey: string,
  batches: PayoutBatchLike[],
  earnings: EarningEntryLike[]
): ResolvedModelPlatform[] {
  const key = safeTrim(modelKey);
  if (!key) return [];
  const assigned = loadAssignments(key);

  const map = new Map<string, ResolvedModelPlatform>();
  const upsert = (
    platform: string,
    category: PlatformCategoryKey,
    fields: { hasEntries?: boolean; hasBatch?: boolean }
  ) => {
    const name = safeTrim(platform);
    if (!name) return;
    const dedupKey = key + '\u0000' + category + '\u0000' + name.toLowerCase();
    const existing = map.get(dedupKey);
    if (existing) {
      existing.hasEntries = existing.hasEntries || fields.hasEntries === true;
      existing.hasBatch = existing.hasBatch || fields.hasBatch === true;
      return;
    }
    map.set(dedupKey, {
      modelKey: key,
      category,
      platform: name,
      optional: !FIXED_PLATFORMS[category].some((n) => n.toLowerCase() === name.toLowerCase()),
      hasEntries: fields.hasEntries === true,
      hasBatch: fields.hasBatch === true,
    });
  };

  /* 1. Roster: fixed stock platforms plus this model's assigned optionals. */
  for (const category of CATEGORY_ORDER) {
    for (const name of platformRosterForModel(key, category)) {
      upsert(name, category, {});
    }
  }

  /* 2. Payout batches — active batches mark hasBatch; archived history rows
        still register the platform so keys survive archiving. */
  for (const batch of batches) {
    if (safeTrim(batch.creator_id) !== key) continue;
    const name = safeTrim(batch.platform);
    if (!name) continue;
    const isActive = batch.archived !== true;
    upsert(name, categoryForPlatformName(name, assigned), isActive ? { hasBatch: true } : {});
  }

  /* 3. Earnings entries — platforms earning revenue always resolve, even if
        not (yet) on the roster or in a batch. */
  for (const entry of earnings) {
    const name = safeTrim(entry.platform);
    if (!name) continue;
    upsert(name, categoryForPlatformName(name, assigned), { hasEntries: true });
  }

  return CATEGORY_ORDER.flatMap((category) =>
    [...map.values()]
      .filter((entry) => entry.category === category)
      .sort((a, b) => a.platform.localeCompare(b.platform))
  );
}

/* Scope raw revenue entries down to one model using the shared model matcher
   (id, lowercase trimmed name, @-stripped handle) with a creator_id fallback. */
export function scopeEntriesForModel<T extends EarningEntryLike>(
  entries: T[],
  creators: Creator[],
  modelKey: string
): T[] {
  const key = safeTrim(modelKey);
  if (!key) return [];
  return entries.filter((entry) => {
    if (safeTrim(entry.creator_id) === key) return true;
    return (
      findModel({ id: entry.creator_id ?? undefined, name: entry.model_name ?? undefined }, creators)
        ?.id === key
    );
  });
}

/* Create-on-demand batch guarantee: for every resolved platform where real
   earnings or an assigned custom slot exist but no active payout batch yet,
   persist a fresh `unrequested` batch on the exact (model, platform) key.
   upsertPayout() finds the active batch or inserts one, so this converges —
   a second pass never writes again. Returns how many batches were created. */
export async function ensureModelBatches(
  modelKey: string,
  batches: PayoutBatchLike[],
  earnings: EarningEntryLike[]
): Promise<number> {
  const key = safeTrim(modelKey);
  if (!key) return 0;
  const withActive = new Set(
    batches
      .filter((batch) => safeTrim(batch.creator_id) === key && batch.archived !== true)
      .map((batch) => safeTrim(batch.platform).toLowerCase())
      .filter(Boolean)
  );
  let created = 0;
  for (const entry of resolveModelPlatforms(key, batches, earnings)) {
    /* Default platforms without earnings need no stored batch; platforms with
       earnings and assigned custom slots always get one so their cards survive
       archiving and reload. */
    if (!entry.hasEntries && !entry.optional) continue;
    if (withActive.has(entry.platform.toLowerCase())) continue;
    const saved = await upsertPayout({ creator_id: key, platform: entry.platform, stage: 'unrequested' });
    if (saved) created += 1;
  }
  return created;
}
