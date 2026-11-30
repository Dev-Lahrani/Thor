import { describe, it, expect } from 'vitest';
import { defang } from './ioc';

describe('defang', () => {
  it('defangs IPv4 addresses', () => {
    expect(defang('185.220.101.4')).toBe('185[.]220[.]101[.]4');
  });

  it('defangs URLs: scheme, dots, and @', () => {
    expect(defang('https://login.example.com/a.php')).toBe('hxxps[://]login[.]example[.]com/a[.]php');
    expect(defang('http://user@evil.test')).toBe('hxxp[://]user[@]evil[.]test');
  });

  it('is case-insensitive on the scheme', () => {
    expect(defang('HTTP://x.io')).toBe('hxxp[://]x[.]io');
  });
});

import { buildSuricataRules, buildStixBundle, isIpv4 } from './ioc';
import type { IocIndicator } from '../types';

function ioc(partial: Partial<IocIndicator>): IocIndicator {
  return {
    id: 'x',
    type: 'c2-ip',
    value: '10.0.0.1',
    threat: 'Emotet',
    source: 'Feodo',
    confidence: 'high',
    ...partial,
  };
}

describe('isIpv4', () => {
  it('accepts dotted quads and rejects everything else', () => {
    expect(isIpv4('192.168.1.255')).toBe(true);
    expect(isIpv4('256.1.1.1')).toBe(false);
    expect(isIpv4('1.2.3')).toBe(false);
    expect(isIpv4('http://1.2.3.4')).toBe(false);
  });
});

describe('buildSuricataRules', () => {
  it('emits one rule per IP indicator with sequential local SIDs', () => {
    const out = buildSuricataRules(
      [ioc({ value: '1.2.3.4' }), ioc({ type: 'attacker-ip', value: '5.6.7.8', threat: 'Top attacker', source: 'DShield' })],
      9_000_000,
    );
    const rules = out.split('\n').filter(l => l.startsWith('alert'));
    expect(rules).toHaveLength(2);
    expect(rules[0]).toContain('[1.2.3.4]');
    expect(rules[0]).toContain('sid:9000000;');
    expect(rules[1]).toContain('msg:"THOR Attack source Top attacker (DShield)"');
    expect(rules[1]).toContain('sid:9000001;');
  });

  it('skips URLs and malformed IPs', () => {
    const out = buildSuricataRules([
      ioc({ type: 'phishing-url', value: 'http://evil.test' }),
      ioc({ value: 'not-an-ip' }),
    ]);
    expect(out.split('\n').some(l => l.startsWith('alert'))).toBe(false);
  });

  it('strips characters that would break out of the msg option', () => {
    const out = buildSuricataRules([ioc({ threat: 'Evil"; sid:1; |x|' })]);
    const rule = out.split('\n').find(l => l.startsWith('alert'))!;
    expect(rule).toContain('msg:"THOR C2 Evil sid:1 x (Feodo)"');
    // Quotes/semicolons are gone, so the only real option terminator is ours
    expect(rule.match(/; sid:/g)).toHaveLength(1);
    expect(rule.split('"')).toHaveLength(3);
  });
});

describe('buildStixBundle', () => {
  let n = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const now = new Date('2026-06-15T00:00:00Z');

  it('builds STIX 2.1 indicators for IPs and URLs', () => {
    const bundle = buildStixBundle(
      [ioc({ value: '1.2.3.4', firstSeen: '2026-06-01T00:00:00Z' }), ioc({ type: 'phishing-url', value: "http://x.test/it's", confidence: 'low', source: 'OpenPhish' })],
      now,
      uuid,
    );
    expect(bundle.type).toBe('bundle');
    expect(bundle.id).toMatch(/^bundle--/);
    expect(bundle.objects).toHaveLength(2);
    const [ip, url] = bundle.objects;
    expect(ip).toMatchObject({
      type: 'indicator',
      spec_version: '2.1',
      pattern: "[ipv4-addr:value = '1.2.3.4']",
      pattern_type: 'stix',
      valid_from: '2026-06-01T00:00:00.000Z',
      confidence: 85,
    });
    expect(url.pattern).toBe("[url:value = 'http://x.test/it\\'s']");
    expect(url.confidence).toBe(30);
    expect(url.valid_from).toBe(now.toISOString());
  });

  it('drops indicators it cannot express as a pattern', () => {
    expect(buildStixBundle([ioc({ value: 'garbage' })], now, uuid).objects).toHaveLength(0);
  });
});
