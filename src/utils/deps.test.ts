import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KevEntry } from '../types';
import { depLabel, depsMarkdown, parseDeps, rankDepVulns, type DepsResponse } from './deps';
import { depName, onRequestPost, pickDetails, summarise, toQuery } from '@fn/api/deps.js';

describe('parseDeps', () => {
  it('reads package-lock v3, skipping root and links', () => {
    const r = parseDeps(JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'app', version: '1.0.0' },
        'node_modules/lodash': { version: '4.17.20' },
        'node_modules/@scope/pkg': { version: '2.0.0' },
        'node_modules/a/node_modules/lodash': { version: '4.17.20' },
        'node_modules/linked': { link: true },
      },
    }))!;
    expect(r.format).toBe('package-lock.json');
    expect(r.deps).toEqual([{ ecosystem: 'npm', name: 'lodash', version: '4.17.20' }, { ecosystem: 'npm', name: '@scope/pkg', version: '2.0.0' }]);
    expect(r.skipped).toBe(1);
  });

  it('reads package-lock v1 recursively and package.json pins only', () => {
    expect(parseDeps(JSON.stringify({ lockfileVersion: 1, dependencies: { a: { version: '1.0.0', dependencies: { b: { version: '2.0.0' } } } } }))!.deps)
      .toHaveLength(2);
    const pj = parseDeps(JSON.stringify({ dependencies: { react: '^19.0.0', left: '1.3.0' }, devDependencies: { x: '=2.0.1' } }))!;
    expect(pj.deps.map(d => depLabel(d))).toEqual(['left@1.3.0', 'x@2.0.1']);
    expect(pj.skipped).toBe(1);
  });

  it('reads CycloneDX and SPDX SBOMs via purl', () => {
    const cdx = parseDeps(JSON.stringify({ bomFormat: 'CycloneDX', components: [{ purl: 'pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1', components: [{ purl: 'pkg:npm/%40a/b@1.0.0' }] }, { name: 'nopurl' }] }))!;
    expect(cdx.deps).toEqual([{ purl: 'pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1' }, { purl: 'pkg:npm/%40a/b@1.0.0' }]);
    expect(cdx.skipped).toBe(1);
    expect(depLabel(cdx.deps[1])).toBe('@a/b@1.0.0');
    const spdx = parseDeps(JSON.stringify({ spdxVersion: 'SPDX-2.3', packages: [{ externalRefs: [{ referenceType: 'purl', referenceLocator: 'pkg:pypi/django@3.2.0' }] }, {}] }))!;
    expect(spdx.deps).toEqual([{ purl: 'pkg:pypi/django@3.2.0' }]);
  });

  it('reads requirements.txt, Cargo.lock, Gemfile.lock, go.sum, composer.lock, Pipfile.lock', () => {
    const req = parseDeps('# deps\nDjango==3.2.0\nrequests[socks] == 2.19.1\nflask>=2\n-r other.txt\n')!;
    expect(req.format).toBe('requirements.txt');
    expect(req.deps.map(d => depLabel(d))).toEqual(['Django@3.2.0', 'requests@2.19.1']);
    expect(req.skipped).toBe(1);
    expect(parseDeps('[[package]]\nname = "openssl"\nversion = "0.10.38"\n\n[[package]]\nname = "x"\nversion = "1.0.0"\n')!.deps).toHaveLength(2);
    const gem = parseDeps('GEM\n  remote: https://rubygems.org/\n  specs:\n    rails (6.1.0)\n      actionpack (= 6.1.0)\n    nokogiri (1.10.0)\n')!;
    expect(gem.deps.map(d => d.name)).toEqual(['rails', 'nokogiri']);
    const go = parseDeps('golang.org/x/net v0.7.0 h1:abc=\ngolang.org/x/net v0.7.0/go.mod h1:def=\ngithub.com/a/b v1.2.3+incompatible h1:x=\n')!;
    expect(go.deps).toEqual([{ ecosystem: 'Go', name: 'golang.org/x/net', version: '0.7.0' }]);
    expect(parseDeps(JSON.stringify({ packages: [{ name: 'guzzlehttp/guzzle', version: 'v7.4.0' }], 'packages-dev': [] }))!.deps[0])
      .toEqual({ ecosystem: 'Packagist', name: 'guzzlehttp/guzzle', version: '7.4.0' });
    expect(parseDeps(JSON.stringify({ _meta: {}, default: { urllib3: { version: '==1.26.4' } } }))!.deps[0])
      .toEqual({ ecosystem: 'PyPI', name: 'urllib3', version: '1.26.4' });
  });

  it('rejects junk and caps size', () => {
    expect(parseDeps('')).toBeNull();
    expect(parseDeps('{not json')).toBeNull();
    expect(parseDeps('hello world, this is prose.')).toBeNull();
    const big = parseDeps(Array.from({ length: 1200 }, (_, i) => `p${i}==1.0.${i}`).join('\n'))!;
    expect(big.deps).toHaveLength(1000);
    expect(big.skipped).toBe(200);
  });
});

const kev = (cveID: string): KevEntry => ({
  cveID, vendorProject: 'Apache', product: 'Log4j2', vulnerabilityName: 'Log4Shell', dateAdded: '2021-12-10',
  shortDescription: '', requiredAction: '', dueDate: '2021-12-24', knownRansomwareCampaignUse: 'Known',
});

describe('rankDepVulns', () => {
  const resp: DepsResponse = {
    results: [
      { dep: { purl: 'pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1' }, vulnIds: ['GHSA-jfh8', 'GHSA-low'] },
      { dep: { ecosystem: 'npm', name: 'x', version: '1.0.0' }, vulnIds: ['GHSA-epss', 'GHSA-low'] },
    ],
    vulns: {
      'GHSA-jfh8': { id: 'GHSA-jfh8', summary: 'RCE', aliases: ['CVE-2021-44228'], severity: 'CRITICAL', fixed: ['2.15.0'] },
      'GHSA-epss': { id: 'GHSA-epss', summary: 'x', aliases: ['CVE-2020-1111'], severity: 'MEDIUM', fixed: [] },
      'GHSA-low': { id: 'GHSA-low', summary: 'y', aliases: [], severity: 'LOW', fixed: [] },
    },
    epss: { 'CVE-2020-1111': { epss: 0.4, percentile: 0.97 }, 'CVE-2021-44228': { epss: 0.97, percentile: 1 } },
  };
  it('puts KEV first, then high EPSS, and groups affected deps', () => {
    const r = rankDepVulns(resp, [kev('CVE-2021-44228')]);
    expect(r.map(x => [x.vuln.id, x.tier])).toEqual([['GHSA-jfh8', 4], ['GHSA-epss', 3], ['GHSA-low', 1]]);
    expect(r[0].kev?.cveID).toBe('CVE-2021-44228');
    expect(r[2].deps).toHaveLength(2);
    const md = depsMarkdown('pom', 2, r);
    expect(md).toContain('**[KEV]** CVE-2021-44228');
    expect(md).toContain('fixed in 2.15.0');
    expect(md).toContain('1 actively exploited');
  });
});

describe('/api/deps function', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('spreads the advisory budget across packages', () => {
    const django = Array.from({ length: 60 }, (_, i) => `D${i}`);
    expect(pickDetails([django, ['LOG4J'], ['L1', 'L2']], 6)).toEqual(['D0', 'LOG4J', 'L1', 'D1', 'L2', 'D2']);
    expect(pickDetails([['A', 'B'], ['A']], 10)).toEqual(['A', 'B']);
  });

  it('derives advisory package names from purls', () => {
    expect(depName({ purl: 'pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1' })).toBe('org.apache.logging.log4j:log4j-core');
    expect(depName({ purl: 'pkg:npm/%40babel/core@7.0.0' })).toBe('@babel/core');
    expect(depName({ name: 'x' })).toBe('x');
    expect(depName({ purl: 'nope' })).toBeNull();
  });

  it('validates queries', () => {
    expect(toQuery({ ecosystem: 'npm', name: 'a', version: '1' })).toEqual({ package: { name: 'a', ecosystem: 'npm' }, version: '1' });
    expect(toQuery({ purl: 'pkg:npm/a@1' })).toEqual({ package: { purl: 'pkg:npm/a@1' } });
    expect(toQuery({ ecosystem: 'evil', name: 'a', version: '1' })).toBeNull();
    expect(toQuery({ ecosystem: 'npm', name: 'a\u0000', version: '1' })).toBeNull();
    expect(toQuery({ purl: 'pkg:npm/a' })).toBeNull();
  });

  it('summarises advisories and keeps fixed versions for our packages only', () => {
    const s = summarise({
      id: 'GHSA-1', summary: 'Bad  thing', aliases: ['CVE-2021-1'], database_specific: { severity: 'MODERATE' },
      affected: [
        { package: { name: 'ours' }, ranges: [{ events: [{ introduced: '0' }, { fixed: '1.2.3' }] }] },
        { package: { name: 'theirs' }, ranges: [{ events: [{ fixed: '9.9.9' }] }] },
      ],
    }, new Set(['ours']));
    expect(s).toMatchObject({ id: 'GHSA-1', summary: 'Bad thing', severity: 'MEDIUM', fixed: ['1.2.3'] });
  });

  it('queries OSV, fetches advisories and EPSS', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith('/querybatch')) return Response.json({ results: [{ vulns: [{ id: 'GHSA-1' }] }, {}] });
      if (url.includes('/v1/vulns/')) return Response.json({ id: 'GHSA-1', summary: 's', aliases: ['CVE-2021-44228'] });
      return Response.json({ data: [{ cve: 'CVE-2021-44228', epss: '0.97', percentile: '1.0' }] });
    }));
    const req = new Request('https://t/api/deps', { method: 'POST', body: JSON.stringify({ deps: [{ ecosystem: 'npm', name: 'a', version: '1.0.0' }, { purl: 'pkg:npm/b@2' }, { bogus: 1 }] }) });
    const res = await onRequestPost({ request: req });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.results).toHaveLength(2);
    expect(body.results[0].vulnIds).toEqual(['GHSA-1']);
    expect(body.vulns['GHSA-1'].aliases).toEqual(['CVE-2021-44228']);
    expect(body.epss['CVE-2021-44228'].epss).toBe(0.97);
    expect(calls.every(u => u.startsWith('https://api.osv.dev/') || u.startsWith('https://api.first.org/'))).toBe(true);
  });

  it('rejects bad bodies', async () => {
    const post = (body: string) => onRequestPost({ request: new Request('https://t/api/deps', { method: 'POST', body }) });
    expect((await post('nope')).status).toBe(400);
    expect((await post(JSON.stringify({ deps: [{ bogus: 1 }] }))).status).toBe(400);
    expect((await post('x'.repeat(600 * 1024))).status).toBe(413);
  });
});
