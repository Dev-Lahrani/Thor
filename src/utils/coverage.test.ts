import { describe, it, expect } from 'vitest';
import { parseCoverage, toggleCoverage, isCovered, coverageStats } from './coverage';
import { attackFor, countTechniques } from './attack';

describe('coverage store helpers', () => {
  it('parses, dedupes and validates technique ids', () => {
    expect(parseCoverage('["T1190","T1190","T1505.003","bogus",3]')).toEqual(['T1190', 'T1505.003']);
    expect(parseCoverage('{')).toEqual([]);
    expect(parseCoverage(null)).toEqual([]);
  });
  it('toggles and inherits from parent techniques', () => {
    const c = toggleCoverage(toggleCoverage([], 'T1078'), 'T1190');
    expect(c).toEqual(['T1078', 'T1190']);
    expect(toggleCoverage(c, 'T1078')).toEqual(['T1190']);
    expect(toggleCoverage(c, 'nope')).toBe(c);
    expect(isCovered(c, 'T1078.001')).toBe(true);
    expect(isCovered(c, 'T1059')).toBe(false);
  });
});

describe('coverageStats', () => {
  it('weights coverage by how often each technique is exploited', () => {
    const counts = countTechniques([
      { id: 'A', mapping: attackFor({ cwes: ['CWE-78'] }) }, // T1190 + T1059
      { id: 'B', mapping: attackFor({ cwes: ['CWE-78'] }) },
      { id: 'C', mapping: attackFor({ cwes: ['CWE-22'] }) }, // T1190 + T1083 + T1005
    ]);
    const s = coverageStats(counts, ['T1190']);
    expect(s.seen).toBe(4);
    expect(s.coveredSeen).toBe(1);
    expect(s.weighted).toBeCloseTo(3 / 7);
    expect(s.gaps[0].technique.id).toBe('T1059');
  });
});
