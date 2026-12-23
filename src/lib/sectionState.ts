/* Persisted open/closed state for collapsible page sections, scoped per
   storage key (one key per page/tab). localStorage only — zero network. */

export type SectionState<K extends string> = Record<K, boolean>;

export function loadSectionState<K extends string>(
  key: string,
  defaults: SectionState<K>
): SectionState<K> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { ...defaults };
    const parsed = JSON.parse(raw) as Partial<SectionState<K>>;
    return { ...defaults, ...parsed };
  } catch {
    return { ...defaults };
  }
}

export function saveSectionState<K extends string>(key: string, state: SectionState<K>): void {
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // storage unavailable — sections simply reset on next load
  }
}
