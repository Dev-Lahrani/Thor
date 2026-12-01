import { describe, it, expect } from 'vitest';
import { computePressure, pressureLevel, saturate, isWormable } from './pressure';
import type { CveRecord, IocIndicator, KevEntry } from '../types';

const now = new Date('2026-06-30T00:00:00Z');

describe('saturate', () => {
  it('is 0 for nothing and approaches but never exceeds max', () => {
    expect(saturate(0, 30, 6)).toBe(0);
    expect(saturate(6, 30, 6)).toBeCloseTo(30 * (1 - Math.exp(-1)));
    expect(saturate(10_000, 30, 6)).toBeLessThanOrEqual(30);
  });
});

describe('pressureLevel', () => {
  it('maps score bands', () => {
    expect([0, 19, 20, 39, 40, 59, 60, 79, 80, 100].map(pressureLevel)).toEqual([
      'low', 'low', 'guarded', 'guarded', 'elevated', 'elevated', 'high', 'high', 'severe', 'severe',
    ]);
  });
});

describe('isWormable', () => {
  it('requires network vector, no privileges and no interaction', () => {
    expect(isWormable({ cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' } as CveRecord)).toBe(true);
    expect(isWormable({ cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H' } as CveRecord)).toBe(false);
    expect(isWormable({ cvssVector: '' } as CveRecord)).toBe(false);
  });
});

describe('computePressure', () => {
  it('is zero on an empty landscape', () => {
    const r = computePressure({ kev: [], cves: [], iocs: [], now });
    expect(r.score).toBe(0);
    expect(r.level).toBe('low');
    expect(r.factors).toHaveLength(5);
  });

  it('counts only recent KEV and ransomware entries, and stays within 0–100', () => {
    const kev = [
      { dateAdded: '2026-06-28', knownRansomwareCampaignUse: 'Known' },
      { dateAdded: '2026-06-10', knownRansomwareCampaignUse: 'Known' },
      { dateAdded: '2025-01-01', knownRansomwareCampaignUse: 'Known' },
    ] as KevEntry[];
    const cves = Array.from({ length: 200 }, () => ({ cvssScore: 9.8, cvssVector: 'AV:N/PR:N/UI:N' })) as CveRecord[];
    const iocs = Array.from({ length: 500 }, () => ({ type: 'c2-ip' })) as IocIndicator[];
    const r = computePressure({ kev, cves, iocs, now });
    const byKey = Object.fromEntries(r.factors.map(f => [f.key, f.value]));
    expect(byKey).toEqual({ kev7: 1, rw30: 2, crit: 200, worm: 200, c2: 500 });
    expect(r.score).toBeGreaterThan(50);
    expect(r.score).toBeLessThanOrEqual(100);
  });
});
