import { describe, it, expect } from 'vitest';
import { pivotsFor } from './pivots';

describe('pivotsFor', () => {
  it('builds encoded links per indicator kind', () => {
    expect(pivotsFor('ipv4', '1.2.3.4').map(p => p.label)).toEqual(['AbuseIPDB', 'GreyNoise', 'Shodan', 'VirusTotal']);
    expect(pivotsFor('domain', 'evil.com')[0].url).toBe('https://urlscan.io/search/#domain%3Aevil.com');
    expect(pivotsFor('url', 'https://evil.com/a?b=c')[0].url).toContain('page.domain%3Aevil.com');
    expect(pivotsFor('url', 'https://evil.com/a?b=c')[1].url).toContain(encodeURIComponent('https://evil.com/a?b=c'));
    expect(pivotsFor('sha256', 'ab'.repeat(32))[1].url).toContain('sha256%3A');
    expect(pivotsFor('cve', 'CVE-2024-3400')[0].url).toBe('https://nvd.nist.gov/vuln/detail/CVE-2024-3400');
  });
});
