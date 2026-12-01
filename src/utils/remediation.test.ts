import { describe, it, expect } from 'vitest';
import { parseRemediation, updateRemediation, isResolved, statusOf, summarizeRemediation } from './remediation';

const NOW = new Date('2026-06-30T12:00:00Z');

describe('parseRemediation', () => {
  it('keeps valid entries and drops malformed ones', () => {
    const store = parseRemediation(JSON.stringify({
      'cve-2024-3400': { status: 'patched', note: 'hotfix applied', updatedAt: '2026-06-01T00:00:00Z' },
      'CVE-2023-4966': { status: 'bogus' },
      'not-a-cve': { status: 'patched' },
      'CVE-2022-1388': { status: 'mitigated', note: 42, updatedAt: 'nope' },
    }));
    expect(Object.keys(store)).toEqual(['CVE-2024-3400', 'CVE-2022-1388']);
    expect(store['CVE-2022-1388'].note).toBe('');
    expect(store['CVE-2022-1388'].updatedAt).toBe('1970-01-01T00:00:00.000Z');
    expect(parseRemediation('{oops')).toEqual({});
    expect(parseRemediation('[1,2]')).toEqual({});
  });
});

describe('updateRemediation', () => {
  it('sets status/note immutably and removes entries reset to open', () => {
    const a = updateRemediation({}, 'cve-2024-3400', { status: 'patching' }, NOW);
    expect(a['CVE-2024-3400']).toEqual({ status: 'patching', note: '', updatedAt: NOW.toISOString() });
    const b = updateRemediation(a, 'CVE-2024-3400', { note: 'change #881' }, NOW);
    expect(b['CVE-2024-3400'].status).toBe('patching');
    expect(a['CVE-2024-3400'].note).toBe('');
    expect(updateRemediation(b, 'CVE-2024-3400', { status: 'open', note: ' ' }, NOW)).toEqual({});
  });
});

describe('status helpers', () => {
  it('treats patched/mitigated/accepted/not-affected as resolved', () => {
    const s = updateRemediation(updateRemediation({}, 'CVE-1-1111', { status: 'mitigated' }, NOW), 'CVE-1-2222', { status: 'investigating' }, NOW);
    expect(isResolved(s, 'cve-1-1111')).toBe(true);
    expect(isResolved(s, 'CVE-1-2222')).toBe(false);
    expect(statusOf(s, 'CVE-9-9999')).toBe('open');
    expect(summarizeRemediation(s, ['CVE-1-1111', 'CVE-1-2222', 'CVE-9-9999'])).toMatchObject({ mitigated: 1, investigating: 1, open: 1 });
  });
});
