import { describe, it, expect } from 'vitest';
import { parseEpssHistory, rollEpssHistory, epssBaseline, epssMovers } from './epssHistory';

const D1 = new Date('2026-06-29T10:00:00Z');
const D2 = new Date('2026-06-30T10:00:00Z');
const s = (epss: number) => ({ epss, percentile: 0.5 });

describe('EPSS history', () => {
  it('rotates on a new day and merges within the same day', () => {
    let h = rollEpssHistory({ current: null, previous: null }, { 'CVE-2026-0001': s(0.02) }, D1);
    h = rollEpssHistory(h, { 'CVE-2026-0002': s(0.3) }, D1);
    expect(h.current?.scores).toEqual({ 'CVE-2026-0001': 0.02, 'CVE-2026-0002': 0.3 });
    expect(h.previous).toBeNull();
    h = rollEpssHistory(h, { 'CVE-2026-0001': s(0.4) }, D2);
    expect(h.previous?.date).toBe('2026-06-29');
    expect(h.current?.date).toBe('2026-06-30');
  });

  it('compares against the most recent earlier day', () => {
    const h = rollEpssHistory(rollEpssHistory({ current: null, previous: null }, { 'CVE-2026-0001': s(0.02) }, D1), { 'CVE-2026-0001': s(0.4) }, D2);
    expect(epssBaseline(h, D2)?.date).toBe('2026-06-29');
    expect(epssBaseline(h, new Date('2026-07-01T00:00:00Z'))?.date).toBe('2026-06-30');
    expect(epssBaseline({ current: null, previous: null }, D2)).toBeNull();
  });

  it('lists risers above the threshold, biggest first', () => {
    const base = { date: '2026-06-29', scores: { 'CVE-2026-0001': 0.02, 'CVE-2026-0002': 0.5, 'CVE-2026-0003': 0.1 } };
    const m = epssMovers({ 'CVE-2026-0001': s(0.4), 'CVE-2026-0002': s(0.45), 'CVE-2026-0003': s(0.16), 'CVE-2026-0004': s(0.9) }, base);
    expect(m.map(x => x.id)).toEqual(['CVE-2026-0001', 'CVE-2026-0003']);
    expect(m[0].delta).toBeCloseTo(0.38);
  });

  it('sanitises stored data', () => {
    const h = parseEpssHistory(JSON.stringify({ current: { date: '2026-06-30', scores: { 'CVE-2026-0001': 0.5, bad: 1, 'CVE-2026-0002': 7 } }, previous: { date: 'x' } }));
    expect(h.current?.scores).toEqual({ 'CVE-2026-0001': 0.5 });
    expect(h.previous).toBeNull();
    expect(parseEpssHistory('{')).toEqual({ current: null, previous: null });
  });
});
