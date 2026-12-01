import { describe, it, expect } from 'vitest';
import { detectLookalike, editDistance, registrableDomain, deconfuseVariants } from './lookalike';

describe('helpers', () => {
  it('editDistance with early exit', () => {
    expect(editDistance('google', 'gooogle')).toBe(1);
    expect(editDistance('paypal', 'paypal')).toBe(0);
    expect(editDistance('abc', 'abcdefgh', 2)).toBe(3);
  });
  it('registrableDomain handles co.uk-style suffixes', () => {
    expect(registrableDomain('a.b.example.com')).toBe('example.com');
    expect(registrableDomain('login.amazon.co.uk')).toBe('amazon.co.uk');
  });
  it('1 reads as l and i', () => {
    expect(deconfuseVariants('m1crosoft')).toContain('microsoft');
    expect(deconfuseVariants('paypa1')).toContain('paypal');
  });
});

describe('detectLookalike', () => {
  const kind = (h: string) => detectLookalike(h)?.kind ?? null;
  const brand = (h: string) => detectLookalike(h)?.brand ?? null;

  it('ignores legitimate brand domains and their subdomains', () => {
    expect(detectLookalike('login.microsoftonline.com')).toBeNull();
    expect(detectLookalike('www.paypal.com')).toBeNull();
    expect(detectLookalike('accounts.google.com')).toBeNull();
    expect(detectLookalike('amazon.co.uk')).toBeNull();
  });

  it('catches homoglyphs', () => {
    expect(kind('login-m1crosoft-support.com')).toBe('homoglyph');
    expect(brand('login-m1crosoft-support.com')).toBe('microsoft');
    expect(kind('paypa1.com')).toBe('homoglyph');
    expect(kind('rnicrosoft.net')).toBe('homoglyph');
  });

  it('catches typosquats', () => {
    expect(kind('gooogle.com')).toBe('typo');
    expect(kind('micrsoft.com')).toBe('typo');
    expect(kind('netfllix.co')).toBe('typo');
  });

  it('catches combo-squats and brand-as-subdomain', () => {
    expect(kind('paypal-secure-login.xyz')).toBe('combo');
    expect(kind('microsoft.verify-account.ru')).toBe('combo');
    expect(kind('dhl-tracking.info')).toBe('combo');
  });

  it('flags punycode', () => {
    expect(kind('xn--pple-43d.com')).toBe('punycode');
  });

  it('stays quiet on ordinary domains', () => {
    for (const d of ['purchase-orders.com', 'stream.example.org', 'apply-now.io', 'wikipedia.org', 'example.com', 'chaseoutdoors.net', 'teamgoogly.dev']) {
      expect(detectLookalike(d), d).toBeNull();
    }
  });
});
