import { describe, it, expect } from 'vitest';
import { vendorScorecards, vendorKey, sparklinePoints } from './vendors';
import { parseStack } from './stack';
import type { KevEntry } from '../types';

const k = (cveID: string, vendorProject: string, product: string, dateAdded: string, rw = false): KevEntry => ({
  cveID, vendorProject, product, vulnerabilityName: `${vendorProject} ${product} bug`, dateAdded, shortDescription: '',
  requiredAction: '', dueDate: '', knownRansomwareCampaignUse: rw ? 'Known' : 'Unknown',
});
const NOW = new Date('2026-06-30T12:00:00Z');

describe('vendorKey', () => {
  it('folds corporate suffixes', () => {
    expect(vendorKey('Microsoft Corporation')).toBe('Microsoft');
    expect(vendorKey('Ivanti, Inc.')).toBe('Ivanti');
    expect(vendorKey('  Palo Alto  Networks ')).toBe('Palo Alto Networks');
  });
});

describe('vendorScorecards', () => {
  const kevAll = [
    k('A', 'Ivanti', 'Connect Secure', '2026-06-20', true),
    k('B', 'Ivanti, Inc.', 'Connect Secure', '2026-05-01'),
    k('C', 'Ivanti', 'EPMM', '2026-02-01'),
    k('D', 'Acme', 'Widget', '2024-01-01'),
  ];
  const s = vendorScorecards(kevAll, NOW, parseStack('ivanti connect secure'), 6);

  it('aggregates per folded vendor with windows and trend', () => {
    expect(s.map(v => v.vendor)).toEqual(['Ivanti', 'Acme']);
    expect(s[0]).toMatchObject({ total: 3, last365: 3, last90: 2, prev90: 1, trend: 1, ransomware: 1, lastAdded: '2026-06-20', inStack: true });
    expect(s[0].products[0]).toEqual({ product: 'Connect Secure', count: 2 });
    expect(s[1]).toMatchObject({ last365: 0, inStack: false });
  });

  it('buckets months oldest-first ending at the current month', () => {
    // Jan..Jun 2026: Feb=1, May=1, Jun=1
    expect(s[0].monthly).toEqual([0, 1, 0, 0, 1, 1]);
  });
});

describe('sparklinePoints', () => {
  it('scales into the box', () => {
    expect(sparklinePoints([0, 2, 1], 10, 4)).toBe('0,4 5,0 10,2');
    expect(sparklinePoints([], 10, 4)).toBe('');
  });
});
