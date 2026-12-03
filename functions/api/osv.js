// GET /api/osv?id=CVE-2021-44228: which open-source packages a CVE affects
// and the versions that fix it, from OSV.dev. Fetches the CVE record, then up
// to 8 aliased advisories (GHSA, PYSEC, …) that carry package data. Fixed
// upstream only; the id is strictly validated.

const ID_RE = /^(CVE-\d{4}-\d{4,7}|GHSA(-[23456789cfghjmpqrvwx]{4}){3})$/i;
const MAX_ALIASES = 8;

function json(body, status = 200, cache = 'public, max-age=3600') {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cache,
      'x-content-type-options': 'nosniff',
      'cross-origin-resource-policy': 'same-origin',
      'x-robots-tag': 'noindex',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    },
  });
}

async function get(id) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`, {
      signal: ctrl.signal,
      headers: { 'user-agent': 'Thor-CTI-dashboard' },
      cf: { cacheTtl: 3600, cacheEverything: true },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`OSV ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

/** Packages + fixed versions from one OSV record (one entry per package). */
export function packagesOf(v) {
  const byKey = new Map();
  for (const a of Array.isArray(v?.affected) ? v.affected : []) {
    const eco = a?.package?.ecosystem;
    const name = a?.package?.name;
    if (typeof eco !== 'string' || typeof name !== 'string' || name.length > 214) continue;
    const key = `${eco}|${name}`;
    const entry = byKey.get(key) ?? { ecosystem: eco.slice(0, 40), name, fixed: new Set() };
    for (const r of Array.isArray(a.ranges) ? a.ranges : [])
      for (const e of Array.isArray(r?.events) ? r.events : []) if (typeof e?.fixed === 'string' && e.fixed.length < 64) entry.fixed.add(e.fixed);
    byKey.set(key, entry);
  }
  return [...byKey.values()].map(e => ({ ...e, fixed: [...e.fixed].slice(0, 8) }));
}

export async function onRequestGet({ request }) {
  const id = (new URL(request.url).searchParams.get('id') || '').trim().toUpperCase();
  if (!ID_RE.test(id)) return json({ error: 'Expected a CVE or GHSA id' }, 400, 'no-store');
  let root;
  try {
    root = await get(id);
  } catch {
    return json({ error: 'OSV.dev unreachable' }, 502, 'no-store');
  }
  if (!root) return json({ id, advisories: [] });

  const records = [root];
  const aliases = [...(root.aliases || []), ...(root.related || [])]
    .filter(a => typeof a === 'string' && /^[A-Z0-9][A-Za-z0-9._:-]{2,63}$/.test(a) && a.toUpperCase() !== id)
    .slice(0, MAX_ALIASES);
  const more = await Promise.all(aliases.map(a => get(a).catch(() => null)));
  records.push(...more.filter(Boolean));

  const advisories = records
    .map(v => ({
      id: String(v.id).slice(0, 64),
      summary: String(v.summary || '').replace(/\s+/g, ' ').slice(0, 240),
      packages: packagesOf(v),
    }))
    .filter(a => a.packages.length);
  return json({ id, advisories });
}
