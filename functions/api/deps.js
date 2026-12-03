// POST /api/deps: check a dependency list against OSV.dev, then attach
// EPSS for the CVE aliases. The browser parses the lockfile and sends only
// (ecosystem, name, version) or purl triples. Only fixed upstreams are called
// (api.osv.dev, api.first.org); nothing is stored.
//
// Cloudflare's free plan allows 50 subrequests per invocation: 1 OSV batch
// query + up to 47 advisory lookups + 1–2 EPSS calls.

const ECOSYSTEMS = new Set(['npm', 'PyPI', 'Go', 'crates.io', 'Packagist', 'RubyGems', 'Maven', 'NuGet']);
const MAX_DEPS = 1000;
const MAX_BODY = 512 * 1024;
const MAX_DETAILS = 46;
const TIMEOUT_MS = 12_000;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'cross-origin-resource-policy': 'same-origin',
      'x-robots-tag': 'noindex',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    },
  });
}

async function timed(url, init = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, headers: { 'user-agent': 'Thor-CTI-dashboard', ...(init.headers || {}) } });
  } finally {
    clearTimeout(t);
  }
}

const str = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f]/.test(v);

/** Validate one dependency; returns an OSV query or null. */
export function toQuery(d) {
  if (!d || typeof d !== 'object') return null;
  if (str(d.purl, 300) && /^pkg:[a-z]+\/[^\s]+@[^\s]+$/.test(d.purl)) return { package: { purl: d.purl } };
  if (ECOSYSTEMS.has(d.ecosystem) && str(d.name, 214) && str(d.version, 64)) {
    return { package: { name: d.name, ecosystem: d.ecosystem }, version: d.version };
  }
  return null;
}

/** Reduce an OSV advisory to what the page shows. */
export function summarise(v, depNames) {
  const aliases = (Array.isArray(v.aliases) ? v.aliases : []).filter(a => typeof a === 'string').slice(0, 20);
  const sev = typeof v.database_specific?.severity === 'string' ? v.database_specific.severity.toUpperCase() : undefined;
  const fixed = new Set();
  for (const a of Array.isArray(v.affected) ? v.affected : []) {
    if (depNames && a?.package?.name && !depNames.has(String(a.package.name).toLowerCase())) continue;
    for (const r of Array.isArray(a?.ranges) ? a.ranges : [])
      for (const e of Array.isArray(r?.events) ? r.events : []) if (typeof e?.fixed === 'string' && e.fixed.length < 64) fixed.add(e.fixed);
  }
  return {
    id: String(v.id).slice(0, 64),
    summary: String(v.summary || v.details || '').replace(/\s+/g, ' ').slice(0, 240),
    aliases,
    severity: sev && /^(LOW|MODERATE|MEDIUM|HIGH|CRITICAL)$/.test(sev) ? (sev === 'MODERATE' ? 'MEDIUM' : sev) : undefined,
    fixed: [...fixed].slice(0, 6),
    published: typeof v.published === 'string' ? v.published.slice(0, 10) : undefined,
  };
}

/** Package name as OSV advisories spell it (purl → name; Maven group:artifact). */
export function depName(d) {
  if (d.name) return d.name;
  const m = /^pkg:([a-z]+)\/([^@?#]+)@/.exec(d.purl || '');
  if (!m) return null;
  let name;
  try { name = decodeURIComponent(m[2]); } catch { return null; }
  return m[1] === 'maven' ? name.replace('/', ':') : name;
}

/**
 * Choose which advisories get a detail lookup: round-robin across packages,
 * so one package with dozens of advisories (old Django) can't use up the
 * whole budget and hide Log4Shell in another.
 */
export function pickDetails(idLists, max) {
  const out = [];
  const seen = new Set();
  for (let round = 0; out.length < max; round++) {
    let any = false;
    for (const ids of idLists) {
      if (round >= ids.length) continue;
      any = true;
      const id = ids[round];
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(id);
      if (out.length >= max) break;
    }
    if (!any) break;
  }
  return out;
}

export async function onRequestPost({ request }) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_BODY) return json({ error: 'Too large: send at most 1000 packages' }, 413);
  let body;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ error: 'Too large: send at most 1000 packages' }, 413);
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Expected JSON: {"deps": [...]}' }, 400);
  }
  const input = Array.isArray(body?.deps) ? body.deps.slice(0, MAX_DEPS) : [];
  const deps = [];
  const queries = [];
  for (const d of input) {
    const q = toQuery(d);
    if (!q) continue;
    deps.push(d.purl ? { purl: d.purl } : { ecosystem: d.ecosystem, name: d.name, version: d.version });
    queries.push(q);
  }
  if (!queries.length) return json({ error: 'No valid packages to check' }, 400);

  let batch;
  try {
    const res = await timed('https://api.osv.dev/v1/querybatch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ queries }),
    });
    if (!res.ok) return json({ error: `OSV.dev returned ${res.status}` }, 502);
    batch = await res.json();
  } catch {
    return json({ error: 'OSV.dev unreachable' }, 502);
  }

  const results = deps.map((dep, i) => ({
    dep,
    vulnIds: (batch?.results?.[i]?.vulns ?? []).map(v => String(v?.id || '')).filter(id => /^[A-Za-z0-9._:-]{3,64}$/.test(id)),
  }));
  const allIds = [...new Set(results.flatMap(r => r.vulnIds))];
  const depNames = new Set(deps.map(depName).filter(Boolean).map(n => n.toLowerCase()));

  const vulns = {};
  const detailIds = pickDetails(results.map(r => r.vulnIds), MAX_DETAILS);
  await Promise.all(
    detailIds.map(async id => {
      try {
        const res = await timed(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`);
        if (res.ok) vulns[id] = summarise(await res.json(), depNames.size ? depNames : null);
      } catch { /* leave it as a bare id */ }
    }),
  );

  const cves = [...new Set(Object.values(vulns).flatMap(v => [v.id, ...v.aliases]).filter(a => /^CVE-\d{4}-\d{4,}$/.test(a)))].slice(0, 200);
  const epss = {};
  for (let i = 0; i < cves.length; i += 100) {
    try {
      const res = await timed(`https://api.first.org/data/v1/epss?cve=${cves.slice(i, i + 100).join(',')}`);
      if (!res.ok) continue;
      const j = await res.json();
      for (const row of Array.isArray(j?.data) ? j.data : []) {
        const e = Number(row.epss);
        const p = Number(row.percentile);
        if (/^CVE-\d{4}-\d{4,}$/.test(row.cve) && Number.isFinite(e)) epss[row.cve] = { epss: e, percentile: Number.isFinite(p) ? p : 0 };
      }
    } catch { /* EPSS is optional */ }
  }

  return json({ results, vulns, epss, truncated: allIds.length > detailIds.length || input.length < (body?.deps?.length ?? 0) });
}
