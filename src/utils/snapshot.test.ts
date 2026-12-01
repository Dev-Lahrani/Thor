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

  const store = (current: Snapshot, previous?: Snapshot) => JSON.stringify({ current, previous });
  const NOW = Date.parse('2026-06-02T12:00:00Z');

  it('is null on a first visit', () => {
    expect(sessionBaseline(NOW)).toBeNull();
  });

  it('uses the last snapshot when it is from an earlier visit', () => {
    localStorage.setItem(SNAPSHOT_KEY, store(snap({ at: '2026-06-02T10:00:00Z', kev: ['OLD'] })));
    expect(sessionBaseline(NOW)?.kev).toEqual(['OLD']);
  });

  it('falls back to the previous visit when the last snapshot is only minutes old (a reload)', () => {
    localStorage.setItem(
      SNAPSHOT_KEY,
      store(snap({ at: '2026-06-02T11:55:00Z', kev: ['RELOAD'] }), snap({ at: '2026-06-01T09:00:00Z', kev: ['VISIT'] })),
    );
    expect(sessionBaseline(NOW)?.kev).toEqual(['VISIT']);
  });

  it('keeps the baseline fixed for the session while saving the current visit', () => {
    localStorage.setItem(SNAPSHOT_KEY, store(snap({ at: '2026-06-01T00:00:00Z', kev: ['OLD'] })));
    sessionBaseline(NOW);
    saveSnapshot(snap({ at: '2026-06-02T12:00:00Z', kev: ['OLD', 'NEW'] }));
    saveSnapshot(snap({ at: '2026-06-02T12:05:00Z', kev: ['OLD', 'NEW', 'NEWER'] }));
    expect(sessionBaseline()?.kev).toEqual(['OLD']);
    const saved = JSON.parse(localStorage.getItem(SNAPSHOT_KEY)!);
    expect(saved.current.kev).toEqual(['OLD', 'NEW', 'NEWER']);
    expect(saved.previous.kev).toEqual(['OLD']);
  });

  it('ignores corrupt storage', () => {
    localStorage.setItem(SNAPSHOT_KEY, '{"current": 5}');
    expect(sessionBaseline(NOW)).toBeNull();
  });
});
