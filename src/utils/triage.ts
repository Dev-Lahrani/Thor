// ============================================================
// Thor — paste-in triage
// Extract indicators from arbitrary text (logs, emails, reports, chat),
// re-fang defanged forms, and match them against the live feeds.
// Runs entirely client-side — nothing pasted ever leaves the browser.
// ============================================================

import type { CveRecord, IocIndicator, KevEntry } from '../types';
import { detectLookalike, LOOKALIKE_LABEL } from './lookalike';
import { dgaScore, DGA_THRESHOLD } from './dga';

export type ExtractedKind = 'ipv4' | 'url' | 'domain' | 'cve' | 'md5' | 'sha1' | 'sha256';

export interface ExtractedIndicator {
  kind: ExtractedKind;
  /** Normalised (re-fanged, lower-cased where case-insensitive) value */
  value: string;
  /** How many times it appeared in the input */
  count: number;
}

// ------------------------------------------------------------
// Re-fanging
// ------------------------------------------------------------
/** Undo common defanging so `hxxps[://]evil[.]com` and `1[.]2[.]3[.]4` match. */
export function refang(text: string): string {
  return text
    .replace(/\b(h[xX]{2}p)(s?)\b/g, (_m, _h, s: string) => `http${s}`)
    .replace(/\[(:\/\/)\]|\((:\/\/)\)/g, '://')
    .replace(/\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\)/gi, '.')
    .replace(/\[@\]|\[at\]/gi, '@')
    .replace(/\[:\]/g, ':');
}

// ------------------------------------------------------------
// Extraction
// ------------------------------------------------------------
const OCTET = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4_RE = new RegExp(`(?<![\\d.])${OCTET}(?:\\.${OCTET}){3}(?![\\d.])`, 'g');
const URL_RE = /\bhttps?:\/\/[^\s"'<>`)\]}]+/gi;
const CVE_RE = /\bCVE-\d{4}-\d{4,7}\b/gi;
const SHA256_RE = /\b[a-f0-9]{64}\b/gi;
const SHA1_RE = /\b[a-f0-9]{40}\b/gi;
const MD5_RE = /\b[a-f0-9]{32}\b/gi;
// Conservative domain matcher: labels + a TLD of 2–24 letters. File-like
// suffixes are filtered below so "report.pdf" or "app.js" aren't domains.
const DOMAIN_RE = /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b/gi;
const NOT_TLDS = new Set([
  'js', 'ts', 'tsx', 'jsx', 'py', 'rb', 'go', 'rs', 'java', 'json', 'yaml', 'yml', 'xml', 'html', 'htm',
  'css', 'md', 'txt', 'log', 'csv', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'png', 'jpg', 'jpeg', 'gif',
  'svg', 'exe', 'dll', 'sys', 'bat', 'ps', 'sh', 'zip', 'gz', 'tar', 'rar', 'conf', 'ini', 'cfg', 'tmp',
  'bak', 'old', 'swp', 'lock', 'php', 'asp', 'aspx', 'jsp',
]);

function stripTrailingPunct(url: string): string {
  return url.replace(/[.,;:!?]+$/, '');
}

export function hostFromUrl(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Extract unique indicators from free text, after re-fanging. */
export function extractIndicators(input: string): ExtractedIndicator[] {
  const text = refang(input);
  const found = new Map<string, ExtractedIndicator>();
  const add = (kind: ExtractedKind, value: string) => {
    const key = `${kind}:${value}`;
    const hit = found.get(key);
    if (hit) hit.count++;
    else found.set(key, { kind, value, count: 1 });
  };

  const urlHosts = new Set<string>();
  for (const m of text.matchAll(URL_RE)) {
    const url = stripTrailingPunct(m[0]);
    add('url', url);
    const host = hostFromUrl(url);
    if (host) urlHosts.add(host);
  }

  for (const m of text.matchAll(IPV4_RE)) add('ipv4', m[0]);
  for (const m of text.matchAll(CVE_RE)) add('cve', m[0].toUpperCase());

  // Hashes: longest first, and blank them out so a sha256 isn't also read as md5
  let hashText = text;
  for (const [kind, re] of [['sha256', SHA256_RE], ['sha1', SHA1_RE], ['md5', MD5_RE]] as const) {
    for (const m of hashText.matchAll(re)) add(kind, m[0].toLowerCase());
    hashText = hashText.replace(re, ' ');
  }

  for (const m of text.matchAll(DOMAIN_RE)) {
    const d = m[0].toLowerCase();
    const tld = d.slice(d.lastIndexOf('.') + 1);
    if (NOT_TLDS.has(tld)) continue;
    if (urlHosts.has(d)) continue; // already represented by its URL
    if (/^\d+(\.\d+)+$/.test(d)) continue; // IPs are handled above
    add('domain', d);
  }

  const order: ExtractedKind[] = ['cve', 'ipv4', 'url', 'domain', 'sha256', 'sha1', 'md5'];
  return [...found.values()].sort(
    (a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.count - a.count || a.value.localeCompare(b.value),
  );
}

// ------------------------------------------------------------
// Matching
// ------------------------------------------------------------
export type Verdict = 'malicious' | 'suspicious' | 'exploited' | 'known' | 'internal' | 'unknown';

export interface TriageResult extends ExtractedIndicator {
  verdict: Verdict;
  /** Human-readable reason, e.g. "Feodo C2 — QakBot" */
  detail: string;
}

export function isPrivateIpv4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    a >= 224 // multicast / reserved
  );
}

export interface TriageContext {
  iocs: IocIndicator[];
  kev: KevEntry[];
  cves: CveRecord[];
}

export const VERDICT_RANK: Record<Verdict, number> = {
  malicious: 0,
  exploited: 1,
  suspicious: 2,
  known: 3,
  internal: 4,
  unknown: 5,
};

/**
 * Offline heuristics for hosts the feeds don't know: brand impersonation and
 * machine-generated (DGA) names. Returns a suspicious verdict or null.
 */
export function hostHeuristics(host: string): { verdict: Verdict; detail: string } | null {
  const look = detectLookalike(host);
  if (look) {
    return {
      verdict: 'suspicious',
      detail: look.kind === 'punycode'
        ? 'Internationalised (punycode) name — check for look-alike characters'
        : `Impersonates ${look.legit} — ${LOOKALIKE_LABEL[look.kind]} ("${look.token}")`,
    };
  }
  const dga = dgaScore(host);
  if (dga.score >= DGA_THRESHOLD) {
    return { verdict: 'suspicious', detail: `Looks machine-generated (DGA): ${dga.reasons.join(', ')}` };
  }
  return null;
}

export function triage(indicators: ExtractedIndicator[], ctx: TriageContext): TriageResult[] {
  const byIp = new Map<string, IocIndicator>();
  const phishUrls = new Map<string, IocIndicator>();
  const phishHosts = new Map<string, IocIndicator>();
  for (const i of ctx.iocs) {
    if (i.type === 'phishing-url') {
      phishUrls.set(i.value.toLowerCase().replace(/\/$/, ''), i);
      const host = hostFromUrl(i.value);
      if (host) phishHosts.set(host, i);
    } else {
      // A C2 listing outranks an attack-source listing for the same IP
      const prev = byIp.get(i.value);
      if (!prev || i.type === 'c2-ip') byIp.set(i.value, i);
    }
  }
  const kevById = new Map(ctx.kev.map(k => [k.cveID.toUpperCase(), k]));
  const cveById = new Map(ctx.cves.map(c => [c.id.toUpperCase(), c]));

  const results = indicators.map((ind): TriageResult => {
    switch (ind.kind) {
      case 'ipv4': {
        const hit = byIp.get(ind.value);
        if (hit?.type === 'c2-ip') return { ...ind, verdict: 'malicious', detail: `${hit.source} C2 — ${hit.threat}` };
        if (hit) return { ...ind, verdict: 'suspicious', detail: `${hit.source} attack source${hit.eventCount ? ` (${hit.eventCount.toLocaleString()} attacks)` : ''}` };
        if (isPrivateIpv4(ind.value)) return { ...ind, verdict: 'internal', detail: 'Private / reserved range' };
        return { ...ind, verdict: 'unknown', detail: 'Not in current feeds' };
      }
      case 'url': {
        const hit = phishUrls.get(ind.value.toLowerCase().replace(/\/$/, ''));
        if (hit) return { ...ind, verdict: 'malicious', detail: `${hit.source} phishing URL` };
        const host = hostFromUrl(ind.value);
        const hostHit = host ? phishHosts.get(host) : undefined;
        if (hostHit) return { ...ind, verdict: 'suspicious', detail: `Host serves ${hostHit.source} phishing` };
        const ipHit = host ? byIp.get(host) : undefined;
        if (ipHit) return { ...ind, verdict: ipHit.type === 'c2-ip' ? 'malicious' : 'suspicious', detail: `Host is ${ipHit.source} ${ipHit.type === 'c2-ip' ? `C2 — ${ipHit.threat}` : 'attack source'}` };
        const urlHeur = host && !/^\d+(\.\d+){3}$/.test(host) ? hostHeuristics(host) : null;
        if (urlHeur) return { ...ind, ...urlHeur };
        return { ...ind, verdict: 'unknown', detail: 'Not in current feeds' };
      }
      case 'domain': {
        const hit = phishHosts.get(ind.value);
        if (hit) return { ...ind, verdict: 'suspicious', detail: `Domain serves ${hit.source} phishing` };
        const heur = hostHeuristics(ind.value);
        if (heur) return { ...ind, ...heur };
        return { ...ind, verdict: 'unknown', detail: 'Not in current feeds' };
      }
      case 'cve': {
        const k = kevById.get(ind.value);
        if (k) {
          const rw = k.knownRansomwareCampaignUse === 'Known' ? ' · ransomware' : '';
          return { ...ind, verdict: 'exploited', detail: `CISA KEV — ${k.vendorProject} ${k.product}${rw}` };
        }
        const c = cveById.get(ind.value);
        if (c) return { ...ind, verdict: 'known', detail: `NVD CVSS ${c.cvssScore.toFixed(1)} (${c.severity})` };
        return { ...ind, verdict: 'unknown', detail: 'Not in CISA KEV or the 3-day NVD window' };
      }
      default:
        return { ...ind, verdict: 'unknown', detail: 'Hash — check in your EDR / sandbox' };
    }
  });

  return results.sort((a, b) => VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict]);
}

// ------------------------------------------------------------
// Hits → indicators (for the Sigma / Suricata builders)
// ------------------------------------------------------------

/**
 * Turn malicious/suspicious triage results into IocIndicator records so the
 * existing detection builders can emit rules for them. IPs flagged as C2
 * become c2-ip; other flagged IPs attacker-ip; URLs and domains phishing-url
 * (domains as https://<domain>/ so the host is extracted).
 */
export function triageHitsToIocs(results: TriageResult[]): IocIndicator[] {
  const out: IocIndicator[] = [];
  for (const r of results) {
    if (r.verdict !== 'malicious' && r.verdict !== 'suspicious') continue;
    const base = { id: `triage-${r.kind}-${r.value}`, threat: r.detail.slice(0, 80), source: 'Triage' as const, confidence: r.verdict === 'malicious' ? 'high' as const : 'medium' as const };
    if (r.kind === 'ipv4') out.push({ ...base, type: /\bC2\b/.test(r.detail) ? 'c2-ip' : 'attacker-ip', value: r.value });
    else if (r.kind === 'url') out.push({ ...base, type: 'phishing-url', value: r.value });
    else if (r.kind === 'domain') out.push({ ...base, type: 'phishing-url', value: `https://${r.value}/` });
  }
  return out;
}
