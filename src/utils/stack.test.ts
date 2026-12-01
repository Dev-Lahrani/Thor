import { describe, it, expect } from 'vitest';
import { parseStack, normalizeTerm, kevMatchesItem, cveMatchesItem, matchStack, newStackHits } from './stack';
import type { CveRecord, KevEntry } from '../types';

const kev = (p: Partial<KevEntry>): KevEntry => ({
  cveID: 'CVE-X',
  vendorProject: 'Microsoft',
  product: 'Exchange Server',
  vulnerabilityName: 'Microsoft Exchange Server RCE',
  dateAdded: '2026-06-01',
  shortDescription: '',
  requiredAction: '',
  dueDate: '2026-06-22',
  knownRansomwareCampaignUse: 'Unknown',
  ...p,
});

const cve = (p: Partial<CveRecord>): CveRecord => ({
  id: 'CVE-Y',
  title: 'CVE-Y — Fortinet',
  description: 'A heap overflow in FortiOS SSL-VPN',
  published: '2026-06-14',
  lastModified: '2026-06-14',
  cvssScore: 9.8,
  cvssVector: '',
  severity: 'critical',
  references: [],
  vendors: ['fortinet'],
  ...p,
});

describe('parseStack', () => {
  it('parses vendor, vendor+product, and separator forms; skips comments and dupes', () => {
    const items = parseStack('# our edge\ncitrix\nmicrosoft exchange server\nfortinet:fortios\nivanti/connect secure\n\nCitrix  # again\n');
    expect(items).toEqual([
      { raw: 'citrix', vendor: 'citrix', product: undefined },
      { raw: 'microsoft exchange server', vendor: 'microsoft', product: 'exchange server' },
      { raw: 'fortinet:fortios', vendor: 'fortinet', product: 'fortios' },
      { raw: 'ivanti/connect secure', vendor: 'ivanti', product: 'connect secure' },
    ]);
  });
});

describe('matching', () => {
  it('normalises spacing and punctuation', () => {
    expect(normalizeTerm('Palo Alto Networks')).toBe('paloaltonetworks');
  });

  it('matches KEV by vendor, or vendor + product', () => {
    expect(kevMatchesItem(kev({}), { raw: 'microsoft', vendor: 'microsoft' })).toBe(true);
    expect(kevMatchesItem(kev({}), { raw: 'microsoft exchange', vendor: 'microsoft', product: 'exchange' })).toBe(true);
    expect(kevMatchesItem(kev({}), { raw: 'microsoft windows', vendor: 'microsoft', product: 'windows' })).toBe(false);
  });

  it('lets a lone product name match (e.g. "exchange")', () => {
    expect(kevMatchesItem(kev({}), { raw: 'exchange', vendor: 'exchange' })).toBe(true);
  });

  it('matches CVEs by CPE vendor and product text', () => {
    expect(cveMatchesItem(cve({}), { raw: 'fortinet fortios', vendor: 'fortinet', product: 'fortios' })).toBe(true);
    expect(cveMatchesItem(cve({}), { raw: 'fortinet fortiweb', vendor: 'fortinet', product: 'fortiweb' })).toBe(false);
  });
});

describe('matchStack', () => {
  const now = new Date('2026-06-30T00:00:00Z');
  const all = [
    kev({ cveID: 'A', dateAdded: '2026-06-01', dueDate: '2026-06-22', knownRansomwareCampaignUse: 'Known' }),
    kev({ cveID: 'B', dateAdded: '2021-03-03', dueDate: '2021-04-16' }),
    kev({ cveID: 'C', vendorProject: 'Citrix', product: 'NetScaler', vulnerabilityName: 'Citrix Bleed', dateAdded: '2023-10-18' }),
  ];

  it('splits recent vs historic KEV, counts overdue/ransomware, and ranks by urgency', () => {
    const res = matchStack(
      [{ raw: 'citrix', vendor: 'citrix' }, { raw: 'microsoft', vendor: 'microsoft' }, { raw: 'fortinet', vendor: 'fortinet' }, { raw: 'acme', vendor: 'acme' }],
      all,
      [cve({})],
      now,
    );
    expect(res.map(r => r.item.raw)).toEqual(['microsoft', 'fortinet', 'citrix', 'acme']);
    const ms = res[0];
    expect(ms.kev.map(k => k.cveID)).toEqual(['A', 'B']);
    expect(ms.kevRecent.map(k => k.cveID)).toEqual(['A']);
    expect(ms.overdue).toBe(1);
    expect(ms.ransomware).toBe(1);
    expect(ms.urgency).toBe(3);
    expect(res[1]).toMatchObject({ urgency: 2 }); // critical recent CVE
    expect(res[2]).toMatchObject({ urgency: 1 }); // historic KEV only
    expect(res[3]).toMatchObject({ urgency: 0 });
  });
});

describe('newStackHits', () => {
  const now = new Date('2026-06-30T00:00:00Z');
  const all = [
    kev({ cveID: 'NEW-1', dateAdded: '2026-06-29' }),
    kev({ cveID: 'SEEN-1', dateAdded: '2026-06-20' }),
    kev({ cveID: 'OLD-1', dateAdded: '2020-01-01' }),
  ];
  const matches = matchStack(
    [{ raw: 'microsoft', vendor: 'microsoft' }, { raw: 'exchange', vendor: 'exchange' }],
    all,
    [],
    now,
  );

  it('fires nothing on a first visit', () => {
    expect(newStackHits(matches, null)).toEqual([]);
  });

  it('returns only unseen recent KEV, once each even if several items match', () => {
    const hits = newStackHits(matches, new Set(['SEEN-1']));
    expect(hits.map(h => h.kev.cveID)).toEqual(['NEW-1']);
    expect(hits[0].item.raw).toBe('microsoft');
  });
});

describe('stack size limits (DoS hardening)', () => {
  it('caps items and line length', async () => {
    const { MAX_STACK_ITEMS, MAX_STACK_LINE } = await import('./stack');
    const items = parseStack(Array.from({ length: 5000 }, (_, i) => `vendor${i}`).join('\n'));
    expect(items).toHaveLength(MAX_STACK_ITEMS);
    expect(parseStack('x'.repeat(10_000))[0].raw).toHaveLength(MAX_STACK_LINE);
  });

  it('matches a capped stack against a large catalog quickly', () => {
    const catalog = Array.from({ length: 5000 }, (_, i) => kev({ cveID: `CVE-2020-${10000 + i}`, vendorProject: `Vendor ${i}`, product: `Product ${i}` }));
    const items = parseStack(Array.from({ length: 5000 }, (_, i) => `vendor${i} product`).join('\n'));
    const t = performance.now();
    matchStack(items, catalog, []);
    matchStack(items, catalog, []);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});
