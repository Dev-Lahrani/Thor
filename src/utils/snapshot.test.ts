import { describe, it, expect, beforeEach } from 'vitest';
import { diffSnapshot, parseSnapshot, saveSnapshot, sessionBaseline, _resetBaseline, SNAPSHOT_KEY, type Snapshot } from './snapshot';

const snap = (p: Partial<Snapshot>): Snapshot => ({ at: '2026-06-01T00:00:00Z', kev: [], cves: [], c2: [], ...p });

describe('parseSnapshot', () => {
  it('rejects missing or malformed data', () => {
    expect(parseSnapshot(null)).toBeNull();
    expect(parseSnapshot('{')).toBeNull();
    expect(parseSnapshot(JSON.stringify({ at: 'x', kev: [1], cves: [], c2: [] }))).toBeNull();
  });

  it('round-trips a valid snapshot', () => {
    const s = snap({ kev: ['CVE-1'], score: 42 });
    expect(parseSnapshot(JSON.stringify(s))).toEqual(s);
  });
});

describe('diffSnapshot', () => {
  it('reports nothing on a first visit', () => {
    expect(diffSnapshot(null, snap({ kev: ['A'] }))).toMatchObject({ since: null, newKev: [], scoreDelta: null });
  });

  it('lists new KEV/CVE/C2, C2 that went offline, and the score change', () => {
    const d = diffSnapshot(
      snap({ kev: ['A'], cves: ['X'], c2: ['1.1.1.1', '2.2.2.2'], score: 50 }),
      snap({ at: '2026-06-02T00:00:00Z', kev: ['A', 'B'], cves: ['X', 'Y', 'Z'], c2: ['2.2.2.2', '3.3.3.3'], score: 58 }),
    );
    expect(d).toEqual({
      since: '2026-06-01T00:00:00Z',
      newKev: ['B'],
      newCves: ['Y', 'Z'],
      newC2: ['3.3.3.3'],
      goneC2: ['1.1.1.1'],
      scoreDelta: 8,
    });
  });
});

describe('session baseline', () => {
  beforeEach(() => {
    localStorage.clear();
    _resetBaseline();
  });

  it('keeps the previous visit as the baseline even after saving the current one', () => {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snap({ kev: ['OLD'] })));
    saveSnapshot(snap({ kev: ['OLD', 'NEW'] }));
    saveSnapshot(snap({ kev: ['OLD', 'NEW', 'NEWER'] }));
    expect(sessionBaseline()?.kev).toEqual(['OLD']);
    expect(parseSnapshot(localStorage.getItem(SNAPSHOT_KEY))?.kev).toEqual(['OLD', 'NEW', 'NEWER']);
  });
});
