// ============================================================
// Thor — KEV pulse
// A year of CISA KEV additions as a week × weekday grid (GitHub-style
// calendar heatmap), plus the rhythm stats behind it.
// All dates are UTC calendar days, matching KEV's dateAdded.
// ============================================================

import type { KevEntry } from '../types';

const DAY = 86_400_000;

export interface PulseDay {
  /** YYYY-MM-DD (UTC) */
  date: string;
  count: number;
  ransomware: number;
  /** Outside the requested window (padding at the grid edges) */
  pad: boolean;
}

export interface KevPulse {
  /** Columns of 7 days, Sunday first; oldest week first */
  weeks: PulseDay[][];
  total: number;
  ransomware: number;
  activeDays: number;
  busiest: PulseDay | null;
  /** Longest run of consecutive days with no additions */
  longestQuiet: number;
  /** Additions per weekday, Sunday first */
  byWeekday: number[];
  /** Upper bound of each intensity level 1–4 (level 0 = none) */
  thresholds: [number, number, number];
  byDate: Map<string, KevEntry[]>;
}

function utcDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export function kevPulse(kevAll: KevEntry[], now: Date = new Date(), days = 365): KevPulse {
  const end = utcDay(now);
  const start = end - (days - 1) * DAY;
  const byDate = new Map<string, KevEntry[]>();
  for (const k of kevAll) {
    const t = Date.parse(k.dateAdded.slice(0, 10));
    if (Number.isNaN(t) || t < start || t > end) continue;
    const key = iso(t);
    const list = byDate.get(key);
    if (list) list.push(k);
    else byDate.set(key, [k]);
  }

  const gridStart = start - new Date(start).getUTCDay() * DAY; // back to Sunday
  const gridEnd = end + (6 - new Date(end).getUTCDay()) * DAY; // forward to Saturday
  const weeks: PulseDay[][] = [];
  const byWeekday = [0, 0, 0, 0, 0, 0, 0];
  let total = 0, ransomware = 0, activeDays = 0, quiet = 0, longestQuiet = 0;
  let busiest: PulseDay | null = null;
  const counts: number[] = [];

  for (let t = gridStart; t <= gridEnd; t += DAY) {
    const date = iso(t);
    const pad = t < start || t > end;
    const list = pad ? [] : byDate.get(date) ?? [];
    const day: PulseDay = {
      date,
      count: list.length,
      ransomware: list.filter(k => k.knownRansomwareCampaignUse === 'Known').length,
      pad,
    };
    if (!pad) {
      total += day.count;
      ransomware += day.ransomware;
      byWeekday[new Date(t).getUTCDay()] += day.count;
      if (day.count) {
        activeDays++;
        counts.push(day.count);
        quiet = 0;
        if (!busiest || day.count > busiest.count) busiest = day;
      } else {
        quiet++;
        longestQuiet = Math.max(longestQuiet, quiet);
      }
    }
    if (new Date(t).getUTCDay() === 0) weeks.push([]);
    weeks[weeks.length - 1].push(day);
  }

  // Quantile thresholds over active days so one 20-CVE day doesn't wash out the rest
  counts.sort((a, b) => a - b);
  const q = (p: number) => counts.length ? counts[Math.min(counts.length - 1, Math.floor(p * counts.length))] : 1;
  const thresholds: [number, number, number] = [q(0.5), q(0.75), q(0.9)];

  return { weeks, total, ransomware, activeDays, busiest, longestQuiet, byWeekday, thresholds, byDate };
}

/** Intensity level 0–4 for a day count. */
export function pulseLevel(count: number, [t1, t2, t3]: [number, number, number]): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count <= t1) return 1;
  if (count <= t2) return 2;
  if (count <= t3) return 3;
  return 4;
}
