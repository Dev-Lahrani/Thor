// ============================================================
// Thor — Threat Pressure Index
// A single 0–100 reading of how hot the landscape is right now, built from
// transparent, saturating factors so every point can be explained.
// ============================================================

import type { CveRecord, IocIndicator, KevEntry } from '../types';

export type PressureLevel = 'low' | 'guarded' | 'elevated' | 'high' | 'severe';

export interface PressureFactor {
  key: string;
  label: string;
  /** Raw observed count */
  value: number;
  /** Points contributed (0..max) */
  points: number;
  max: number;
  /** One-line explanation of what is counted */
  hint: string;
}

export interface PressureReading {
  score: number; // 0–100, integer
  level: PressureLevel;
  factors: PressureFactor[];
}

const DAY = 86_400_000;

/** Diminishing returns: the first few events matter most, then it saturates. */
export function saturate(n: number, max: number, k: number): number {
  if (n <= 0) return 0;
  return max * (1 - Math.exp(-n / k));
}

export function pressureLevel(score: number): PressureLevel {
  if (score >= 80) return 'severe';
  if (score >= 60) return 'high';
  if (score >= 40) return 'elevated';
  if (score >= 20) return 'guarded';
  return 'low';
}

/** CVSS v3 network-reachable, no privileges, no user interaction. */
export function isWormable(c: CveRecord): boolean {
  const v = c.cvssVector || '';
  return /AV:N/.test(v) && /PR:N/.test(v) && /UI:N/.test(v);
}

export function computePressure(input: {
  kev: KevEntry[];
  cves: CveRecord[];
  iocs: IocIndicator[];
  now?: Date;
}): PressureReading {
  const now = (input.now ?? new Date()).getTime();
  const within = (d: string, days: number) => now - Date.parse(d) <= days * DAY;

  const kev7 = input.kev.filter(k => within(k.dateAdded, 7)).length;
  const rw30 = input.kev.filter(k => k.knownRansomwareCampaignUse === 'Known' && within(k.dateAdded, 30)).length;
  const crit = input.cves.filter(c => c.cvssScore >= 9).length;
  const wormable = input.cves.filter(c => c.cvssScore >= 7 && isWormable(c)).length;
  const c2 = input.iocs.filter(i => i.type === 'c2-ip').length;

  const f = (key: string, label: string, value: number, max: number, k: number, hint: string): PressureFactor => ({
    key, label, value, max, hint, points: saturate(value, max, k),
  });

  const factors = [
    f('kev7', 'New exploited vulns · 7d', kev7, 30, 6, 'CISA KEV additions in the last 7 days'),
    f('rw30', 'Ransomware-linked KEV · 30d', rw30, 20, 3, 'KEV entries added in 30 days with known ransomware use'),
    f('crit', 'Critical CVEs · 3d', crit, 20, 15, 'NVD CVEs scored CVSS 9.0+ in the 3-day window'),
    f('worm', 'Remote, no-auth, no-click', wormable, 15, 10, 'CVSS 7+ CVEs that are AV:N / PR:N / UI:N'),
    f('c2', 'Active botnet C2', c2, 15, 20, 'Feodo Tracker command-and-control servers online'),
  ];

  const score = Math.round(Math.min(100, factors.reduce((s, x) => s + x.points, 0)));
  return { score, level: pressureLevel(score), factors };
}
