import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KevEntry } from '../types';
import { buildIcs, buildRss, foldLine, kevMatchesItem as fnMatch, parseStackParam, selectKev, stackLabel, xml } from '../../functions/watch/_watch.js';
import { onRequestGet } from '../../functions/watch/[file].js';
import { kevMatchesItem, parseStack } from './stack';

const kev = (cveID: string, vendorProject: string, product: string, dateAdded: string, rw = false): KevEntry => ({
  cveID, vendorProject, product, dateAdded, vulnerabilityName: `${vendorProject} ${product} RCE`,
  shortDescription: 'Bad; very, bad\nreally', requiredAction: 'Patch', dueDate: '2026-12-20',
  knownRansomwareCampaignUse: rw ? 'Known' : 'Unknown',
});
const NOW = new Date('2026-12-03T12:00:00Z');
const CATALOG = [
  kev('CVE-2026-0001', 'Fortinet', 'FortiOS', '2026-12-01', true),
  kev('CVE-2026-0002', 'Citrix', 'NetScaler ADC', '2026-11-20'),
  kev('CVE-2025-0003', 'Microsoft', 'Exchange Server', '2025-01-01'),
  kev('CVE-2026-0004', 'Microsoft', 'Windows', '2026-11-30'),
];

describe('watch feed stack parsing', () => {
  it('splits on commas, semicolons and newlines, dedupes and caps', () => {
    expect(parseStackParam('fortinet, citrix netscaler;Fortinet\nmicrosoft:exchange').map(i => i.raw))
      .toEqual(['fortinet', 'citrix netscaler', 'microsoft:exchange']);
    expect(parseStackParam(Array.from({ length: 90 }, (_, i) => `v${i}`).join(','))).toHaveLength(50);
    expect(parseStackParam('')).toEqual([]);
  });

  it('matches exactly like the app’s Stack Watch', () => {
    const lines = ['fortinet', 'citrix netscaler', 'microsoft exchange', 'windows', 'cisco'];
    const app = parseStack(lines.join('\n'));
    const fn = parseStackParam(lines.join(','));
    for (const k of CATALOG) for (let i = 0; i < app.length; i++) expect(fnMatch(k, fn[i])).toBe(kevMatchesItem(k, app[i]));
  });

  it('selects matching, recent entries newest first', () => {
    expect(selectKev(CATALOG, parseStackParam('fortinet,microsoft'), NOW, 365).map(k => k.cveID)).toEqual(['CVE-2026-0001', 'CVE-2026-0004']);
    expect(selectKev(CATALOG, [], NOW, 30).map(k => k.cveID)).toEqual(['CVE-2026-0001', 'CVE-2026-0004', 'CVE-2026-0002']);
    expect(selectKev([{ ...CATALOG[0], cveID: 'x' } as KevEntry], [], NOW, 30)).toEqual([]);
    expect(stackLabel(parseStackParam('a,b,c,d,e'))).toBe('a, b, c +2');
  });
});

describe('iCalendar output', () => {
  const ics = buildIcs(selectKev(CATALOG, [], NOW, 30), { now: NOW, label: 'fortinet', origin: 'https://thor.example' });
  it('is a valid, CRLF, folded calendar with escaped text and alarms', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(ics).toContain('DTSTART;VALUE=DATE:20261220');
    expect(ics).toContain('DTEND;VALUE=DATE:20261221');
    expect(ics).toContain('UID:CVE-2026-0001-due@thor-kev');
    expect(ics.replace(/\r\n /g, '')).toContain('Bad\\; very\\, bad\\nreally');
    expect(ics).toContain('TRIGGER:-P1D');
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
  it('folds by octets without splitting characters', () => {
    const long = 'SUMMARY:' + '🔴'.repeat(40);
    const folded = foldLine(long);
    expect(folded.split('\r\n ').join('')).toBe(long);
    for (const l of folded.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
  });
});

describe('RSS output', () => {
  it('escapes XML and flags ransomware', () => {
    const rss = buildRss([{ ...CATALOG[0], product: 'Forti<OS> & "x"\u0001' }], { now: NOW, label: '', origin: 'https://t.x', selfUrl: 'https://t.x/watch/kev.rss?stack=a&b' });
    expect(rss).toContain('[RANSOMWARE] CVE-2026-0001');
    expect(rss).toContain('Forti&lt;OS&gt; &amp; &quot;x&quot;');
    expect(rss).not.toContain('\u0001');
    expect(rss).toContain('href="https://t.x/watch/kev.rss?stack=a&amp;b"');
    expect(xml("'")).toBe('&apos;');
  });
});

describe('/watch/[file] handler', () => {
  afterEach(() => vi.unstubAllGlobals());
  const call = (path: string, file: string) => onRequestGet({ request: new Request(`https://thor.example${path}`), params: { file } });

  it('serves calendar and RSS from the KEV catalog', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ vulnerabilities: CATALOG })));
    vi.stubGlobal('fetch', fetchMock);
    const ics = await call('/watch/kev.ics?stack=fortinet', 'kev.ics');
    expect(ics.headers.get('content-type')).toContain('text/calendar');
    const body = await ics.text();
    expect(body).toContain('CVE-2026-0001');
    expect(body).not.toContain('CVE-2026-0002');
    const rss = await call('/watch/kev.rss', 'kev.rss');
    expect(rss.headers.get('content-type')).toContain('application/rss+xml');
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('cisa.gov'), expect.anything());
  });

  it('rejects unknown files, oversized stacks and upstream failure', async () => {
    expect((await call('/watch/x', 'x')).status).toBe(404);
    expect((await call(`/watch/kev.rss?stack=${'a'.repeat(5000)}`, 'kev.rss')).status).toBe(414);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    expect((await call('/watch/kev.ics', 'kev.ics')).status).toBe(502);
  });
});

describe('feedUrl', () => {
  it('builds webcal and https URLs that round-trip through the function parser', async () => {
    const { feedUrl } = await import('./feedUrl');
    const ics = feedUrl('https://thor.example', 'ics', ['fortinet fortios', 'a, b']);
    expect(ics).toBe('webcal://thor.example/watch/kev.ics?stack=fortinet%20fortios%2Ca%20%20b');
    const rss = feedUrl('https://thor.example', 'rss', ['citrix']);
    expect(rss.startsWith('https://thor.example/watch/kev.rss')).toBe(true);
    const param = new URL(ics.replace('webcal:', 'https:')).searchParams.get('stack')!;
    expect(parseStackParam(param).map(i => i.raw)).toEqual(['fortinet fortios', 'a b']);
  });
});
