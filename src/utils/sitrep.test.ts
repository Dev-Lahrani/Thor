import { describe, it, expect } from 'vitest';
import { buildSitrep } from './sitrep';
import { computePressure } from './pressure';
import type { CveRecord, IocIndicator, KevEntry } from '../types';
import { parseStack, type StackMatch } from './stack';
import { buildPriorityQueue } from './ssvc';

const now = new Date('2026-06-30T12:00:00Z');
const kev = [
  { cveID: 'CVE-2026-1111', vendorProject: 'Acme', product: 'Gate|way', dateAdded: '2026-06-28', dueDate: '2026-07-02', knownRansomwareCampaignUse: 'Known' },
  { cveID: 'CVE-2025-2222', vendorProject: 'Old', product: 'Thing', dateAdded: '2025-01-01', dueDate: '2025-01-21', knownRansomwareCampaignUse: 'Unknown' },
] as KevEntry[];
const cves = [{ id: 'CVE-2026-3333', cvssScore: 9.8, vendors: ['acme'], description: 'Unauthenticated RCE', cvssVector: '' }] as CveRecord[];
const iocs = [
  { type: 'c2-ip', value: '1.2.3.4', threat: 'QakBot' },
  { type: 'c2-ip', value: '5.6.7.8', threat: 'QakBot' },
  { type: 'attacker-ip', value: '9.9.9.9', threat: 'x' },
] as IocIndicator[];

describe('buildSitrep', () => {
  const pressure = computePressure({ kev, cves, iocs, now });
  const stack = [
    { item: { raw: 'acme gateway', vendor: 'acme', product: 'gateway' }, kev: [kev[0]], kevRecent: [kev[0]], overdue: 0, ransomware: 1, cves: [], urgency: 3 },
  ] as StackMatch[];
  const md = buildSitrep({ now, pressure, kev, cves, iocs, stack, diff: { since: '2026-06-29T00:00:00Z', newKev: ['CVE-2026-1111'], newCves: [], newC2: [], goneC2: ['4.4.4.4'], scoreDelta: 5 } });

  it('leads with a timestamped title, the pressure reading and its delta', () => {
    expect(md.startsWith('# THOR SITREP — 2026-06-30 12:00 UTC')).toBe(true);
    expect(md).toContain(`**Threat pressure: ${pressure.score}/100 — ${pressure.level.toUpperCase()}** (▲5 since last brief)`);
  });

  it('puts stack exposure in the bottom line', () => {
    expect(md).toContain('**Your stack: 1 item(s) need action now** — acme gateway.');
    expect(md).toContain('| acme gateway | ACT NOW | 1 / 1 | 0 | 1 | 0 |');
  });

  it('lists only recent KEV, escapes table pipes, and flags deadlines', () => {
    expect(md).toContain('| CVE-2026-1111 | Acme Gate\\|way | 2026-07-02 | yes |');
    expect(md).not.toContain('CVE-2025-2222 |');
    expect(md).toContain('**CVE-2026-1111** Acme Gate\\|way — due in 2d (2026-07-02)');
  });

  it('groups C2 by family with defanged IPs and excludes non-C2 indicators', () => {
    expect(md).toContain('- **QakBot** (2): `1[.]2[.]3[.]4`, `5[.]6[.]7[.]8`');
    expect(md).not.toContain('9[.]9[.]9[.]9');
  });

  it('adds an SSVC Act section when given the priority queue', () => {
    const rce = { ...kev[0], vulnerabilityName: 'Acme Gateway Unauthenticated Remote Code Execution', shortDescription: '' };
    const priority = buildPriorityQueue({ kev: [rce], cves: [], epss: { 'CVE-2026-1111': { epss: 0.5, percentile: 0.99 } }, stack: parseStack('acme'), now });
    const out = buildSitrep({ now, pressure, kev, cves, iocs, priority });
    expect(out).toContain('SSVC: **1 Act**, 0 Attend across 1 open vulnerabilities.');
    expect(buildSitrep({ now, pressure, kev, cves, iocs, priority, resolved: 3 })).toContain('(3 resolved in the tracker)');
    expect(out).toContain('## SSVC: Act');
    expect(out).toContain('| CVE-2026-1111 | Acme Gate\\|way — Acme Gateway Unauthenticated Remote Code Execution | exploited, automatable, total impact, in your stack | 50.0% | 2026-07-02 |');
    expect(md).not.toContain('## SSVC: Act');
  });

  it('summarises changes since the last brief', () => {
    expect(md).toContain('Since last brief: +1 KEV, +0 CVEs, +0 / -1 C2.');
  });
});

describe('md (Markdown neutralisation)', () => {
  it('makes links, HTML, tables and mentions inert', async () => {
    const { md } = await import('./sitrep');
    expect(md('[Patch now](https://evil.example)')).toBe('\\[Patch now\\]\\(https://evil.example\\)');
    expect(md('<img src=x onerror=alert(1)>')).toBe('\\<img src=x onerror=alert\\(1\\)\\>');
    expect(md('a|b\nc')).toBe('a\\|b c');
    expect(md('ping @channel now')).toBe('ping @​channel now');
    expect(md('`code` *bold* _it_')).toBe('\\`code\\` \\*bold\\* \\_it\\_');
  });

  it('escapes hostile vendor names inside the report', () => {
    const evilKev = [{ ...kev[0], vendorProject: '[Click](https://evil.example)', product: '<script>' }] as KevEntry[];
    const out = buildSitrep({ now, pressure: computePressure({ kev: evilKev, cves: [], iocs: [], now }), kev: evilKev, cves: [], iocs: [] });
    expect(out).not.toContain('](https://evil.example)');
    expect(out).not.toContain('<script>');
  });
});
