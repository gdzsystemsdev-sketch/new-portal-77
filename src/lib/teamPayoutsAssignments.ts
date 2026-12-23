/* Shared read-side helper for team payouts: normalizes the assignments[]
   array stored on a schedule_shifts row. Lives in its own module so
   teamPayouts.ts can read assignments without importing the whole
   teamAssignments write layer (which itself touches payouts-adjacent
   tables). */

import { safeArr, safeObj, safeTrim } from '@/lib/strings';

export interface PayoutAssignmentSlot {
  role: string;
  assignedMemberId: string | null;
  status: 'confirmed' | 'needs_cover' | 'unassigned';
  extraHours?: number;
}

export function assignmentsOfRowSafe(row: Record<string, unknown>): PayoutAssignmentSlot[] {
  return safeArr(row.assignments, (entry) => {
    const source = safeObj(entry);
    const status = safeTrim(source.status);
    const slot: PayoutAssignmentSlot = {
      role: safeTrim(source.role),
      assignedMemberId: safeTrim(source.assignedMemberId) || null,
      status:
        status === 'confirmed' || status === 'needs_cover' || status === 'unassigned'
          ? (status as 'confirmed' | 'needs_cover' | 'unassigned')
          : 'unassigned',
    };
    if (typeof source.extraHours === 'number' && source.extraHours > 0) slot.extraHours = source.extraHours;
    return slot;
  }).filter((slot) => slot.role);
}
