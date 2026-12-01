import { describe, it, expect } from 'vitest';
import { kevDueStatus, summarizeKevDue, topKevVendors, KEV_DUE_SOON_DAYS } from './kev';
import type { KevEntry } from '../types';

const NOW = new Date('2026-06-15T12:00:00Z');

function kev(partial: Partial<KevEntry>): KevEntry {
  return {
    cveID: 'CVE-2026-0001',
    vendorProject: 'Acme',
    product: 'Widget',
    vulnerabilityName: 'Acme Widget RCE',
    dateAdded: '2026-06-01',
    shortDescription: '',
    requiredAction: 'Patch',
    dueDate: '2026-06-22',
    knownRansomwareCampaignUse: 'Unknown',
    ...partial,
  };
}

describe('kevDueStatus', () => {
  it('flags past due dates as overdue with negative days', () => {
    expect(kevDueStatus('2026-06-10', NOW)).toEqual({ state: 'overdue', days: -5 });
  });

  it('treats a due date of today as due-soon, not overdue', () => {
    expect(kevDueStatus('2026-06-15', NOW)).toEqual({ state: 'due-soon', days: 0 });
  });

  it('uses an inclusive due-soon window', () => {
    expect(kevDueStatus('2026-06-22', NOW).state).toBe('due-soon');
    expect(KEV_DUE_SOON_DAYS).toBe(7);
    expect(kevDueStatus('2026-06-23', NOW)).toEqual({ state: 'open', days: 8 });
  });

  it('returns unknown for missing or malformed dates', () => {
    expect(kevDueStatus('', NOW)).toEqual({ state: 'unknown', days: null });
    expect(kevDueStatus('not-a-date', NOW)).toEqual({ state: 'unknown', days: null });
  });
});

describe('summarizeKevDue', () => {
  it('counts each bucket and ignores unknown dates', () => {
    const list = [
      kev({ dueDate: '2026-06-01' }),
      kev({ dueDate: '2026-06-14' }),
      kev({ dueDate: '2026-06-16' }),
      kev({ dueDate: '2026-09-01' }),
      kev({ dueDate: 'garbage' }),
    ];
    expect(summarizeKevDue(list, NOW)).toEqual({ overdue: 2, dueSoon: 1, open: 1 });
  });
});

describe('topKevVendors', () => {
  it('ranks by count, then ransomware use, then name', () => {
    const list = [
      kev({ vendorProject: 'Zeta' }),
      kev({ vendorProject: 'Microsoft' }),
      kev({ vendorProject: 'Microsoft', knownRansomwareCampaignUse: 'Known' }),
      kev({ vendorProject: 'Cisco', knownRansomwareCampaignUse: 'Known' }),
      kev({ vendorProject: 'Alpha' }),
    ];
    expect(topKevVendors(list, 3)).toEqual([
      { vendor: 'Microsoft', count: 2, ransomware: 1 },
      { vendor: 'Cisco', count: 1, ransomware: 1 },
      { vendor: 'Alpha', count: 1, ransomware: 0 },
    ]);
  });

  it('groups blank vendor names under Unknown', () => {
    expect(topKevVendors([kev({ vendorProject: '  ' })])).toEqual([
      { vendor: 'Unknown', count: 1, ransomware: 0 },
    ]);
  });
});
