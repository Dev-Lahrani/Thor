import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KevEntry } from '../types';
import { dossierMarkdown, exploitSignals, nvdProducts, nvdRefs, type Dossier } from './dossier';
import { onRequestGet, packagesOf } from '@fn/api/osv.js';

describe('nvdRefs', () => {
  it('keeps http(s) only, dedupes, and puts exploits then patches first', () => {
    const refs = nvdRefs([
      { url: 'https://vendor.example/advisory', tags: ['Vendor Advisory'] },
      { url: 'javascript:alert(1)', tags: ['Exploit'] },
      { url: 'https://github.com/x/poc', tags: ['Exploit', 'Third Party Advisory'] },
      { url: 'https://github.com/x/poc', tags: ['Exploit'] },
      { url: 'https://vendor.example/patch', tags: ['Patch'] },
      { url: 'https://blog.example/post' },
      'junk',
    ]);
    expect(refs.map(r => r.url)).toEqual(['https://github.com/x/poc', 'https://vendor.example/patch', 'https://vendor.example/advisory', 'https://blog.example/post']);
    expect(refs[0].host).toBe('github.com');
  });
});

describe('nvdProducts', () => {
  it('extracts vulnerable vendor/product pairs from CPE configurations', () => {
    const conf = [{ nodes: [{ cpeMatch: [
      { vulnerable: true, criteria: 'cpe:2.3:a:apache:log4j:*:*:*:*:*:*:*:*' },
      { vulnerable: true, criteria: 'cpe:2.3:a:apache:log4j:2.0:beta9:*:*:*:*:*:*' },
      { vulnerable: false, criteria: 'cpe:2.3:o:microsoft:windows:-:*:*:*:*:*:*:*' },
      { vulnerable: true, criteria: 'cpe:2.3:h:cisco:adaptive_security_appliance:*' },
    ] }] }];
    expect(nvdProducts(conf)).toEqual(['apache log4j', 'cisco adaptive security appliance']);
    expect(nvdProducts(null)).toEqual([]);
  });
});

describe('dossier output', () => {
  const kev: KevEntry = {
    cveID: 'CVE-2021-44228', vendorProject: 'Apache', product: 'Log4j2', vulnerabilityName: 'Log4Shell', dateAdded: '2021-12-10',
    shortDescription: 'RCE', requiredAction: 'Apply updates', dueDate: '2021-12-24', knownRansomwareCampaignUse: 'Known',
  };
  const d: Dossier = {
    id: 'CVE-2021-44228',
    cve: {
      id: 'CVE-2021-44228', title: '', description: 'JNDI lookup RCE', published: '2021-12-10T10:15:00', lastModified: '', cvssScore: 10,
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H', severity: 'critical', references: [], vendors: [], cwe: 'CWE-502',
    },
    refs: nvdRefs([{ url: 'https://x.example/poc', tags: ['Exploit'] }]),
    products: ['apache log4j'],
    kev,
    epss: { epss: 0.97, percentile: 0.9999 },
    osv: [{ id: 'GHSA-jfh8-c2jp-5v3q', summary: '', packages: [{ ecosystem: 'Maven', name: 'org.apache.logging.log4j:log4j-core', fixed: ['2.15.0'] }] }],
  };
  it('summarises exploitation signals', () => {
    expect(exploitSignals(d)).toEqual([
      'Exploited in the wild (CISA KEV since 2021-12-10)',
      'Used in ransomware campaigns',
      '1 public exploit reference',
      'EPSS 97.0%: top 0.1% most likely to be exploited',
    ]);
    expect(exploitSignals({ ...d, kev: undefined, refs: [], epss: { epss: 0.01, percentile: 0.5 } })).toEqual([]);
  });
  it('renders Markdown', () => {
    const md = dossierMarkdown(d);
    expect(md).toContain('# CVE-2021-44228');
    expect(md).toContain('**CVSS 10.0** (critical)');
    expect(md).toContain('Apply updates (due 2021-12-24)');
    expect(md).toContain('- Maven org.apache.logging.log4j:log4j-core: fixed in 2.15.0');
    expect(md).toContain('[Exploit] https://x.example/poc');
  });
});

describe('/api/osv function', () => {
  afterEach(() => vi.unstubAllGlobals());
  const call = (q: string) => onRequestGet({ request: new Request(`https://t/api/osv?id=${q}`) });

  it('extracts packages and fixed versions', () => {
    expect(packagesOf({ affected: [
      { package: { ecosystem: 'PyPI', name: 'django' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '3.2.1' }] }] },
      { package: { ecosystem: 'PyPI', name: 'django' }, ranges: [{ events: [{ introduced: '4.0' }, { fixed: '4.0.2' }] }] },
      { package: {} },
    ] })).toEqual([{ ecosystem: 'PyPI', name: 'django', fixed: ['3.2.1', '4.0.2'] }]);
  });

  it('follows aliases and returns only records with package data', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      if (url.endsWith('/CVE-2021-44228')) return Response.json({ id: 'CVE-2021-44228', aliases: ['GHSA-jfh8-c2jp-5v3q', 'bad alias!'] });
      return Response.json({ id: 'GHSA-jfh8-c2jp-5v3q', summary: 'Log4Shell', affected: [{ package: { ecosystem: 'Maven', name: 'org.apache.logging.log4j:log4j-core' }, ranges: [{ events: [{ fixed: '2.15.0' }] }] }] });
    }));
    const res = await call('cve-2021-44228');
    const body = await res.json();
    expect(body.advisories).toEqual([{ id: 'GHSA-jfh8-c2jp-5v3q', summary: 'Log4Shell', packages: [{ ecosystem: 'Maven', name: 'org.apache.logging.log4j:log4j-core', fixed: ['2.15.0'] }] }]);
    expect(urls).toHaveLength(2);
    expect(urls.every(u => u.startsWith('https://api.osv.dev/v1/vulns/'))).toBe(true);
  });

  it('validates ids and handles 404 / outage', async () => {
    expect((await call('../../etc')).status).toBe(400);
    expect((await call('CVE-21-1')).status).toBe(400);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    expect(await (await call('CVE-2099-0001')).json()).toEqual({ id: 'CVE-2099-0001', advisories: [] });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    expect((await call('CVE-2099-0001')).status).toBe(502);
  });
});
