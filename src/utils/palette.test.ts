import { describe, it, expect } from 'vitest';
import { fuzzyScore, scoreEntry, searchPalette, type PaletteEntry } from './palette';

describe('fuzzyScore', () => {
  it('ranks exact > prefix > word prefix > substring > subsequence', () => {
    const exact = fuzzyScore('stack', 'stack');
    const prefix = fuzzyScore('stack watch', 'stack');
    const word = fuzzyScore('my stack', 'stack');
    const sub = fuzzyScore('haystack', 'stack');
    const seq = fuzzyScore('s-t-a-c-k', 'stack');
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(sub);
    expect(sub).toBeGreaterThan(seq);
    expect(seq).toBeGreaterThan(0);
    expect(fuzzyScore('triage', 'xyz')).toBe(0);
  });
});

const E = (p: Partial<PaletteEntry> & Pick<PaletteEntry, 'id' | 'group' | 'label'>): PaletteEntry => p;

describe('searchPalette', () => {
  const entries = [
    E({ id: 'p1', group: 'Pages', label: 'Priority', keywords: 'ssvc patch queue' }),
    E({ id: 'p2', group: 'Pages', label: 'Triage' }),
    E({ id: 'a1', group: 'Actions', label: 'Refresh feeds' }),
    E({ id: 'v1', group: 'Vulnerabilities', label: 'CVE-2024-3400', hint: 'Palo Alto Networks PAN-OS' }),
    E({ id: 'v2', group: 'Vulnerabilities', label: 'CVE-2023-4966', hint: 'Citrix NetScaler' }),
  ];

  it('shows only pages and actions without a query', () => {
    expect(searchPalette(entries, '').map(e => e.id)).toEqual(['p1', 'p2', 'a1']);
  });

  it('matches hints and keywords; multi-term queries are ANDed', () => {
    expect(searchPalette(entries, 'citrix')[0].id).toBe('v2');
    expect(searchPalette(entries, 'ssvc')[0].id).toBe('p1');
    expect(searchPalette(entries, 'palo pan-os').map(e => e.id)).toEqual(['v1']);
    expect(scoreEntry(entries[3], 'palo nope')).toBe(0);
  });

  it('caps results per group', () => {
    const many = Array.from({ length: 20 }, (_, i) => E({ id: `c${i}`, group: 'Vulnerabilities', label: `CVE-2026-${1000 + i}` }));
    expect(searchPalette(many, 'cve', 5)).toHaveLength(5);
  });
});
