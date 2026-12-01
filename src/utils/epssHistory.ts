// ============================================================
// Thor — EPSS movers
// EPSS is re-scored daily. A CVE whose exploitation probability jumps is
// often an early signal (new public exploit, scanning) before it lands in
// KEV. Thor keeps one prior day of scores per browser and surfaces the jumps.
// ============================================================

import type { EpssScore } from './ssvc';

export const EPSS_HISTORY_KEY = 'thor_epss_hist_v1';

export interface EpssDay {
  /** YYYY-MM-DD (UTC) the scores were observed */
  date: string;
  scores: Record<string, number>;
}

export interface EpssHistory {
  current: EpssDay | null;
  previous: EpssDay | null;
}

const MAX_IDS = 3000;

function cleanDay(v: unknown): EpssDay | null {
  const d = v as Partial<EpssDay> | null;
  if (!d || typeof d.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !d.scores || typeof d.scores !== 'object') return null;
  const scores: Record<string, number> = {};
  for (const [id, n] of Object.entries(d.scores).slice(0, MAX_IDS)) {
    if (/^CVE-\d{4}-\d{4,}$/.test(id) && typeof n === 'number' && n >= 0 && n <= 1) scores[id] = n;
  }
  return { date: d.date, scores };
}

export function parseEpssHistory(raw: string | null): EpssHistory {
  if (!raw) return { current: null, previous: null };
  try {
    const v = JSON.parse(raw) as Partial<EpssHistory>;
    return { current: cleanDay(v?.current), previous: cleanDay(v?.previous) };
  } catch {
    return { current: null, previous: null };
  }
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Record today's scores: a new day rotates current → previous; the same day merges. */
export function rollEpssHistory(h: EpssHistory, epss: Record<string, EpssScore>, now: Date = new Date()): EpssHistory {
  const today = day(now);
  const scores: Record<string, number> = {};
  for (const [id, s] of Object.entries(epss)) scores[id] = +s.epss.toFixed(5);
  if (h.current && h.current.date === today) {
    return { current: { date: today, scores: { ...h.current.scores, ...scores } }, previous: h.previous };
  }
  return { current: { date: today, scores }, previous: h.current };
}

/** What to compare today's scores against: the most recent *earlier* day. */
export function epssBaseline(h: EpssHistory, now: Date = new Date()): EpssDay | null {
  const today = day(now);
  if (h.current && h.current.date !== today) return h.current;
  return h.previous;
}

export interface EpssMove {
  id: string;
  from: number;
  to: number;
  delta: number;
}

/** CVEs whose EPSS rose by at least `min` (absolute probability) since the baseline. */
export function epssMovers(epss: Record<string, EpssScore>, baseline: EpssDay | null, min = 0.05): EpssMove[] {
  if (!baseline) return [];
  const out: EpssMove[] = [];
  for (const [id, s] of Object.entries(epss)) {
    const from = baseline.scores[id];
    if (from === undefined) continue;
    const delta = s.epss - from;
    if (delta >= min) out.push({ id, from, to: s.epss, delta });
  }
  return out.sort((a, b) => b.delta - a.delta);
}
