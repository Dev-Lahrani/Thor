// Exposure Scan backend (Cloudflare Pages Function): GET /api/recon?domain=example.com
//
// Passive, key-free reconnaissance of one domain:
//   - Certificate Transparency (crt.sh) → subdomains that ever had a certificate
//   - DNS over HTTPS (cloudflare-dns.com) → A/AAAA/MX/TXT/DMARC/CAA/DS
//   - one GET of https://<domain>/ (redirects NOT followed, body never read)
//     → status + response headers for the edge-posture grade and fingerprinting
//
// Safety: the domain is validated as a public DNS name (no IP literals, no
// single-label or internal names). Only the three fixed services above are
// contacted, and the only request to the target is the single GET above.
// Complete results are edge-cached per domain for an hour, so the endpoint can't be
// used to hammer a target. Mirrors the validation in src/utils/recon.ts.

const TIMEOUT_MS = 8000;
const CRT_TIMEOUT_MS = 15000;
const MAX_SUBDOMAINS = 200;
const MAX_CRT_BYTES = 3 * 1024 * 1024;
const CACHE_TTL_S = 3600;

const BLOCKED_SUFFIXES = ['.local', '.localhost', '.internal', '.lan', '.home', '.corp', '.arpa', '.test', '.invalid', '.example'];
const KEPT_HEADERS = [
  'server', 'x-powered-by', 'strict-transport-security', 'content-security-policy',
  'x-frame-options', 'x-content-type-options', 'referrer-policy', 'permissions-policy',
  'location', 'x-aspnet-version', 'x-owa-version', 'x-jenkins', 'x-confluence-request-time',
  'x-generator', 'via',
];

export function normalizeDomain(input) {
  if (typeof input !== 'string') return null;
  let d = input.trim().toLowerCase();
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  if (d.startsWith('*.')) d = d.slice(2);
  if (d.length < 4 || d.length > 253) return null;
  if (!d.includes('.')) return null;
  if (/^[\d.]+$/.test(d) || d.includes(':')) return null; // IPv4/IPv6 literals
  const labels = d.split('.');
  for (const l of labels) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) return null;
  }
  if (/^\d+$/.test(labels[labels.length - 1])) return null;
  if (d === 'localhost' || BLOCKED_SUFFIXES.some(s => d.endsWith(s))) return null;
  return d;
}

function timed(url, init = {}, ms = TIMEOUT_MS) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
}

async function doh(name, type) {
  const res = await timed(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`, {
    headers: { accept: 'application/dns-json' },
  });
  if (!res.ok) throw new Error(`DoH ${res.status}`);
  const j = await res.json();
  const want = { A: 1, AAAA: 28, MX: 15, TXT: 16, CAA: 257, DS: 43 }[type];
  return (Array.isArray(j.Answer) ? j.Answer : [])
    .filter(a => a && a.type === want && typeof a.data === 'string')
    .map(a => a.data.replace(/^"|"$/g, '').replace(/"\s+"/g, '').slice(0, 500))
    .slice(0, 30);
}

async function scanDns(domain) {
  const [a, aaaa, mx, txt, dmarc, caa, ds] = await Promise.all([
    doh(domain, 'A'), doh(domain, 'AAAA'), doh(domain, 'MX'), doh(domain, 'TXT'),
    doh(`_dmarc.${domain}`, 'TXT'), doh(domain, 'CAA'), doh(domain, 'DS'),
  ]);
  return {
    a, aaaa, mx, caa,
    spf: txt.filter(t => /^v=spf1/i.test(t)),
    dmarc: dmarc.filter(t => /^v=dmarc1/i.test(t)),
    dnssec: ds.length > 0,
  };
}

async function scanCt(domain) {
  const res = await timed(`https://crt.sh/?q=${encodeURIComponent('%.' + domain)}&output=json&exclude=expired&deduplicate=Y`, {
    headers: { accept: 'application/json', 'user-agent': 'Thor-CTI-dashboard' },
  }, CRT_TIMEOUT_MS);
  if (!res.ok) throw new Error(`crt.sh ${res.status}`);
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_CRT_BYTES) throw new Error('crt.sh response too large');
  const rows = JSON.parse(new TextDecoder().decode(buf));
  if (!Array.isArray(rows)) throw new Error('crt.sh: unexpected format');
  const latest = new Map();
  for (const r of rows) {
    const when = typeof r?.not_before === 'string' ? r.not_before : '';
    for (const raw of String(r?.name_value ?? '').split('\n')) {
      const n = raw.trim().toLowerCase().replace(/^\*\./, '');
      if (!n || n.length > 253 || !(n === domain || n.endsWith('.' + domain))) continue;
      if (!/^[a-z0-9.-]+$/.test(n)) continue;
      if (!latest.has(n) || latest.get(n) < when) latest.set(n, when);
    }
  }
  const names = [...latest.entries()]
    .sort((x, y) => (y[1] > x[1] ? 1 : y[1] < x[1] ? -1 : x[0].localeCompare(y[0])))
    .map(([name, seen]) => ({ name, seen: seen.slice(0, 10) }));
  return { total: names.length, names: names.slice(0, MAX_SUBDOMAINS) };
}

async function scanHttp(domain) {
  const res = await timed(`https://${domain}/`, {
    method: 'GET',
    redirect: 'manual',
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; Thor-ExposureScan/1.0; passive)' },
  });
  const headers = {};
  for (const h of KEPT_HEADERS) {
    const v = res.headers.get(h);
    if (v) headers[h] = v.slice(0, 600);
  }
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
  const cookies = [...new Set(setCookies.map(c => String(c).split('=')[0].trim()).filter(c => /^[\w.$-]{1,64}$/.test(c)))].slice(0, 30);
  try { await res.body?.cancel(); } catch { /* ignore */ }
  return { status: res.status, headers, cookies };
}

function settle(p) {
  return p.then(data => ({ ok: true, data }), err => ({ ok: false, error: String(err?.message || err).slice(0, 200) }));
}

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', ...extra },
  });
}

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const domain = normalizeDomain(url.searchParams.get('domain') || '');
  if (!domain) return json({ error: 'Enter a public domain name, e.g. example.com' }, 400, { 'cache-control': 'no-store' });

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`https://recon.cache/${domain}`);
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const [ct, dns, http] = await Promise.all([settle(scanCt(domain)), settle(scanDns(domain)), settle(scanHttp(domain))]);
  // Only complete results are cached: crt.sh is often slow, and a cached
  // timeout would stop the user from simply retrying a minute later.
  const complete = ct.ok && dns.ok;
  const res = json(
    { domain, scannedAt: new Date().toISOString(), ct, dns, http },
    200,
    { 'cache-control': complete ? `public, max-age=${CACHE_TTL_S}` : 'no-store' },
  );
  if (cache && complete) await cache.put(cacheKey, res.clone());
  return res;
}
