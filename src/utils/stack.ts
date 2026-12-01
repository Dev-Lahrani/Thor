// ============================================================
// Thor — stack watch
// Match a user-declared technology stack ("fortinet fortios", "citrix",
// "microsoft exchange") against the KEV catalog and recent NVD CVEs.
// Pure + unit-tested; persisted per browser by the page.
// ============================================================

import type { CveRecord, KevEntry } from '../types';
import { kevDueStatus } from './kev';

export interface StackItem {
  /** Original line, used as the stable key and for display */
  raw: string;
  vendor: string;
  product?: string;
}

export const STACK_STORAGE_KEY = 'thor_stack_v1';

/**
 * Upper bounds on a declared stack. Every item is matched against the whole
 * KEV catalog on each refresh; without a cap, a hostile share link or backup
 * (thousands of lines) froze the app on every page load.
 */
export const MAX_STACK_ITEMS = 200;
export const MAX_STACK_LINE = 120;

/** Lower-case and strip everything but letters/digits so "Palo Alto Networks" ≈ "paloaltonetworks". */
export function normalizeTerm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Parse one entry per line. Accepted forms:
 *   vendor                    e.g. "citrix"
 *   vendor product…           e.g. "microsoft exchange server"
 *   vendor:product / vendor/product
 * Blank lines and #comments are ignored; duplicates collapse.
 */
export function parseStack(text: string): StackItem[] {
  const out: StackItem[] = [];
  const seen = new Set<string>();
  for (const line of text.split('\n')) {
    if (out.length >= MAX_STACK_ITEMS) break;
    const raw = line.replace(/#.*$/, '').trim().replace(/\s+/g, ' ').slice(0, MAX_STACK_LINE);
    if (!raw) continue;
    const key = raw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const sep = raw.match(/^([^:/]+)[:/](.+)$/);
    if (sep) {
      out.push({ raw, vendor: sep[1].trim(), product: sep[2].trim() || undefined });
    } else {
      const [vendor, ...rest] = raw.split(' ');
      out.push({ raw, vendor, product: rest.join(' ') || undefined });
    }
  }
  return out;
}

// Normalised haystacks per KEV entry, computed once (entries are immutable
// feed objects). Matching N stack items against the catalog used to
// re-normalise every entry N times.
const kevHayCache = new WeakMap<KevEntry, { vendor: string; product: string }>();
function kevHay(k: KevEntry): { vendor: string; product: string } {
  let h = kevHayCache.get(k);
  if (!h) {
    h = { vendor: normalizeTerm(k.vendorProject), product: normalizeTerm(`${k.product} ${k.vulnerabilityName}`) };
    kevHayCache.set(k, h);
  }
  return h;
}

export function kevMatchesItem(k: KevEntry, item: StackItem): boolean {
  const v = normalizeTerm(item.vendor);
  if (!v) return false;
  const { vendor: vendorHay, product: productHay } = kevHay(k);
  // (the vendor term may also match the product: "exchange" alone, "windows")
  if (!item.product) return vendorHay.includes(v) || productHay.includes(v);
  const p = normalizeTerm(item.product);
  return vendorHay.includes(v) && productHay.includes(p);
}

const cveHayCache = new WeakMap<CveRecord, { vendors: string[]; text: string }>();
function cveHay(c: CveRecord): { vendors: string[]; text: string } {
  let h = cveHayCache.get(c);
  if (!h) {
    h = { vendors: c.vendors.map(normalizeTerm), text: normalizeTerm(`${c.title} ${c.description}`) };
    cveHayCache.set(c, h);
  }
  return h;
}

export function cveMatchesItem(c: CveRecord, item: StackItem): boolean {
  const v = normalizeTerm(item.vendor);
  if (!v) return false;
  const hay = cveHay(c);
  const vendorHit = hay.vendors.some(x => x.includes(v));
  if (!item.product) return vendorHit;
  return vendorHit && hay.text.includes(normalizeTerm(item.product));
}

export interface StackMatch {
  item: StackItem;
  /** Every KEV entry ever for this item (newest first) */
  kev: KevEntry[];
  /** KEV entries added in the last `recentDays` */
  kevRecent: KevEntry[];
  /** Open KEV entries past their remediation due date (within the recent window) */
  overdue: number;
  ransomware: number;
  /** Recent NVD CVEs (3-day window) mentioning the item */
  cves: CveRecord[];
  /** 0 (quiet) – 3 (act now); drives the row colour */
  urgency: 0 | 1 | 2 | 3;
}

export function matchStack(
  items: StackItem[],
  kevAll: KevEntry[],
  cves: CveRecord[],
  now: Date = new Date(),
  recentDays = 90,
): StackMatch[] {
  const cutoff = now.getTime() - recentDays * 86_400_000;
  return items.map(item => {
    const kev = kevAll.filter(k => kevMatchesItem(k, item));
    const kevRecent = kev.filter(k => Date.parse(k.dateAdded) >= cutoff);
    const overdue = kevRecent.filter(k => kevDueStatus(k.dueDate, now).state === 'overdue').length;
    const ransomware = kev.filter(k => k.knownRansomwareCampaignUse === 'Known').length;
    const matchedCves = cves.filter(c => cveMatchesItem(c, item));
    const critCve = matchedCves.some(c => c.severity === 'critical');
    const urgency: StackMatch['urgency'] =
      kevRecent.length > 0 && (overdue > 0 || kevRecent.some(k => k.knownRansomwareCampaignUse === 'Known'))
        ? 3
        : kevRecent.length > 0 || critCve
          ? 2
          : matchedCves.length > 0 || kev.length > 0
            ? 1
            : 0;
    return { item, kev, kevRecent, overdue, ransomware, cves: matchedCves, urgency };
  }).sort((a, b) => b.urgency - a.urgency || b.kevRecent.length - a.kevRecent.length || b.kev.length - a.kev.length);
}

export interface StackHit {
  item: StackItem;
  kev: KevEntry;
}

/**
 * Recent KEV entries matching the stack that weren't seen before — the
 * trigger for stack alerts. Returns nothing without a baseline (first visit),
 * so opening Thor for the first time doesn't fire a flood of alerts. Only the
 * recent window is considered: it's always inside the stored snapshot, so
 * "absent from the baseline" really means "newly added".
 */
export function newStackHits(matches: StackMatch[], seenKev: Set<string> | null): StackHit[] {
  if (!seenKev) return [];
  const out: StackHit[] = [];
  const emitted = new Set<string>();
  for (const m of matches) {
    for (const k of m.kevRecent) {
      if (seenKev.has(k.cveID) || emitted.has(k.cveID)) continue;
      emitted.add(k.cveID);
      out.push({ item: m.item, kev: k });
    }
  }
  return out;
}

export const STACK_ALERTS_KEY = 'thor_stack_alerts_v1';
