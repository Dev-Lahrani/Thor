import { describe, expect, it } from 'vitest';
import type { KevEntry } from '../types';
import {
  fingerprint, gradeDns, gradeHeaders, letter, matchKev, normalizeDomain, reconMarkdown,
  type ReconDns, type ReconHttp, type ReconResult,
} from './recon';
import { isPublicIp, normalizeDomain as fnNormalize } from '../../functions/api/recon.js';

const kev = (cveID: string, vendorProject: string, product: string, rw = false, dateAdded = '2026-01-01'): KevEntry => ({
  cveID, vendorProject, product, vulnerabilityName: `${vendorProject} ${product} bug`, dateAdded,
  shortDescription: '', requiredAction: '', dueDate: '2026-02-01',
  knownRansomwareCampaignUse: rw ? 'Known' : 'Unknown',
});

const goodDns: ReconDns = {
  a: ['1.2.3.4'], aaaa: [], mx: ['10 mx.example.com.'], caa: ['0 issue "letsencrypt.org"'],
  spf: ['v=spf1 include:_spf.example.com -all'], dmarc: ['v=DMARC1; p=reject'], dnssec: true,
};

describe('normalizeDomain', () => {
  it.each([
    ['example.com', 'example.com'],
    ['  HTTPS://Sub.Example.COM/path?q=1 ', 'sub.example.com'],
    ['example.com.', 'example.com'],
    ['*.example.com', 'example.com'],
    ['example.com:8443', 'example.com'],
    ['xn--bcher-kva.example', null],
    ['xn--bcher-kva.ch', 'xn--bcher-kva.ch'],
  ])('%s → %s', (input, out) => expect(normalizeDomain(input)).toBe(out));

  it.each(['127.0.0.1', '10.0.0.1', '[::1]', '::1', 'localhost', 'intranet', 'db.internal', 'nas.local', 'a b.com', '-bad.com', 'x.123', '', 'a'.repeat(300) + '.com'])(
    'rejects %s',
    input => expect(normalizeDomain(input)).toBeNull(),
  );

  it('matches the Pages Function validator', () => {
    for (const d of ['example.com', 'HTTPS://a.b.co/x', '127.0.0.1', 'localhost', 'db.internal', 'x.123', '*.foo.org'])
      expect(fnNormalize(d)).toBe(normalizeDomain(d));
  });
});

describe('letter', () => {
  it('maps scores to grades', () => {
    expect([100, 90, 89, 75, 60, 59, 40, 39].map(letter)).toEqual(['A', 'A', 'B', 'B', 'C', 'D', 'D', 'F']);
  });
});

describe('gradeDns', () => {
  it('gives a hardened domain an A', () => {
    const g = gradeDns(goodDns);
    expect(g.grade).toBe('A');
    expect(g.findings.every(f => f.ok)).toBe(true);
  });

  it('penalises missing SPF/DMARC/DNSSEC/CAA', () => {
    const g = gradeDns({ ...goodDns, spf: [], dmarc: [], dnssec: false, caa: [] });
    expect(g.score).toBe(100 - 20 - 25 - 10 - 5);
    expect(g.grade).toBe('D');
  });

  it('flags permissive SPF, p=none and duplicate SPF', () => {
    expect(gradeDns({ ...goodDns, spf: ['v=spf1 +all'] }).findings[0].ok).toBe(false);
    expect(gradeDns({ ...goodDns, spf: ['v=spf1 include:x.com'] }).findings[0].ok).toBe(false);
    expect(gradeDns({ ...goodDns, spf: ['v=spf1 -all', 'v=spf1 ~all'] }).findings[0].detail).toMatch(/Multiple/);
    const none = gradeDns({ ...goodDns, dmarc: ['v=DMARC1; p=none; rua=mailto:x@y.z'] });
    expect(none.findings.find(f => f.label === 'DMARC')?.ok).toBe(false);
  });
});

describe('gradeHeaders', () => {
  it('rewards a fully hardened edge', () => {
    const g = gradeHeaders({
      status: 200, cookies: [],
      headers: {
        'strict-transport-security': 'max-age=31536000; includeSubDomains; preload',
        'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
        'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=()',
        server: 'cloudflare',
      },
    });
    expect(g.grade).toBe('A');
    expect(g.score).toBe(100);
  });

  it('fails a bare server and flags version leaks', () => {
    const g = gradeHeaders({ status: 200, cookies: [], headers: { server: 'Apache/2.4.49 (Unix)', 'x-powered-by': 'PHP/7.4.3' } });
    expect(g.grade).toBe('F');
    expect(g.findings.find(f => f.label === 'Version leak')?.detail).toMatch(/Apache\/2\.4\.49/);
  });

  it('treats short HSTS and unsafe-inline CSP as partial', () => {
    const g = gradeHeaders({
      status: 200, cookies: [],
      headers: { 'strict-transport-security': 'max-age=300', 'content-security-policy': "script-src 'self' 'unsafe-inline'" },
    });
    expect(g.findings.find(f => f.label === 'HSTS')?.cost).toBe(10);
    expect(g.findings.find(f => f.label === 'CSP')?.cost).toBe(8);
  });
});

describe('fingerprint + matchKev', () => {
  const http: ReconHttp = {
    status: 302,
    headers: { Server: 'Microsoft-IIS/10.0', 'X-AspNet-Version': '4.0.30319', 'x-owa-version': '15.2.1118.7' },
    cookies: ['BIGipServerpool_web', 'ASP.NET_SessionId'],
  };

  it('identifies edge tech from headers and cookies', () => {
    const techs = fingerprint(http).map(f => f.tech);
    expect(techs).toEqual(expect.arrayContaining(['F5 BIG-IP', 'Microsoft IIS', 'ASP.NET', 'Microsoft Exchange / OWA']));
    expect(fingerprint({ status: 200, headers: { server: 'nginx/1.25.3' }, cookies: [] }).map(f => f.tech)).toEqual(['nginx']);
    expect(fingerprint({ status: 200, headers: { server: 'Apache-Coyote/1.1' }, cookies: [] }).map(f => f.tech)).toEqual(['Apache Tomcat']);
    expect(fingerprint({ status: 200, headers: {}, cookies: [] })).toEqual([]);
  });

  it('joins fingerprints with KEV, most exploited first, counting ransomware', () => {
    const catalog = [
      kev('CVE-2020-5902', 'F5', 'BIG-IP', true, '2021-11-03'),
      kev('CVE-2022-1388', 'F5', 'BIG-IP', true, '2022-05-10'),
      kev('CVE-2021-26855', 'Microsoft', 'Exchange Server', true),
      kev('CVE-2017-7269', 'Microsoft', 'Internet Information Services (IIS)'),
      kev('CVE-2023-0001', 'Apple', 'iOS'),
    ];
    const exposed = matchKev(fingerprint(http), catalog);
    expect(exposed[0].tech).toBe('F5 BIG-IP');
    expect(exposed[0].kev.map(k => k.cveID)).toEqual(['CVE-2022-1388', 'CVE-2020-5902']);
    expect(exposed[0].ransomware).toBe(2);
    expect(exposed.find(e => e.tech === 'Microsoft Exchange / OWA')?.kev).toHaveLength(1);
    expect(exposed.find(e => e.tech === 'Microsoft IIS')?.kev).toHaveLength(1);
  });
});

describe('reconMarkdown', () => {
  it('renders every section, including failed sources', () => {
    const r: ReconResult = {
      domain: 'example.com', scannedAt: '2026-12-03T00:00:00Z',
      ct: { ok: false, error: 'crt.sh 503' },
      dns: { ok: true, data: goodDns },
      http: { ok: true, data: { status: 200, headers: {}, cookies: [] } },
    };
    const md = reconMarkdown(r, gradeDns(goodDns), gradeHeaders(r.http.data!), []);
    expect(md).toContain('# Exposure Scan: example.com');
    expect(md).toContain('## DNS & mail: A (100/100)');
    expect(md).toContain('## Edge headers: F');
    expect(md).toContain('unavailable (crt.sh 503)');
    expect(md).toContain('Nothing fingerprinted');
  });
});

describe('isPublicIp (Pages Function SSRF guard)', () => {
  it.each(['8.8.8.8', '1.1.1.1', '172.67.144.28', '2606:4700::6810:1', '::ffff:8.8.8.8'])('allows %s', ip => expect(isPublicIp(ip)).toBe(true));
  it.each([
    '10.0.0.1', '127.0.0.1', '0.0.0.0', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1',
    '100.64.0.1', '192.0.2.10', '198.51.100.1', '203.0.113.5', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '256.1.1.1', '::1', '::', 'fd00::1', 'fe80::1', 'ff02::1', '2001:db8::1', '::ffff:10.0.0.1', 'not-an-ip',
  ])('blocks %s', ip => expect(isPublicIp(ip)).toBe(false));
});
