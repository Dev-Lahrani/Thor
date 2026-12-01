// ============================================================
// Thor — detection coverage vs. live exploitation
// The analyst marks which ATT&CK techniques their detections cover; Thor
// weighs that against what recent KEV exploitation actually hands attackers
// and points at the gaps that matter most.
// ============================================================

import type { TechniqueCount } from './attack';

export const COVERAGE_KEY = 'thor_coverage_v1';

const TECH_RE = /^T\d{4}(\.\d{3})?$/;

export function parseCoverage(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    // ATT&CK Enterprise has < 1,000 (sub-)techniques; anything beyond is junk
    return Array.isArray(v) ? [...new Set(v.slice(0, 2000).filter((x): x is string => typeof x === 'string' && TECH_RE.test(x)))].sort() : [];
  } catch {
    return [];
  }
}

export function toggleCoverage(covered: string[], id: string): string[] {
  if (!TECH_RE.test(id)) return covered;
  return covered.includes(id) ? covered.filter(x => x !== id) : [...covered, id].sort();
}

/** A sub-technique is covered by itself or by its parent (T1078.001 by T1078). */
export function isCovered(covered: string[], id: string): boolean {
  return covered.includes(id) || covered.includes(id.split('.')[0]);
}

export interface CoverageStats {
  /** Techniques observed in the window */
  seen: number;
  coveredSeen: number;
  /** Share of observed technique *occurrences* that are covered (0–1) */
  weighted: number;
  /** Uncovered techniques, most exploited first */
  gaps: TechniqueCount[];
}

export function coverageStats(counts: TechniqueCount[], covered: string[]): CoverageStats {
  let total = 0, hit = 0, coveredSeen = 0;
  const gaps: TechniqueCount[] = [];
  for (const c of counts) {
    total += c.count;
    if (isCovered(covered, c.technique.id)) {
      hit += c.count;
      coveredSeen++;
    } else {
      gaps.push(c);
    }
  }
  return { seen: counts.length, coveredSeen, weighted: total ? hit / total : 0, gaps };
}
