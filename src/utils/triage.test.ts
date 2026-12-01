import { describe, it, expect } from 'vitest';
import { refang, extractIndicators, extractIndicatorsWithMeta, triage, isPrivateIpv4, triageHitsToIocs, domainFromToken, MAX_TRIAGE_INPUT, MAX_INDICATORS } from './triage';
import type { IocIndicator, KevEntry, CveRecord } from '../types';

describe('refang', () => {
  it('undoes common defanging styles', () => {
    expect(refang('hxxps[://]evil[.]com')).toBe('https://evil.com');
    expect(refang('1(.)2{.}3[.]4')).toBe('1.2.3.4');
    expect(refang('bob[@]corp[dot]com')).toBe('bob@corp.com');
  });
});

describe('extractIndicators', () => {
  const sample = `
    Jun 15 sshd[123]: Failed password for root from 185.220.101.4 port 2201
    Jun 15 sshd[124]: Failed password for root from 185.220.101.4 port 2202
    Beacon to hxxp://bad[.]example[.]net/gate.php seen; also 10.0.0.5 internal.
    Patch CVE-2024-3400 and cve-2023-4966 asap. Dropper sha256
    e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 and md5 d41d8cd98f00b204e9800998ecf8427e.
    See report.pdf and config.yaml; contact soc.example.org. Version 1.2.3.4.5 is not an IP.
  `;
  const out = extractIndicators(sample);
  const values = (kind: string) => out.filter(o => o.kind === kind).map(o => o.value);

  it('finds and de-duplicates IPs, counting occurrences', () => {
    expect(values('ipv4')).toEqual(['185.220.101.4', '10.0.0.5']);
    expect(out.find(o => o.value === '185.220.101.4')?.count).toBe(2);
  });

  it('re-fangs URLs and upper-cases CVE ids', () => {
    expect(values('url')).toEqual(['http://bad.example.net/gate.php']);
    expect(values('cve').sort()).toEqual(['CVE-2023-4966', 'CVE-2024-3400']);
  });

  it('classifies hashes by length without double-counting', () => {
    expect(values('sha256')).toHaveLength(1);
    expect(values('md5')).toEqual(['d41d8cd98f00b204e9800998ecf8427e']);
  });

  it('keeps real domains but skips file names and URL hosts', () => {
    expect(values('domain')).toEqual(['soc.example.org']);
  });
});

describe('isPrivateIpv4', () => {
  it('recognises RFC1918, loopback, link-local and CGNAT', () => {
    for (const ip of ['10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '127.0.0.1', '169.254.1.1', '100.64.0.1']) {
      expect(isPrivateIpv4(ip)).toBe(true);
    }
    expect(isPrivateIpv4('172.32.0.1')).toBe(false);
    expect(isPrivateIpv4('8.8.8.8')).toBe(false);
  });
});

describe('triage', () => {
  const iocs: IocIndicator[] = [
    { id: 'a', type: 'c2-ip', value: '50.16.16.211', threat: 'QakBot', source: 'Feodo', confidence: 'high' },
    { id: 'b', type: 'attacker-ip', value: '50.16.16.211', threat: 'Top attacker', source: 'DShield', confidence: 'medium' },
    { id: 'c', type: 'attacker-ip', value: '9.9.9.9', threat: 'Top attacker', source: 'DShield', confidence: 'medium', eventCount: 1200 },
    { id: 'd', type: 'phishing-url', value: 'https://login-micros0ft.test/auth/', threat: 'Phishing', source: 'OpenPhish', confidence: 'high' },
  ];
  const kev = [{ cveID: 'CVE-2024-3400', vendorProject: 'Palo Alto Networks', product: 'PAN-OS', knownRansomwareCampaignUse: 'Known' } as KevEntry];
  const cves = [{ id: 'CVE-2026-0001', cvssScore: 9.8, severity: 'critical' } as CveRecord];

  const results = triage(
    extractIndicators(
      '50.16.16.211 9.9.9.9 192.168.0.1 1.1.1.1 https://login-micros0ft.test/auth https://login-micros0ft.test/other CVE-2024-3400 CVE-2026-0001 CVE-1999-0001',
    ),
    { iocs, kev, cves },
  );
  const verdictOf = (v: string) => results.find(r => r.value === v);

  it('prefers the C2 listing over the attack-source listing', () => {
    expect(verdictOf('50.16.16.211')).toMatchObject({ verdict: 'malicious', detail: 'Feodo C2 — QakBot' });
  });

  it('flags attack sources, private ranges, and unknowns', () => {
    expect(verdictOf('9.9.9.9')?.verdict).toBe('suspicious');
    expect(verdictOf('9.9.9.9')?.detail).toContain('1,200 attacks');
    expect(verdictOf('192.168.0.1')?.verdict).toBe('internal');
    expect(verdictOf('1.1.1.1')?.verdict).toBe('unknown');
  });

  it('matches phishing URLs exactly (ignoring trailing slash) and by host', () => {
    expect(verdictOf('https://login-micros0ft.test/auth')?.verdict).toBe('malicious');
    expect(verdictOf('https://login-micros0ft.test/other')?.verdict).toBe('suspicious');
  });

  it('marks KEV CVEs as exploited and NVD CVEs as known', () => {
    expect(verdictOf('CVE-2024-3400')).toMatchObject({ verdict: 'exploited' });
    expect(verdictOf('CVE-2024-3400')?.detail).toContain('ransomware');
    expect(verdictOf('CVE-2026-0001')?.verdict).toBe('known');
    expect(verdictOf('CVE-1999-0001')?.verdict).toBe('unknown');
  });

  it('sorts the worst verdicts first', () => {
    expect(results[0].verdict).toBe('malicious');
    expect(results[results.length - 1].verdict).toBe('unknown');
  });
});

describe('triage heuristics', () => {
  const ctx = { iocs: [], kev: [], cves: [] };
  it('flags look-alike and DGA hosts the feeds do not know', () => {
    const r = triage(extractIndicators('hxxps://login-m1crosoft-support[.]com/verify and xkq7v2mhd9pz.top and wikipedia.org'), ctx);
    const byValue = Object.fromEntries(r.map(x => [x.value, x]));
    expect(byValue['https://login-m1crosoft-support.com/verify'].verdict).toBe('suspicious');
    expect(byValue['https://login-m1crosoft-support.com/verify'].detail).toMatch(/Impersonates microsoft\.com/);
    expect(byValue['xkq7v2mhd9pz.top'].detail).toMatch(/DGA/);
    expect(byValue['wikipedia.org'].verdict).toBe('unknown');
  });
});

describe('triageHitsToIocs', () => {
  it('maps flagged IPs, URLs and domains; skips the rest', () => {
    const iocs = triageHitsToIocs([
      { kind: 'ipv4', value: '1.2.3.4', count: 1, verdict: 'malicious', detail: 'Feodo C2 — QakBot' },
      { kind: 'ipv4', value: '5.6.7.8', count: 1, verdict: 'suspicious', detail: 'DShield attack source' },
      { kind: 'domain', value: 'paypa1.com', count: 1, verdict: 'suspicious', detail: 'Impersonates paypal.com' },
      { kind: 'url', value: 'https://x.example/a', count: 1, verdict: 'malicious', detail: 'OpenPhish phishing URL' },
      { kind: 'ipv4', value: '9.9.9.9', count: 1, verdict: 'unknown', detail: '' },
      { kind: 'cve', value: 'CVE-2024-3400', count: 1, verdict: 'exploited', detail: '' },
    ]);
    expect(iocs.map(i => [i.type, i.value, i.confidence])).toEqual([
      ['c2-ip', '1.2.3.4', 'high'],
      ['attacker-ip', '5.6.7.8', 'medium'],
      ['phishing-url', 'https://paypa1.com/', 'medium'],
      ['phishing-url', 'https://x.example/a', 'high'],
    ]);
  });
});

describe('domain extraction hardening', () => {
  it('takes the longest valid suffix of a token', () => {
    expect(domainFromToken('foo..bar.com')).toBe('bar.com');
    expect(domainFromToken('a.b-.evil.io')).toBe('evil.io');
    expect(domainFromToken('evil.c0m')).toBeNull();
    expect(domainFromToken('nodots')).toBeNull();
    expect(domainFromToken('x'.repeat(300) + '.com')).toBeNull();
  });

  it('stays linear on adversarial input (ReDoS regression)', () => {
    const inputs = ['x-y.'.repeat(80_000) + '1', 'a.'.repeat(50_000) + '!', '1.'.repeat(60_000)];
    for (const input of inputs) {
      const t = performance.now();
      extractIndicators(input);
      // Was 4–42 s with the nested regex; generous budget for slow CI runners
      expect(performance.now() - t).toBeLessThan(1500);
    }
  });

  it('truncates giant pastes', () => {
    const r = extractIndicators('a'.repeat(MAX_TRIAGE_INPUT) + ' evil.com');
    expect(r.find(x => x.value === 'evil.com')).toBeUndefined();
  });
});

describe('indicator cap (DoS hardening)', () => {
  it('stops collecting new indicators at the cap but keeps counting known ones', () => {
    let text = '';
    for (let i = 0; i < MAX_INDICATORS + 2000; i++) text += `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255} `;
    text += '10.0.0.0 10.0.0.0';
    const { indicators, truncated } = extractIndicatorsWithMeta(text);
    expect(indicators).toHaveLength(MAX_INDICATORS);
    expect(truncated).toBe(true);
    expect(indicators.find(x => x.value === '10.0.0.0')?.count).toBe(3);
    const t = performance.now();
    triage(indicators, { iocs: [], kev: [], cves: [] });
    expect(performance.now() - t).toBeLessThan(1500);
  });
});
