// Same-origin feed proxy for Cloudflare Pages Functions.
// CISA KEV and abuse.ch Feodo send no CORS headers, so the browser cannot
// read them directly. Serving them from /feeds/* on Thor's own origin means no
// third-party relay (r.jina.ai) sees the requests. Mirrors the dev/preview
// proxy in vite.config.ts. Only fixed upstream URLs are fetched: nothing from
// the client request is forwarded, so this cannot be used as an open proxy.

const MAX_BYTES = 8 * 1024 * 1024; // KEV is ~1.5 MB; refuse anything absurd

export async function proxyFeed(upstream) {
  let res;
  try {
    res = await fetch(upstream, {
      headers: { accept: 'application/json', 'user-agent': 'Thor-CTI-dashboard' },
      // Edge-cache upstream for an hour: feeds change at most a few times a day
      cf: { cacheTtl: 3600, cacheEverything: true },
    });
  } catch {
    return error(502, 'upstream unreachable');
  }
  if (!res.ok) return error(502, `upstream ${res.status}`);

  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) return error(502, 'upstream too large');
  const body = await res.arrayBuffer();
  if (body.byteLength > MAX_BYTES) return error(502, 'upstream too large');

  return new Response(body, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=900',
      'x-content-type-options': 'nosniff',
      'cross-origin-resource-policy': 'same-origin',
      'x-robots-tag': 'noindex',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    },
  });
}

function error(status, message) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}
