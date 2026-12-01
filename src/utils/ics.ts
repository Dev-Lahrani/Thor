// ============================================================
// Thor — remediation deadlines as an iCalendar (.ics) file
// One all-day event per KEV due date (BOD 22-01), with a reminder the day
// before. Import into Google Calendar / Outlook / Apple Calendar and the
// patch deadlines for your stack show up next to your meetings.
// RFC 5545: CRLF line endings, 75-octet folding, TEXT escaping.
// ============================================================

import type { KevEntry } from '../types';

export interface IcsDeadline {
  kev: KevEntry;
  /** Extra context for the description, e.g. "SSVC: Act · in your stack: citrix" */
  note?: string;
}

/** Escape a TEXT value (RFC 5545 §3.3.11). */
export function icsEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Fold a content line to ≤75 octets, continuation lines start with a space. */
export function icsFold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let curBytes = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines lose one octet to the leading space
    if (curBytes + n > limit) {
      out.push(cur);
      cur = '';
      curBytes = 0;
    }
    cur += ch;
    curBytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

function ymd(date: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}

function nextDay(ymdStr: string): string {
  const d = new Date(Date.UTC(+ymdStr.slice(0, 4), +ymdStr.slice(4, 6) - 1, +ymdStr.slice(6, 8) + 1));
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

function stamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function buildIcs(items: IcsDeadline[], now: Date = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Thor//KEV remediation deadlines//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Thor — KEV deadlines',
  ];
  const seen = new Set<string>();
  for (const { kev, note } of items) {
    const day = ymd(kev.dueDate);
    if (!day || seen.has(kev.cveID)) continue;
    seen.add(kev.cveID);
    const rw = kev.knownRansomwareCampaignUse === 'Known' ? ' [ransomware]' : '';
    const desc = [
      `${kev.vendorProject} ${kev.product} — ${kev.vulnerabilityName}`,
      note,
      `Required action: ${kev.requiredAction}`,
      `Added to CISA KEV: ${kev.dateAdded}`,
      `https://nvd.nist.gov/vuln/detail/${kev.cveID}`,
    ]
      .filter(Boolean)
      .join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${kev.cveID.toLowerCase()}-kev-due@thor`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${day}`,
      `DTEND;VALUE=DATE:${nextDay(day)}`,
      `SUMMARY:${icsEscape(`Patch due: ${kev.cveID} ${kev.vendorProject} ${kev.product}${rw}`)}`,
      `DESCRIPTION:${icsEscape(desc)}`,
      `URL:https://nvd.nist.gov/vuln/detail/${kev.cveID}`,
      'CATEGORIES:Security,CISA KEV',
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsEscape(`${kev.cveID} remediation due tomorrow`)}`,
      'TRIGGER:-P1D',
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  // Last line of defence: no raw CR/LF may survive inside a content line
  // (TEXT values are escaped above; this also covers UID/DT*/URL lines).
  return lines.map(l => icsFold(l.replace(/[\r\n]+/g, ' '))).join('\r\n') + '\r\n';
}

/** Trigger a browser download of the calendar. */
export function downloadIcs(ics: string, filename = 'thor-kev-deadlines.ics'): void {
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
