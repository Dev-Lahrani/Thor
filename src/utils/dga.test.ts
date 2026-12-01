import { describe, it, expect } from 'vitest';
import { dgaScore, shannonEntropy, DGA_THRESHOLD } from './dga';

describe('shannonEntropy', () => {
  it('is 0 for one repeated char and log2(n) for n distinct chars', () => {
    expect(shannonEntropy('aaaa')).toBe(0);
    expect(shannonEntropy('abcd')).toBeCloseTo(2);
  });
});

describe('dgaScore', () => {
  it('flags machine-generated names', () => {
    for (const d of ['xkq7v2mhd9pz.top', 'qwrtzpxkvbnm.net', 'bc8xk2l9qz7vt3.com']) {
      expect(dgaScore(d).score, d).toBeGreaterThanOrEqual(DGA_THRESHOLD);
    }
  });

  it('leaves human names alone', () => {
    for (const d of ['wikipedia.org', 'stackoverflow.com', 'login-microsoft-support.com', 'github.com', 'bankofamerica.com', 'cloudflare-dns.com', 'web3hosting.io']) {
      expect(dgaScore(d).score, d).toBeLessThan(DGA_THRESHOLD);
    }
  });

  it('ignores short names and explains its reasons', () => {
    expect(dgaScore('x7k.io').score).toBe(0);
    expect(dgaScore('xkq7v2mhd9pz.top').reasons.length).toBeGreaterThan(1);
  });
});
