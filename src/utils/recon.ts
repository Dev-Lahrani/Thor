// ============================================================
// Thor — Exposure Scan
// Grades the passive recon returned by /api/recon (functions/api/recon.js)
// and turns the edge's own response headers into stack terms that are joined
// with the CISA KEV catalog. Pure + unit-tested.
// ============================================================

import type { KevEntry } from '../types';
import { kevMatchesItem, parseStack } from './stack';

export interface ReconSource<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface ReconCt {
  total: number;
  names: Array<{ name: string; seen: string }>;
}

export interface ReconDns {
  a: string[];
  aaaa: string[];
  mx: string[];
  caa: string[];
  spf: string[];
  dmarc: string[];
  dnssec: boolean;
}

export interface ReconHttp {
  status: number;
  headers: Record<string, string>;
  cookies: string[];
}

export interface ReconResult {
  domain: string;
  scannedAt: string;
  ct: ReconSource<ReconCt>;
  dns: ReconSource<ReconDns>;
  http: ReconSource<ReconHttp>;
}

export interface Finding {
  ok: boolean;
  label: string;
  detail: string;
  /** points lost */
  cost: number;
}

export interface Grade {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  findings: Finding[];
}

const BLOCKED_SUFFIXES = ['.local', '.localhost', '.internal', '.lan', '.home', '.corp', '.arpa', '.test', '.invalid', '.example'];

/** Same rules as normalizeDomain() in functions/api/recon.js. */
export function normalizeDomain(input: string): string | null {
  let d = input.trim().toLowerCase();
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  if (d.startsWith('*.')) d = d.slice(2);
  if (d.length < 4 || d.length > 253 || !d.includes('.')) return null;
  if (/^[\d.]+$/.test(d) || d.includes(':')) return null;
  const labels = d.split('.');
  if (!labels.every(l => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return null;
  if (/^\d+$/.test(labels[labels.length - 1])) return null;
  if (BLOCKED_SUFFIXES.some(s => d.endsWith(s))) return null;
  return d;
}

export function letter(score: number): Grade['grade'] {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function grade(findings: Finding[]): Grade {
  const score = Math.max(0, 100 - findings.reduce((s, f) => s + f.cost, 0));
  return { score, grade: letter(score), findings };
}

export function gradeDns(dns: ReconDns): Grade {
  const f: Finding[] = [];
  const spf = dns.spf[0];
  if (!spf) f.push({ ok: false, label: 'SPF', detail: 'No SPF record: anyone can send mail as this domain', cost: 20 });
  else if (/[+?]all\b/i.test(spf) || !/all\b/i.test(spf)) f.push({ ok: false, label: 'SPF', detail: `Permissive SPF (${spf.slice(0, 80)})`, cost: 15 });
  else if (dns.spf.length > 1) f.push({ ok: false, label: 'SPF', detail: 'Multiple SPF records (RFC 7208 PermError)', cost: 10 });
  else f.push({ ok: true, label: 'SPF', detail: /-all\b/i.test(spf) ? 'Hard fail (-all)' : 'Soft fail (~all)', cost: 0 });

  const dmarc = dns.dmarc[0];
  const policy = dmarc?.match(/\bp=(\w+)/i)?.[1]?.toLowerCase();
  if (!dmarc) f.push({ ok: false, label: 'DMARC', detail: 'No DMARC record: spoofed mail is not rejected', cost: 25 });
  else if (policy === 'none' || !policy) f.push({ ok: false, label: 'DMARC', detail: 'DMARC p=none (monitor only, spoofing still delivered)', cost: 12 });
  else f.push({ ok: true, label: 'DMARC', detail: `Policy p=${policy}`, cost: 0 });

  f.push(dns.dnssec
    ? { ok: true, label: 'DNSSEC', detail: 'Signed (DS record at the parent)', cost: 0 }
    : { ok: false, label: 'DNSSEC', detail: 'Not signed: answers can be spoofed in transit', cost: 10 });
  f.push(dns.caa.length
    ? { ok: true, label: 'CAA', detail: dns.caa.slice(0, 3).join(' · '), cost: 0 }
    : { ok: false, label: 'CAA', detail: 'No CAA: any CA may issue certificates for this domain', cost: 5 });
  if (!dns.a.length && !dns.aaaa.length) f.push({ ok: false, label: 'Address', detail: 'Apex has no A/AAAA record', cost: 0 });
  return grade(f);
}

const HSTS_MIN = 15_552_000; // 180 days

export function gradeHeaders(http: ReconHttp): Grade {
  const h = http.headers;
  const f: Finding[] = [];
  const hsts = h['strict-transport-security'];
  const maxAge = Number(hsts?.match(/max-age=(\d+)/i)?.[1] ?? 0);
  if (!hsts) f.push({ ok: false, label: 'HSTS', detail: 'Missing: first visits can be downgraded to HTTP', cost: 25 });
  else if (maxAge < HSTS_MIN) f.push({ ok: false, label: 'HSTS', detail: `max-age ${maxAge}s is under 180 days`, cost: 10 });
  else f.push({ ok: true, label: 'HSTS', detail: `${Math.round(maxAge / 86400)} days${/preload/i.test(hsts) ? ', preload' : ''}`, cost: 0 });

  const csp = h['content-security-policy'];
  f.push(csp
    ? { ok: !/'unsafe-inline'|'unsafe-eval'/.test(csp), label: 'CSP', detail: /'unsafe-inline'|'unsafe-eval'/.test(csp) ? 'Present but allows unsafe-inline/eval' : 'Present', cost: /'unsafe-inline'|'unsafe-eval'/.test(csp) ? 8 : 0 }
    : { ok: false, label: 'CSP', detail: 'Missing: no second line of defence against XSS', cost: 20 });

  const framing = h['x-frame-options'] || (csp && /frame-ancestors/i.test(csp));
  f.push(framing
    ? { ok: true, label: 'Clickjacking', detail: h['x-frame-options'] ? `X-Frame-Options ${h['x-frame-options']}` : 'CSP frame-ancestors', cost: 0 }
    : { ok: false, label: 'Clickjacking', detail: 'Can be framed by any site', cost: 15 });
  f.push(/nosniff/i.test(h['x-content-type-options'] ?? '')
    ? { ok: true, label: 'MIME sniffing', detail: 'nosniff', cost: 0 }
    : { ok: false, label: 'MIME sniffing', detail: 'X-Content-Type-Options missing', cost: 10 });
  f.push(h['referrer-policy']
    ? { ok: true, label: 'Referrer', detail: h['referrer-policy'], cost: 0 }
    : { ok: false, label: 'Referrer', detail: 'Referrer-Policy missing: full URLs may leak', cost: 5 });
  f.push(h['permissions-policy']
    ? { ok: true, label: 'Permissions', detail: 'Permissions-Policy set', cost: 0 }
    : { ok: false, label: 'Permissions', detail: 'Permissions-Policy missing', cost: 5 });

  const leaks = ['server', 'x-powered-by', 'x-aspnet-version'].filter(k => /\d+\.\d+/.test(h[k] ?? ''));
  if (leaks.length) f.push({ ok: false, label: 'Version leak', detail: leaks.map(k => `${k}: ${h[k]}`).join(' · '), cost: 10 });
  return grade(f);
}

export interface Fingerprint {
  /** Display name */
  tech: string;
  /** Stack Watch line, matched against KEV with kevMatchesItem */
  stackLine: string;
  /** What gave it away */
  evidence: string;
}

interface Rule {
  tech: string;
  stackLine: string;
  test: (h: Record<string, string>, cookies: string[]) => string | null;
}

const hdr = (name: string, re: RegExp) => (h: Record<string, string>) => (h[name] && re.test(h[name]) ? `${name}: ${h[name]}` : null);
const cookie = (re: RegExp) => (_h: Record<string, string>, c: string[]) => {
  const hit = c.find(n => re.test(n));
  return hit ? `cookie ${hit}` : null;
};
const any = (...tests: Array<Rule['test']>): Rule['test'] => (h, c) => tests.reduce<string | null>((r, t) => r ?? t(h, c), null);

const RULES: Rule[] = [
  { tech: 'F5 BIG-IP', stackLine: 'f5: big-ip', test: any(cookie(/^BIGipServer/i), hdr('server', /big-?ip/i)) },
  { tech: 'Citrix NetScaler / ADC', stackLine: 'citrix', test: any(cookie(/^NSC_/), hdr('via', /NS-CACHE/i), hdr('server', /netscaler|citrix/i)) },
  { tech: 'Fortinet', stackLine: 'fortinet', test: any(hdr('server', /forti/i), cookie(/^(FGTServer|APSCOOKIE)/i)) },
  { tech: 'Ivanti / Pulse Connect Secure', stackLine: 'ivanti', test: any(cookie(/^(DSID|DSSignInURL|DSLastAccess)$/), hdr('server', /pulse secure|ivanti/i)) },
  { tech: 'Palo Alto GlobalProtect', stackLine: 'palo alto networks: pan-os', test: any(cookie(/^PANGP/i), hdr('server', /globalprotect|pan-os/i)) },
  { tech: 'SonicWall', stackLine: 'sonicwall', test: hdr('server', /sonicwall/i) },
  { tech: 'Microsoft Exchange / OWA', stackLine: 'microsoft: exchange server', test: any(hdr('x-owa-version', /./), cookie(/^(X-OWA-CANARY|OutlookSession)$/i)) },
  { tech: 'Microsoft IIS', stackLine: 'microsoft: internet information services', test: hdr('server', /microsoft-iis/i) },
  { tech: 'ASP.NET', stackLine: 'microsoft: .net framework', test: any(hdr('x-aspnet-version', /./), hdr('x-powered-by', /asp\.net/i), cookie(/^ASP\.NET_SessionId$/i)) },
  { tech: 'Apache Tomcat', stackLine: 'apache: tomcat', test: any(hdr('server', /tomcat|coyote/i), cookie(/^JSESSIONID$/)) },
  { tech: 'Apache HTTP Server', stackLine: 'apache: http server', test: (h) => (h.server && /^apache(\/|$|\s)/i.test(h.server) && !/tomcat|coyote/i.test(h.server) ? `server: ${h.server}` : null) },
  { tech: 'nginx', stackLine: 'nginx', test: hdr('server', /^nginx/i) },
  { tech: 'OpenResty', stackLine: 'openresty', test: hdr('server', /openresty/i) },
  { tech: 'LiteSpeed', stackLine: 'litespeed', test: hdr('server', /litespeed/i) },
  { tech: 'Eclipse Jetty', stackLine: 'eclipse: jetty', test: hdr('server', /jetty/i) },
  { tech: 'Atlassian Confluence', stackLine: 'atlassian: confluence', test: any(hdr('x-confluence-request-time', /./), cookie(/^confluence/i)) },
  { tech: 'Jenkins', stackLine: 'jenkins', test: any(hdr('x-jenkins', /./), cookie(/^JSESSIONID\.[0-9a-f]+$/)) },
  { tech: 'GitLab', stackLine: 'gitlab', test: cookie(/^_gitlab_session$/) },
  { tech: 'Zimbra', stackLine: 'synacor: zimbra', test: cookie(/^ZM_(TEST|AUTH_TOKEN)$/) },
  { tech: 'PHP', stackLine: 'php', test: any(hdr('x-powered-by', /php/i), cookie(/^PHPSESSID$/)) },
  { tech: 'WordPress', stackLine: 'wordpress', test: any(hdr('x-generator', /wordpress/i), cookie(/^wordpress_/)) },
  { tech: 'Drupal', stackLine: 'drupal', test: any(hdr('x-generator', /drupal/i), cookie(/^SSESS[0-9a-f]+$/)) },
  { tech: 'Express (Node.js)', stackLine: 'express', test: hdr('x-powered-by', /express/i) },
  { tech: 'Cloudflare', stackLine: 'cloudflare', test: any(hdr('server', /cloudflare/i), cookie(/^__cf/)) },
  { tech: 'Akamai', stackLine: 'akamai', test: hdr('server', /akamai/i) },
];

export function fingerprint(http: ReconHttp): Fingerprint[] {
  const h: Record<string, string> = {};
  for (const [k, v] of Object.entries(http.headers)) h[k.toLowerCase()] = v;
  const out: Fingerprint[] = [];
  for (const r of RULES) {
    const evidence = r.test(h, http.cookies);
    if (evidence) out.push({ tech: r.tech, stackLine: r.stackLine, evidence });
  }
  return out;
}

export interface ExposedTech extends Fingerprint {
  kev: KevEntry[];
  ransomware: number;
}

export function matchKev(fps: Fingerprint[], kevAll: KevEntry[]): ExposedTech[] {
  return fps
    .map(fp => {
      const item = parseStack(fp.stackLine)[0];
      const kev = item ? kevAll.filter(k => kevMatchesItem(k, item)).sort((a, b) => b.dateAdded.localeCompare(a.dateAdded)) : [];
      return { ...fp, kev, ransomware: kev.filter(k => k.knownRansomwareCampaignUse === 'Known').length };
    })
    .sort((a, b) => b.kev.length - a.kev.length);
}

export function reconMarkdown(r: ReconResult, dnsGrade: Grade | null, httpGrade: Grade | null, exposed: ExposedTech[]): string {
  const lines: string[] = [`# Exposure Scan: ${r.domain}`, '', `_Scanned ${r.scannedAt} with Thor (passive: CT logs, public DNS, one HTTPS GET)._`, ''];
  const section = (title: string, g: Grade | null, err?: string) => {
    lines.push(`## ${title}${g ? `: ${g.grade} (${g.score}/100)` : ''}`);
    if (!g) lines.push(`- unavailable${err ? ` (${err})` : ''}`);
    else for (const f of g.findings) lines.push(`- ${f.ok ? '✅' : '❌'} **${f.label}**: ${f.detail}`);
    lines.push('');
  };
  section('DNS & mail', dnsGrade, r.dns.error);
  section('Edge headers', httpGrade, r.http.error);
  lines.push('## Exposed technology');
  if (!exposed.length) lines.push('- Nothing fingerprinted from response headers');
  for (const e of exposed) {
    lines.push(`- **${e.tech}** (${e.evidence}): ${e.kev.length} CISA KEV entries${e.ransomware ? `, ${e.ransomware} used by ransomware` : ''}`);
    for (const k of e.kev.slice(0, 5)) lines.push(`  - ${k.cveID} (${k.dateAdded}): ${k.vulnerabilityName}`);
  }
  lines.push('', '## Attack surface (Certificate Transparency)');
  if (!r.ct.ok || !r.ct.data) lines.push(`- unavailable${r.ct.error ? ` (${r.ct.error})` : ''}`);
  else {
    lines.push(`- ${r.ct.data.total} hostnames with unexpired certificates`);
    for (const n of r.ct.data.names.slice(0, 25)) lines.push(`  - ${n.name} (${n.seen})`);
  }
  return lines.join('\n') + '\n';
}
