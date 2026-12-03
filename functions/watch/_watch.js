// Pure helpers for /watch/* subscription feeds (calendar + RSS).
// The stack matching mirrors src/utils/stack.ts (a parity test keeps them in
// step); it is duplicated in plain JS so the Pages Function bundle never
// depends on the app's TypeScript sources.

export const MAX_ITEMS = 50;
export const MAX_LINE = 120;
export const MAX_PARAM = 4000;
const DAY = 86_400_000;

export function normalizeTerm(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** `stack` query value: items separated by newlines, commas or semicolons. */
export function parseStackParam(value) {
  const out = [];
  const seen = new Set();
  for (const line of String(value || '').slice(0, MAX_PARAM).split(/[\n,;]/)) {
    if (out.length >= MAX_ITEMS) break;
    const raw = line.replace(/#.*$/, '').trim().replace(/\s+/g, ' ').slice(0, MAX_LINE);
    if (!raw || seen.has(raw.toLowerCase())) continue;
    seen.add(raw.toLowerCase());
    const sep = raw.match(/^([^:/]+)[:/](.+)$/);
    if (sep) out.push({ raw, vendor: sep[1].trim(), product: sep[2].trim() || undefined });
    else {
      const [vendor, ...rest] = raw.split(' ');
      out.push({ raw, vendor, product: rest.join(' ') || undefined });
    }
  }
  return out;
}

export function kevMatchesItem(k, item) {
  const v = normalizeTerm(item.vendor);
  if (!v) return false;
  const vendorHay = normalizeTerm(k.vendorProject || '');
  const productHay = normalizeTerm(`${k.product || ''} ${k.vulnerabilityName || ''}`);
  if (!item.product) return vendorHay.includes(v) || productHay.includes(v);
  return vendorHay.includes(v) && productHay.includes(normalizeTerm(item.product));
}

/**
 * KEV entries for the feed: matching the stack (or all of them when the stack
 * is empty), newest first. `sinceDays` bounds dateAdded so the feed stays small.
 */
export function selectKev(vulns, stack, now, sinceDays) {
  const cutoff = now.getTime() - sinceDays * DAY;
  return (Array.isArray(vulns) ? vulns : [])
    .filter(k => k && /^CVE-\d{4}-\d{4,}$/.test(k.cveID) && Date.parse(k.dateAdded) >= cutoff)
    .filter(k => !stack.length || stack.some(i => kevMatchesItem(k, i)))
    .sort((a, b) => String(b.dateAdded).localeCompare(String(a.dateAdded)) || String(b.cveID).localeCompare(String(a.cveID)));
}

// ---------------------------------------------------------------- iCalendar
function icsText(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** RFC 5545 line folding: at most 75 octets per line, continuation starts with a space. */
export function foldLine(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '';
  let curBytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const limit = parts.length ? 74 : 75;
    if (curBytes + b > limit) {
      parts.push(cur);
      cur = '';
      curBytes = 0;
    }
    cur += ch;
    curBytes += b;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

const ymd = d => String(d).slice(0, 10).replace(/-/g, '');
const stamp = now => now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function nextDay(dateStr) {
  const t = Date.parse(`${String(dateStr).slice(0, 10)}T00:00:00Z`) + DAY;
  return new Date(t).toISOString().slice(0, 10);
}

export function buildIcs(entries, { now, label, origin }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Thor CTI//KEV deadlines//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(`Thor · KEV patch deadlines${label ? ` · ${label}` : ''}`)}`,
    'X-WR-CALDESC:CISA Known Exploited Vulnerabilities remediation due dates (BOD 22-01)',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
  ];
  for (const k of entries) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(String(k.dueDate))) continue;
    const rw = k.knownRansomwareCampaignUse === 'Known';
    lines.push(
      'BEGIN:VEVENT',
      `UID:${k.cveID}-due@thor-kev`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${ymd(k.dueDate)}`,
      `DTEND;VALUE=DATE:${ymd(nextDay(k.dueDate))}`,
      `SUMMARY:${icsText(`${rw ? '🔴 ' : ''}Patch due: ${k.cveID} · ${k.vendorProject} ${k.product}`)}`,
      `DESCRIPTION:${icsText(
        [
          k.vulnerabilityName,
          '',
          k.shortDescription,
          '',
          `Required action: ${k.requiredAction}`,
          `Added to KEV: ${k.dateAdded}${rw ? ' · known ransomware use' : ''}`,
          '',
          `${origin}/vulnerabilities?q=${k.cveID}`,
        ].join('\n'),
      )}`,
      `URL:https://nvd.nist.gov/vuln/detail/${k.cveID}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsText(`KEV deadline tomorrow: ${k.cveID}`)}`,
      'TRIGGER:-P1D',
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------- RSS 2.0
export function xml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
    // strip characters XML 1.0 forbids
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

export function buildRss(entries, { now, label, origin, selfUrl }) {
  const items = entries.slice(0, 100).map(k => {
    const rw = k.knownRansomwareCampaignUse === 'Known';
    const pub = new Date(`${String(k.dateAdded).slice(0, 10)}T00:00:00Z`).toUTCString();
    return [
      '<item>',
      `<title>${xml(`${rw ? '[RANSOMWARE] ' : ''}${k.cveID}: ${k.vendorProject} ${k.product}: ${k.vulnerabilityName}`)}</title>`,
      `<link>${xml(`https://nvd.nist.gov/vuln/detail/${k.cveID}`)}</link>`,
      `<guid isPermaLink="false">${xml(`thor-kev-${k.cveID}`)}</guid>`,
      `<pubDate>${pub}</pubDate>`,
      `<category>${xml(k.vendorProject)}</category>`,
      `<description>${xml(`${k.shortDescription}\n\nRequired action: ${k.requiredAction}\nCISA due date: ${k.dueDate}${rw ? '\nKnown ransomware campaign use.' : ''}`)}</description>`,
      '</item>',
    ].join('');
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '<channel>',
    `<title>${xml(`Thor · newly exploited vulnerabilities${label ? ` · ${label}` : ''}`)}</title>`,
    `<link>${xml(origin)}/stack</link>`,
    `<atom:link href="${xml(selfUrl)}" rel="self" type="application/rss+xml"/>`,
    '<description>CISA Known Exploited Vulnerabilities, filtered to your stack. Served by Thor.</description>',
    '<language>en</language>',
    '<ttl>360</ttl>',
    `<lastBuildDate>${now.toUTCString()}</lastBuildDate>`,
    ...items,
    '</channel>',
    '</rss>',
    '',
  ].join('\n');
}

export function stackLabel(stack) {
  if (!stack.length) return '';
  const names = stack.slice(0, 3).map(i => i.raw);
  return names.join(', ') + (stack.length > 3 ? ` +${stack.length - 3}` : '');
}
