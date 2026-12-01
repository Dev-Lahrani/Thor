import { describe, it, expect } from 'vitest';
import { kevPulse, pulseLevel } from './pulse';
import type { KevEntry } from '../types';

const k = (cveID: string, dateAdded: string, rw = false): KevEntry => ({
  cveID, vendorProject: 'V', product: 'P', vulnerabilityName: 'n', dateAdded, shortDescription: '',
  requiredAction: '', dueDate: '', knownRansomwareCampaignUse: rw ? 'Known' : 'Unknown',
});

// 2026-06-30 is a Tuesday
const NOW = new Date('2026-06-30T15:00:00Z');

describe('kevPulse', () => {
  it('builds Sunday-first weeks covering the window, padding the edges', () => {
    const p = kevPulse([], NOW, 10);
    expect(p.weeks.every(w => w.length === 7)).toBe(true);
    expect(p.weeks[0][0].date).toBe('2026-06-21'); // Sunday before 2026-06-21 (start)
    expect(p.weeks.at(-1)!.at(-1)!.date).toBe('2026-07-04'); // Saturday after
    expect(p.weeks.flat().filter(d => !d.pad)).toHaveLength(10);
    expect(p.longestQuiet).toBe(10);
  });

  it('counts additions, ransomware, busiest day, weekday mix and quiet runs', () => {
    const p = kevPulse(
      [k('A', '2026-06-29'), k('B', '2026-06-29', true), k('C', '2026-06-25'), k('OLD', '2025-01-01'), k('FUT', '2026-07-02')],
      NOW,
      30,
    );
    expect(p.total).toBe(3);
    expect(p.ransomware).toBe(1);
    expect(p.activeDays).toBe(2);
    expect(p.busiest?.date).toBe('2026-06-29');
    expect(p.byWeekday[1]).toBe(2); // Monday
    expect(p.byWeekday[4]).toBe(1); // Thursday
    expect(p.longestQuiet).toBe(24); // 2026-06-01 .. 2026-06-24
    expect(p.byDate.get('2026-06-29')?.map(x => x.cveID)).toEqual(['A', 'B']);
  });
});

describe('pulseLevel', () => {
  it('buckets by thresholds', () => {
    expect([0, 1, 2, 3, 9].map(c => pulseLevel(c, [1, 2, 3]))).toEqual([0, 1, 2, 3, 4]);
  });
});
