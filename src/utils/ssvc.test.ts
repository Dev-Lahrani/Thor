import { describe, it, expect } from 'vitest';
import {
  ssvcDecide,
  vectorSignals,
  textSignals,
  assessVulnerability,
  buildPriorityQueue,
  countDecisions,
} from './ssvc';
import { parseStack } from './stack';
import type { CveRecord, KevEntry } from '../types';

const NOW = new Date('2026-06-30T12:00:00Z');

const kev = (p: Partial<KevEntry>): KevEntry => ({
  cveID: 'CVE-2026-0001',
  vendorProject: 'Citrix',
  product: 'NetScaler ADC',
  vulnerabilityName: 'Citrix NetScaler ADC Unauthenticated Remote Code Execution',
  dateAdded: '2026-06-01',
  shortDescription: 'Allows an unauthenticated remote attacker to execute arbitrary code.',
  requiredAction: '',
  dueDate: '2026-06-22',
  knownRansomwareCampaignUse: 'Known',
  ...p,
});

const cve = (p: Partial<CveRecord>): CveRecord => ({
  id: 'CVE-2026-0002',
  title: '',
  description: 'A stored XSS in the admin panel.',
  published: '2026-06-29',
  lastModified: '2026-06-29',
  cvssScore: 5.4,
  cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N',
  severity: 'medium',
  references: [],
  vendors: ['acme'],
  ...p,
});

describe('ssvcDecide', () => {
  it('follows the CISA tree corners', () => {
    expect(ssvcDecide({ exploitation: 'active', automatable: true, impact: 'total', mission: 'high' })).toBe('act');
    expect(ssvcDecide({ exploitation: 'active', automatable: true, impact: 'total', mission: 'low' })).toBe('attend');
    expect(ssvcDecide({ exploitation: 'active', automatable: false, impact: 'partial', mission: 'low' })).toBe('track');
    expect(ssvcDecide({ exploitation: 'none', automatable: false, impact: 'total', mission: 'high' })).toBe('track*');
    expect(ssvcDecide({ exploitation: 'none', automatable: false, impact: 'partial', mission: 'high' })).toBe('track');
    expect(ssvcDecide({ exploitation: 'poc', automatable: false, impact: 'total', mission: 'medium' })).toBe('track*');
  });
});

describe('vectorSignals', () => {
  it('reads v3.1, v4.0 and v2 vectors', () => {
    expect(vectorSignals('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H')).toEqual({ automatable: true, total: true });
    expect(vectorSignals('CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H')).toEqual({ automatable: false, total: true });
    expect(vectorSignals('CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N')).toEqual({ automatable: true, total: true });
    expect(vectorSignals('CVSS:4.0/AV:N/AC:L/AT:P/PR:N/UI:N/VC:H/VI:L/VA:N/SC:N/SI:N/SA:N')).toEqual({ automatable: false, total: false });
    expect(vectorSignals('AV:N/AC:L/Au:N/C:C/I:C/A:C')).toEqual({ automatable: true, total: true });
    expect(vectorSignals('')).toBeNull();
  });
});

describe('textSignals', () => {
  it('infers from wording, and user interaction cancels automatable', () => {
    expect(textSignals('unauthenticated remote code execution')).toEqual({ automatable: true, total: true });
    expect(textSignals('unauthenticated attacker who convinces a user to open a crafted file')).toEqual({ automatable: false, total: false });
    expect(textSignals('information disclosure')).toEqual({ automatable: false, total: false });
  });
});

describe('assessVulnerability', () => {
  it('KEV + RCE + in stack => Act, with evidence', () => {
    const a = assessVulnerability({ id: 'CVE-2026-0001', kev: kev({}), stack: parseStack('citrix'), now: NOW });
    expect(a.decision).toBe('act');
    expect(a.inferred).toBe(true);
    expect(a.stackHits).toEqual(['citrix']);
    expect(a.why.exploitation).toMatch(/ransomware/);
    expect(a.due?.state).toBe('overdue');
  });

  it('not in a declared stack lowers mission', () => {
    const a = assessVulnerability({ id: 'CVE-2026-0001', kev: kev({}), stack: parseStack('fortinet'), now: NOW });
    expect(a.inputs.mission).toBe('low');
    expect(a.decision).toBe('attend');
  });

  it('EPSS above threshold counts as PoC; vector beats text', () => {
    const a = assessVulnerability({ id: 'CVE-2026-0002', cve: cve({}), epss: { epss: 0.42, percentile: 0.99 }, stack: null, now: NOW });
    expect(a.inputs.exploitation).toBe('poc');
    expect(a.inputs.mission).toBe('medium');
    expect(a.inferred).toBe(false);
    expect(a.decision).toBe('track');
  });
});

describe('buildPriorityQueue', () => {
  it('merges KEV + NVD by id and ranks by decision', () => {
    const q = buildPriorityQueue({
      kev: [kev({})],
      cves: [cve({}), cve({ id: 'CVE-2026-0001', cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H', cvssScore: 9.8 })],
      epss: {},
      stack: null,
      now: NOW,
    });
    expect(q.map(x => x.id)).toEqual(['CVE-2026-0001', 'CVE-2026-0002']);
    expect(q[0].kev && q[0].cve).toBeTruthy();
    expect(q[0].inferred).toBe(false);
    expect(countDecisions(q)).toEqual({ act: 1, attend: 0, 'track*': 0, track: 1 });
  });
});
