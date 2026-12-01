import { describe, it, expect } from 'vitest';
import { buildIcs, icsEscape, icsFold } from './ics';
import type { KevEntry } from '../types';

const kev = (p: Partial<KevEntry>): KevEntry => ({
  cveID: 'CVE-2026-0001',
  vendorProject: 'Citrix',
  product: 'NetScaler ADC',
  vulnerabilityName: 'Buffer Overflow; RCE, unauth',
  dateAdded: '2026-06-01',
  shortDescription: '',
  requiredAction: 'Apply mitigations per vendor instructions.',
  dueDate: '2026-06-30',
  knownRansomwareCampaignUse: 'Known',
  ...p,
});

describe('icsEscape / icsFold', () => {
  it('escapes TEXT specials', () => {
    expect(icsEscape('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
  });
  it('folds long lines at 75 octets without splitting characters', () => {
    const folded = icsFold('SUMMARY:' + 'é'.repeat(60));
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(75);
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join('')).toBe('SUMMARY:' + 'é'.repeat(60));
  });
});

describe('buildIcs', () => {
  it('emits one all-day event per CVE with an alarm, CRLF terminated', () => {
    const ics = buildIcs([{ kev: kev({}), note: 'SSVC: Act' }, { kev: kev({}) }, { kev: kev({ cveID: 'CVE-2', dueDate: '' }) }], new Date('2026-06-15T08:09:10Z'));
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.split('\r\n')[0]).toBe('BEGIN:VCALENDAR');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain('DTSTART;VALUE=DATE:20260630');
    expect(unfolded).toContain('DTEND;VALUE=DATE:20260701');
    expect(unfolded).toContain('DTSTAMP:20260615T080910Z');
    expect(unfolded).toContain('UID:cve-2026-0001-kev-due@thor');
    expect(unfolded).toContain('SUMMARY:Patch due: CVE-2026-0001 Citrix NetScaler ADC [ransomware]');
    expect(unfolded).toContain('Buffer Overflow\\; RCE\\, unauth\\nSSVC: Act');
    expect(unfolded).toContain('TRIGGER:-P1D');
  });

  it('rolls DTEND over month ends', () => {
    expect(buildIcs([{ kev: kev({ dueDate: '2026-12-31' }) }])).toContain('DTEND;VALUE=DATE:20270101');
  });
});

describe('ics injection guard', () => {
  it('never emits a raw line break inside a content line', () => {
    const evil = kev({ cveID: 'CVE-2026-0001', vendorProject: 'X\r\nBEGIN:VEVENT', requiredAction: 'a\nb' });
    const ics = buildIcs([{ kev: evil }]);
    const lines = ics.replace(/\r\n /g, '').split('\r\n');
    expect(lines.filter(l => l === 'BEGIN:VEVENT')).toHaveLength(1);
    expect(lines.every(l => !/[\r\n]/.test(l))).toBe(true);
  });
});
