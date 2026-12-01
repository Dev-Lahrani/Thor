// ============================================================
// Thor — trust-boundary sanitisers
// Every feed is third-party data, and KEV / Feodo can arrive through a public
// CORS relay that could rewrite them. Nothing from a feed reaches state
// without passing through these: wrong types become empty values instead of
// crashing React, strings are length-capped and stripped of control
// characters (which would otherwise inject lines into .ics / Markdown / rules
// exports), identifiers must match their format, and only http(s) URLs
// survive to become links.
// ============================================================

/** Coerce to a single-line, trimmed, length-capped string ('' if not a string). */
export function cleanText(v: unknown, max = 500): string {
  if (typeof v !== 'string') return '';
  let out = '';
  for (const ch of v) {
    const c = ch.codePointAt(0)!;
    // C0/C1 controls, DEL, and Unicode line/paragraph separators -> space
    out += c < 32 || (c >= 127 && c < 160) || c === 0x2028 || c === 0x2029 ? ' ' : ch;
    if (out.length > max * 2) break; // stop early on huge inputs
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Finite number clamped to [min, max], else the fallback. */
export function cleanNumber(v: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/** YYYY-MM-DD if the value starts with a real calendar date, else ''. */
export function cleanDay(v: unknown): string {
  if (typeof v !== 'string') return '';
  const m = DAY_RE.exec(v);
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? m[0] : '';
}

/** An ISO-ish timestamp that Date can parse, capped; '' otherwise. */
export function cleanTimestamp(v: unknown): string {
  const s = cleanText(v, 40);
  return s && !Number.isNaN(Date.parse(s)) ? s : '';
}

export const CVE_ID_RE = /^CVE-\d{4}-\d{4,7}$/;

export function isCveId(v: unknown): v is string {
  return typeof v === 'string' && CVE_ID_RE.test(v);
}

/** http(s) URL with no embedded credentials, normalised; null otherwise (javascript:, data:, …). */
export function safeHttpUrl(v: unknown, max = 2048): string | null {
  if (typeof v !== 'string' || v.length > max) return null;
  let u: URL;
  try {
    u = new URL(v.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  return u.href;
}

/** IPv4 in canonical form ("045.010.1.1" -> "45.10.1.1"), or null. */
export function normalizeIpv4(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const parts = v.trim().split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map(p => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  return nums.every(n => n >= 0 && n <= 255) ? nums.join('.') : null;
}

/** First `n` items of an array (or [] if not an array) — bounds memory on hostile feeds. */
export function take<T = unknown>(v: unknown, n: number): T[] {
  return Array.isArray(v) ? (v.slice(0, n) as T[]) : [];
}

/**
 * Reduce an HTML fragment to plain text without touching the DOM (DOMParser
 * would need a Trusted Types policy). Tags are removed until none remain —
 * a single pass leaves "<scr<script>ipt>" as "<script" — then any stray
 * angle brackets are dropped and the common harmless entities decoded
 * (&lt;/&gt; are not, so markup can't be reintroduced).
 */
export function stripHtml(v: unknown, max = 4000): string {
  if (typeof v !== 'string') return '';
  let s = v.slice(0, max * 4);
  for (let prev = ''; prev !== s; ) {
    prev = s;
    s = s.replace(/<[^<>]*>/g, ' ');
  }
  s = s
    .replace(/[<>]/g, '')
    .replace(/&(nbsp|amp|quot|apos|#39|#x27);/gi, (_m, e: string) =>
      ({ nbsp: ' ', amp: '&', quot: '"', apos: "'", '#39': "'", '#x27': "'" })[e.toLowerCase()] ?? '',
    );
  return cleanText(s, max);
}
