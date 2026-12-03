// Subscription feeds for a stack, no account needed:
//   /watch/kev.ics?stack=fortinet,citrix netscaler   → calendar of CISA patch deadlines
//   /watch/kev.rss?stack=…                            → RSS of newly exploited CVEs
// The stack lives only in the URL; nothing is stored server-side. Only the
// fixed CISA KEV URL is fetched.
import { buildIcs, buildRss, parseStackParam, selectKev, stackLabel } from './_watch.js';

const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const MAX_BYTES = 8 * 1024 * 1024;

const HARDEN = {
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  // Calendar and feed readers fetch cross-origin
  'access-control-allow-origin': '*',
};

function fail(status, message) {
  return new Response(`${message}\n`, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...HARDEN } });
}

async function loadKev() {
  const res = await fetch(KEV_URL, {
    headers: { accept: 'application/json', 'user-agent': 'Thor-CTI-dashboard' },
    cf: { cacheTtl: 3600, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`CISA KEV ${res.status}`);
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) throw new Error('CISA KEV too large');
  const json = JSON.parse(new TextDecoder().decode(buf));
  return Array.isArray(json?.vulnerabilities) ? json.vulnerabilities : [];
}

export async function onRequestGet({ request, params }) {
  const file = String(params?.file || '');
  if (file !== 'kev.ics' && file !== 'kev.rss') return fail(404, 'Use /watch/kev.ics or /watch/kev.rss');
  const url = new URL(request.url);
  const raw = url.searchParams.get('stack') || '';
  if (raw.length > 4000) return fail(414, 'stack parameter too long');
  const stack = parseStackParam(raw);

  let vulns;
  try {
    vulns = await loadKev();
  } catch (e) {
    return fail(502, `Upstream unavailable: ${String(e?.message || e).slice(0, 100)}`);
  }

  const now = new Date();
  const origin = url.origin;
  const label = stackLabel(stack);
  if (file === 'kev.ics') {
    // Deadlines: everything added in the last year (BOD 22-01 due dates are
    // 2–3 weeks after addition, so this keeps recent past ones for context)
    const body = buildIcs(selectKev(vulns, stack, now, 365), { now, label, origin });
    return new Response(body, {
      headers: {
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': 'inline; filename="thor-kev-deadlines.ics"',
        'cache-control': 'public, max-age=1800',
        ...HARDEN,
      },
    });
  }
  const body = buildRss(selectKev(vulns, stack, now, 180), { now, label, origin, selfUrl: url.toString() });
  return new Response(body, {
    headers: { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=1800', ...HARDEN },
  });
}
