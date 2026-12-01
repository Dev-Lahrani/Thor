// ============================================================
// Thor — remediation tracker
// Per-CVE status and notes, so the priority queue becomes a worklist:
// resolved items drop out of the "Act" counts and the SITREP, and the
// analyst's reasoning ("mitigated: WAF rule 1234") travels with the CVE.
// Stored per browser; exportable with the workspace backup.
// ============================================================

import type { StackMatch } from './stack';
import type { KevEntry } from '../types';
import { kevDueStatus } from './kev';

export type RemediationStatus =
  | 'open'
  | 'investigating'
  | 'patching'
  | 'patched'
  | 'mitigated'
  | 'accepted'
  | 'not-affected';

export interface RemediationEntry {
  status: RemediationStatus;
  note: string;
  /** ISO timestamp */
  updatedAt: string;
}

export type RemediationStore = Record<string, RemediationEntry>;

export const REMEDIATION_KEY = 'thor_remediation_v1';

export const STATUS_INFO: Record<RemediationStatus, { label: string; resolved: boolean; tone: 'dim' | 'med' | 'high' | 'ok' | 'low' }> = {
  open: { label: 'Open', resolved: false, tone: 'dim' },
  investigating: { label: 'Investigating', resolved: false, tone: 'med' },
  patching: { label: 'Patching', resolved: false, tone: 'high' },
  patched: { label: 'Patched', resolved: true, tone: 'ok' },
  mitigated: { label: 'Mitigated', resolved: true, tone: 'ok' },
  accepted: { label: 'Risk accepted', resolved: true, tone: 'low' },
  'not-affected': { label: 'Not affected', resolved: true, tone: 'low' },
};

export const STATUSES = Object.keys(STATUS_INFO) as RemediationStatus[];

const NOTE_MAX = 2000;
const MAX_ENTRIES = 10_000;

/** Parse and sanitise stored JSON (user-editable); drops anything malformed. */
export function parseRemediation(raw: string | null): RemediationStore {
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const out: RemediationStore = {};
  // Bounded so a crafted backup can't balloon every render that reads the store
  for (const [id, v] of Object.entries(data as Record<string, unknown>).slice(0, MAX_ENTRIES)) {
    if (!/^CVE-\d{4}-\d{4,}$/i.test(id) || !v || typeof v !== 'object') continue;
    const e = v as Partial<RemediationEntry>;
    if (typeof e.status !== 'string' || !Object.hasOwn(STATUS_INFO, e.status)) continue;
    out[id.toUpperCase()] = {
      status: e.status,
      note: typeof e.note === 'string' ? e.note.slice(0, NOTE_MAX) : '',
      updatedAt: typeof e.updatedAt === 'string' && !Number.isNaN(Date.parse(e.updatedAt)) ? e.updatedAt : new Date(0).toISOString(),
    };
  }
  return out;
}

/** Apply an update; returns a new store. Clearing back to an empty "open" entry removes it. */
export function updateRemediation(
  store: RemediationStore,
  id: string,
  patch: Partial<Pick<RemediationEntry, 'status' | 'note'>>,
  now: Date = new Date(),
): RemediationStore {
  const key = id.toUpperCase();
  const prev = store[key] ?? { status: 'open' as const, note: '', updatedAt: now.toISOString() };
  const next: RemediationEntry = {
    status: patch.status ?? prev.status,
    note: (patch.note ?? prev.note).slice(0, NOTE_MAX),
    updatedAt: now.toISOString(),
  };
  const out = { ...store };
  if (next.status === 'open' && !next.note.trim()) delete out[key];
  else out[key] = next;
  return out;
}

export function statusOf(store: RemediationStore, id: string): RemediationStatus {
  return store[id.toUpperCase()]?.status ?? 'open';
}

export function isResolved(store: RemediationStore, id: string): boolean {
  return STATUS_INFO[statusOf(store, id)].resolved;
}

export function summarizeRemediation(store: RemediationStore, ids: string[]): Record<RemediationStatus, number> {
  const out = Object.fromEntries(STATUSES.map(s => [s, 0])) as Record<RemediationStatus, number>;
  for (const id of ids) out[statusOf(store, id)]++;
  return out;
}

// ------------------------------------------------------------
// Deadline reminders
// ------------------------------------------------------------


export interface DueReminder {
  kev: KevEntry;
  item: string;
  /** Days until due (0 = today) */
  days: number;
}

/**
 * Unresolved KEV entries in the user's stack whose BOD 22-01 due date is
 * within `withinDays` (and not yet past — overdue items are already loud).
 */
export function dueReminders(
  matches: StackMatch[],
  store: RemediationStore,
  now: Date = new Date(),
  withinDays = 2,
): DueReminder[] {
  const out: DueReminder[] = [];
  const seen = new Set<string>();
  for (const m of matches) {
    for (const k of m.kev) {
      if (seen.has(k.cveID) || isResolved(store, k.cveID)) continue;
      const due = kevDueStatus(k.dueDate, now);
      if (due.days === null || due.days < 0 || due.days > withinDays) continue;
      seen.add(k.cveID);
      out.push({ kev: k, item: m.item.raw, days: due.days });
    }
  }
  return out.sort((a, b) => a.days - b.days || a.kev.cveID.localeCompare(b.kev.cveID));
}
