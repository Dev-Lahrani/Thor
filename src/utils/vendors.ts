// ============================================================
// Thor — vendor scorecards
// The KEV catalog seen per vendor: how often their products are actively
// exploited, whether that's accelerating, how much of it feeds ransomware,
// and which products carry it. Pure; the page renders it.
// ============================================================

import type { KevEntry } from '../types';
import { kevMatchesItem, type StackItem } from './stack';

const DAY = 86_400_000;

export interface VendorScore {
  vendor: string;
  total: number;
  last365: number;
  last90: number;
  prev90: number;
  /** last90 - prev90 */
  trend: number;
  ransomware: number;
  /** Additions per month, oldest first, `months` long; last element = current month */
  monthly: number[];
  lastAdded: string;
  products: Array<{ product: string; count: number }>;
  /** Newest first */
  entries: KevEntry[];
  inStack: boolean;
}

/** Vendor names vary in KEV ("Microsoft", "Microsoft Corporation"); fold the obvious variants. */
export function vendorKey(name: string): string {
  return name
    .trim()
    .replace(/,?\s+(inc|corp|corporation|ltd|llc|co|gmbh|s\.a|plc)\.?$/i, '')
    .replace(/\s+/g, ' ');
}

export function vendorScorecards(
  kevAll: KevEntry[],
  now: Date = new Date(),
  stack: StackItem[] = [],
  months = 24,
): VendorScore[] {
  const t = now.getTime();
  const curMonth = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const by = new Map<string, KevEntry[]>();
  for (const k of kevAll) {
    const key = vendorKey(k.vendorProject);
    const list = by.get(key);
    if (list) list.push(k);
    else by.set(key, [k]);
  }

  const out: VendorScore[] = [];
  for (const [vendor, list] of by) {
    const entries = [...list].sort((a, b) => b.dateAdded.localeCompare(a.dateAdded));
    const monthly = new Array<number>(months).fill(0);
    let last365 = 0, last90 = 0, prev90 = 0, ransomware = 0;
    const products = new Map<string, number>();
    for (const k of entries) {
      const d = Date.parse(k.dateAdded);
      const age = (t - d) / DAY;
      if (age >= 0 && age < 365) last365++;
      if (age >= 0 && age < 90) last90++;
      else if (age >= 90 && age < 180) prev90++;
      if (k.knownRansomwareCampaignUse === 'Known') ransomware++;
      const dt = new Date(d);
      const idx = months - 1 - (curMonth - (dt.getUTCFullYear() * 12 + dt.getUTCMonth()));
      if (idx >= 0 && idx < months) monthly[idx]++;
      products.set(k.product, (products.get(k.product) ?? 0) + 1);
    }
    out.push({
      vendor,
      total: entries.length,
      last365,
      last90,
      prev90,
      trend: last90 - prev90,
      ransomware,
      monthly,
      lastAdded: entries[0]?.dateAdded ?? '',
      products: [...products.entries()].map(([product, count]) => ({ product, count })).sort((a, b) => b.count - a.count || a.product.localeCompare(b.product)),
      entries,
      inStack: stack.some(item => entries.some(k => kevMatchesItem(k, item))),
    });
  }
  return out.sort((a, b) => b.last365 - a.last365 || b.total - a.total || a.vendor.localeCompare(b.vendor));
}

/** Points for an inline SVG sparkline (width × height box). */
export function sparklinePoints(values: number[], width: number, height: number): string {
  if (!values.length) return '';
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  return values.map((v, i) => `${+(i * step).toFixed(1)},${+(height - (v / max) * height).toFixed(1)}`).join(' ');
}
