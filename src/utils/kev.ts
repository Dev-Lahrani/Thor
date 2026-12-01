// ============================================================
// Thor — KEV analytics
// Remediation due-date tracking (CISA BOD 22-01) and vendor exposure.
// Pure functions, unit-tested in kev.test.ts.
// ============================================================

import type { KevEntry } from '../types';

const DAY_MS = 86_400_000;

// ------------------------------------------------------------
// KEV remediation due dates (BOD 22-01)
// ------------------------------------------------------------
export type KevDueState = 'overdue' | 'due-soon' | 'open' | 'unknown';

export interface KevDueStatus {
  state: KevDueState;
  /** Whole days until the due date (negative = days overdue). */
  days: number | null;
}

/** Days within which an open KEV entry is flagged as "due soon". */
export const KEV_DUE_SOON_DAYS = 7;

/**
 * Classify a KEV due date relative to `now`. Dates are compared at day
 * granularity (UTC) so an entry due today counts as due-soon, not overdue.
 */
export function kevDueStatus(dueDate: string, now: Date = new Date()): KevDueStatus {
  const due = Date.parse(dueDate);
  if (!dueDate || Number.isNaN(due)) return { state: 'unknown', days: null };
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dueDay = new Date(due);
  const startOfDue = Date.UTC(dueDay.getUTCFullYear(), dueDay.getUTCMonth(), dueDay.getUTCDate());
  const days = Math.round((startOfDue - startOfToday) / DAY_MS);
  if (days < 0) return { state: 'overdue', days };
  if (days <= KEV_DUE_SOON_DAYS) return { state: 'due-soon', days };
  return { state: 'open', days };
}

export interface KevDueSummary {
  overdue: number;
  dueSoon: number;
  open: number;
}

export function summarizeKevDue(kev: KevEntry[], now: Date = new Date()): KevDueSummary {
  const out: KevDueSummary = { overdue: 0, dueSoon: 0, open: 0 };
  for (const k of kev) {
    const { state } = kevDueStatus(k.dueDate, now);
    if (state === 'overdue') out.overdue++;
    else if (state === 'due-soon') out.dueSoon++;
    else if (state === 'open') out.open++;
  }
  return out;
}

// ------------------------------------------------------------
// Vendor exposure
// ------------------------------------------------------------
export interface VendorExposure {
  vendor: string;
  count: number;
  ransomware: number;
}

/** Rank vendors by number of KEV entries (ties broken by ransomware use, then name). */
export function topKevVendors(kev: KevEntry[], limit = 8): VendorExposure[] {
  const byVendor = new Map<string, VendorExposure>();
  for (const k of kev) {
    const vendor = k.vendorProject?.trim() || 'Unknown';
    const row = byVendor.get(vendor) ?? { vendor, count: 0, ransomware: 0 };
    row.count++;
    if (k.knownRansomwareCampaignUse === 'Known') row.ransomware++;
    byVendor.set(vendor, row);
  }
  return [...byVendor.values()]
    .sort((a, b) => b.count - a.count || b.ransomware - a.ransomware || a.vendor.localeCompare(b.vendor))
    .slice(0, limit);
}
