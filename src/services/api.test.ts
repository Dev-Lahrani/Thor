import { describe, it, expect } from 'vitest';
import { cvssToSeverity, normalizeNvdCve as normalizeNvdCveForTest } from './api.test-helpers';
import type { NvdCveItem } from '../types';

describe('cvssToSeverity', () => {
  it('maps CVSS bands to severity levels', () => {
    expect(cvssToSeverity(0.1)).toBe('low');
    expect(cvssToSeverity(3.9)).toBe('low');
    expect(cvssToSeverity(4.0)).toBe('medium');
    expect(cvssToSeverity(6.9)).toBe('medium');
    expect(cvssToSeverity(7.0)).toBe('high');
    expect(cvssToSeverity(8.9)).toBe('high');
    expect(cvssToSeverity(9.0)).toBe('critical');
    expect(cvssToSeverity(10)).toBe('critical');
  });
});

describe('normalizeNvdCve', () => {
  const baseItem: NvdCveItem = {
    cve: {
      id: 'CVE-2026-1234',
      sourceIdentifier: 'nvd@nist.gov',
      published: '2026-09-10T00:00:00.000',
      lastModified: '2026-09-11T00:00:00.000',
      descriptions: [
        { lang: 'fr', value: 'Ignore me' },
        { lang: 'en', value: 'A test vulnerability affecting widgets.' },
      ],
      metrics: {
        cvssMetricV31: [
          {
            cvssData: {
              baseScore: 9.8,
              baseSeverity: 'CRITICAL',
              vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
              attackVector: 'NETWORK',
            },
          },
        ],
      },
      references: [{ url: 'https://example.com/advisory' }],
      weaknesses: [{ description: [{ value: 'CWE-79' }] }],
      configurations: [
        {
          nodes: [
            {
              cpeMatch: [{ criteria: 'cpe:2.3:a:vendor:product:1.0:*:*:*:*:*:*:*' }],
            },
          ],
        },
      ],
    },
  };

  it('extracts score, vector, severity, and attack vector from v3.1 metrics', () => {
    const rec = normalizeNvdCveForTest(baseItem);
    expect(rec).not.toBeNull();
    expect(rec!.cvssScore).toBe(9.8);
    expect(rec!.severity).toBe('critical');
    expect(rec!.cvssVector).toContain('CVSS:3.1');
    expect(rec!.attackVector).toBe('NETWORK');
  });

  it('prefers the English description', () => {
    const rec = normalizeNvdCveForTest(baseItem);
    expect(rec!.description).toBe('A test vulnerability affecting widgets.');
  });

  it('extracts vendors from CPE criteria', () => {
    const rec = normalizeNvdCveForTest(baseItem);
    expect(rec!.vendors).toContain('vendor');
  });

  it('builds a title from the CVE id and vendor', () => {
    const rec = normalizeNvdCveForTest(baseItem);
    expect(rec!.title).toContain('CVE-2026-1234');
  });

  it('carries the CWE id', () => {
    const rec = normalizeNvdCveForTest(baseItem);
    expect(rec!.cwe).toBe('CWE-79');
  });

  it('falls back to v2 metrics when v3 is absent', () => {
    const item: NvdCveItem = {
      cve: {
        ...baseItem.cve,
        metrics: {
          cvssMetricV2: [
            {
              cvssData: { baseScore: 5.0, vectorString: 'AV:N/AC:L/Au:N/C:P/I:N/A:N' },
              baseSeverity: 'MEDIUM',
            },
          ],
        },
      },
    };
    const rec = normalizeNvdCveForTest(item);
    expect(rec!.cvssScore).toBe(5.0);
    expect(rec!.severity).toBe('medium');
  });

  it('returns null when no CVSS data exists at all', () => {
    const item: NvdCveItem = { cve: { ...baseItem.cve, metrics: {} } };
    expect(normalizeNvdCveForTest(item)).toBeNull();
  });
});

import { vi, beforeEach, afterEach } from 'vitest';
import { scatterCoordinates, clearFeedCache, fetchBreaches, fetchC2Ips, fetchEpss, parseEpssResponse, normalizeKevCwes, fetchKevCatalog, fetchAttackerIps, fetchPhishingUrls, normalizeNvdCve, cleanGeoEntry } from './api';

describe('scatterCoordinates', () => {
  it('is deterministic and within bounds', () => {
    const a = scatterCoordinates('CVE-2026-1234');
    expect(scatterCoordinates('CVE-2026-1234')).toEqual(a);
    expect(a[0]).toBeGreaterThanOrEqual(-170);
    expect(a[0]).toBeLessThan(170);
    expect(a[1]).toBeGreaterThanOrEqual(-60);
    expect(a[1]).toBeLessThan(60);
  });

  it('spreads latitude across IDs (regression: all KEVs shared one latitude)', () => {
    const lats = new Set(
      Array.from({ length: 50 }, (_, i) => scatterCoordinates(`CVE-2025-${1000 + i}`)[1])
    );
    expect(lats.size).toBeGreaterThan(10);
  });
});

describe('feed failure handling', () => {
  beforeEach(() => clearFeedCache());
  afterEach(() => vi.unstubAllGlobals());

  it('rejects (not []) when HIBP is down, and does not cache the failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchBreaches()).rejects.toThrow();

    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => [{ Name: 'X', Title: 'X', Domain: '', BreachDate: '2026-01-01', AddedDate: '2026-01-02', PwnCount: 1, Description: null, DataClasses: [] }],
    });
    const rows = await fetchBreaches();
    expect(rows).toHaveLength(1);
    expect(rows[0].description).toBe('');
  });

  it('rejects when every Feodo path fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('net')));
    await expect(fetchC2Ips()).rejects.toThrow();
  });

  it('de-duplicates concurrent requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
    vi.stubGlobal('fetch', fetchMock);
    await Promise.all([fetchBreaches(), fetchBreaches()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('cisaExploitPoc', () => {
  it('is driven by cisaExploitAdd, not sourceIdentifier', () => {
    const item: NvdCveItem = {
      cve: {
        id: 'CVE-2026-0001', sourceIdentifier: 'nvd@nist.gov', cisaExploitAdd: '2026-01-01',
        published: '', lastModified: '', descriptions: [],
        metrics: { cvssMetricV31: [{ cvssData: { baseScore: 5, baseSeverity: 'MEDIUM', vectorString: 'v' } }] },
      },
    };
    expect(normalizeNvdCveForTest(item)!.cisaExploitPoc).toBe(true);
  });
});

describe('feed timeouts', () => {
  beforeEach(() => {
    clearFeedCache();
  });

  it('passes an abort signal so a stalled feed cannot hang forever', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
    vi.stubGlobal('fetch', fetchMock);
    await fetchBreaches();
    const init = fetchMock.mock.calls[0][1] as RequestInit | undefined;
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('recentKev', () => {
  it('keeps only entries added within the last 180 days', async () => {
    const { recentKev } = await import('./api');
    const now = Date.parse('2026-06-30T00:00:00Z');
    const mk = (cveID: string, dateAdded: string) => ({ cveID, dateAdded }) as import('../types').KevEntry;
    const out = recentKev([mk('NEW', '2026-06-01'), mk('EDGE', '2026-01-02'), mk('OLD', '2021-12-10')], now);
    expect(out.map(k => k.cveID)).toEqual(['NEW', 'EDGE']);
  });
});

describe('EPSS', () => {
  beforeEach(() => clearFeedCache());
  afterEach(() => vi.unstubAllGlobals());

  it('parses scores and skips malformed rows', () => {
    expect(
      parseEpssResponse({ data: [{ cve: 'cve-2024-3400', epss: '0.93', percentile: '0.99' }, { cve: 'CVE-1', epss: 'x', percentile: '1' }] }),
    ).toEqual({ 'CVE-2024-3400': { epss: 0.93, percentile: 0.99 } });
    expect(parseEpssResponse(null)).toEqual({});
  });

  it('caches answers (including misses) and batches ids', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ cve: 'CVE-2024-3400', epss: '0.5', percentile: '0.9' }] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const first = await fetchEpss(['CVE-2024-3400', 'cve-2024-9999', 'CVE-2024-3400']);
    expect(first).toEqual({ 'CVE-2024-3400': { epss: 0.5, percentile: 0.9 } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('cve=CVE-2024-3400,CVE-2024-9999');
    await fetchEpss(['CVE-2024-3400', 'CVE-2024-9999']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('is best-effort when the API fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('net')));
    await expect(fetchEpss(['CVE-2024-1'])).resolves.toEqual({});
  });
});

describe('normalizeKevCwes', () => {
  it('accepts the live string form and the legacy object form', () => {
    expect(normalizeKevCwes(['CWE-20', 'CWE-78'])).toEqual(['CWE-20', 'CWE-78']);
    expect(normalizeKevCwes([{ cweID: 'CWE-22' }, { cweID: 5 }, 'NVD-CWE-noinfo'])).toEqual(['CWE-22']);
    expect(normalizeKevCwes(undefined)).toBeUndefined();
    expect(normalizeKevCwes([])).toBeUndefined();
  });
});

describe('hostile feed data (trust boundary)', () => {
  beforeEach(() => clearFeedCache());
  afterEach(() => vi.unstubAllGlobals());

  const json = (body: unknown) => ({
    ok: true,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
  });

  it('KEV: drops bad ids/dates, coerces non-strings, strips line breaks', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      vulnerabilities: [
        { cveID: 'CVE-2024-3400', vendorProject: { $evil: 1 }, product: 'PAN-OS\r\nX-Injected: 1', vulnerabilityName: 'x', dateAdded: '2024-04-12', dueDate: '2024-04-19\r\nUID:evil', knownRansomwareCampaignUse: 'Known' },
        { cveID: 'CVE-2024-3400\r\nUID:evil', dateAdded: '2024-04-12' },
        { cveID: 'CVE-2024-1111', dateAdded: 'yesterday' },
        null,
        'junk',
      ],
    })));
    const rows = await fetchKevCatalog();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ cveID: 'CVE-2024-3400', vendorProject: 'Unknown', product: 'PAN-OS X-Injected: 1', dueDate: '2024-04-19' });
  });

  it('Feodo: only valid IPv4 survives; text is cleaned', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json([
      { ip_address: '1.2.3.4', port: 443, malware: 'QakBot\n"; sid:1;', country: 'US' },
      { ip_address: '1.2.3.4"; drop', port: 1 },
      { ip_address: 7 },
      { ip_address: '010.000.000.001', port: 'x', country: '<b>' },
    ])));
    const rows = await fetchC2Ips();
    expect(rows.map(r => r.value)).toEqual(['1.2.3.4', '10.0.0.1']);
    expect(rows[0].threat).toBe('QakBot "; sid:1;');
    expect(rows[1].country).toBeUndefined();
  });

  it('DShield: normalises and de-duplicates IPs', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json([{ source: '045.010.001.200', reports: 'lots' }, { source: '45.10.1.200', reports: 3 }, { source: 'nope', reports: 1 }])));
    const rows = await fetchAttackerIps();
    expect(rows.map(r => [r.value, r.eventCount])).toEqual([['45.10.1.200', 0]]);
  });

  it('OpenPhish: only http(s) URLs', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, text: async () => 'https://evil.example/a\njavascript:alert(1)\nhttpx://no\nhttp://u:p@x.example/\nhttp://ok.example/b' }));
    expect((await fetchPhishingUrls(10)).map(r => r.value)).toEqual(['https://evil.example/a', 'http://ok.example/b']);
  });

  it('NVD: rejects bad ids, keeps only http(s) references, clamps scores', () => {
    const base = { sourceIdentifier: 'x', published: '2026-01-01T00:00:00', lastModified: 'bad', descriptions: [{ lang: 'en', value: 'Desc\r\nline' }] };
    expect(normalizeNvdCve({ cve: { ...base, id: 'CVE-1', metrics: { cvssMetricV31: [{ cvssData: { baseScore: 5, baseSeverity: 'MEDIUM', vectorString: 'CVSS:3.1/AV:N' } }] } } } as NvdCveItem)).toBeNull();
    const rec = normalizeNvdCve({
      cve: {
        ...base,
        id: 'CVE-2026-0001',
        metrics: { cvssMetricV31: [{ cvssData: { baseScore: 99, baseSeverity: 'CRITICAL', vectorString: 'CVSS:3.1/AV:N"><script>' } }] },
        references: [{ url: 'javascript:alert(document.domain)' }, { url: 'https://vendor.example/adv' }, { url: 42 }],
      },
    } as unknown as NvdCveItem)!;
    expect(rec.references).toEqual(['https://vendor.example/adv']);
    expect(rec.cvssScore).toBe(10);
    expect(rec.cvssVector).toBe('');
    expect(rec.description).toBe('Desc line');
    expect(rec.lastModified).toBe('');
  });
});

describe('EPSS parsing hardening', () => {
  it('ignores non-CVE keys (incl. __proto__) and clamps values', () => {
    const out = parseEpssResponse({ data: [{ cve: '__proto__', epss: '0.5', percentile: '0.5' }, { cve: 'CVE-2026-0001', epss: '7', percentile: '-1' }] });
    expect(Object.keys(out)).toEqual(['CVE-2026-0001']);
    expect(out['CVE-2026-0001']).toEqual({ epss: 1, percentile: 0 });
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
  });
});

describe('cleanGeoEntry', () => {
  it('validates types, ranges and strings from ipwho.is / localStorage', () => {
    expect(cleanGeoEntry({ coordinates: [13.4, 52.5], country: 'de', countryName: 'Germany', city: { evil: 1 }, asn: 'AS3320', fetchedAt: 1 }))
      .toEqual({ coordinates: [13.4, 52.5], country: 'DE', countryName: 'Germany', city: undefined, asn: 'AS3320', fetchedAt: 1 });
    expect(cleanGeoEntry({ coordinates: [0, 0], fetchedAt: 1 })?.coordinates).toEqual([0, 0]);
    expect(cleanGeoEntry({ coordinates: [Infinity, 1], fetchedAt: 1 })).toBeNull();
    expect(cleanGeoEntry({ coordinates: [200, 1], fetchedAt: 1 })).toBeNull();
    expect(cleanGeoEntry({ coordinates: ['1', 2], fetchedAt: 1 })).toBeNull();
    expect(cleanGeoEntry({ failed: true, fetchedAt: 5 })).toEqual({ failed: true, fetchedAt: 5 });
    expect(cleanGeoEntry({ coordinates: [1, 1] })).toBeNull();
    expect(cleanGeoEntry({ coordinates: [1, 1], fetchedAt: 1, asn: 'AS1"><x' })?.asn).toBeUndefined();
  });
});

describe('relay opt-out', () => {
  beforeEach(() => clearFeedCache());
  afterEach(() => { vi.unstubAllGlobals(); localStorage.removeItem('thor_settings_v1'); });

  it('never calls the public relay when allowRelay is false', async () => {
    localStorage.setItem('thor_settings_v1', JSON.stringify({ allowRelay: false }));
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchC2Ips()).rejects.toThrow();
    const urls = fetchMock.mock.calls.map(c => String(c[0]));
    expect(urls.some(u => u.includes('r.jina.ai'))).toBe(false);
    expect(urls).toContain('/feeds/feodo');
  });

  it('uses the relay by default', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchC2Ips()).rejects.toThrow();
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('r.jina.ai'))).toBe(true);
  });
});
