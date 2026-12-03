// ============================================================
// Thor — Threat intelligence feeds
// All sources are free and require no API keys.
// CORS status verified 2026-09:
//   direct (CORS *)      : NVD, HIBP, OpenPhish, DShield/ISC, ipwho.is
//   via r.jina.ai relay  : CISA KEV, Feodo Tracker
// ============================================================

import type { EpssScore } from '../utils/ssvc';
import { cleanDay, cleanNumber, cleanText, cleanTimestamp, isCveId, normalizeIpv4, safeHttpUrl, stripHtml, take } from '../utils/sanitize';
import type {
  CveRecord,
  KevEntry,
  IocIndicator,
  ThreatEvent,
  BreachRecord,
  SeverityLevel,
  NvdCveItem,
  KevCatalog,
  FeodoEntry,
  ThreatSource,
  ThreatCategory,
  FeedStatusMap,
} from '../types';

// ------------------------------------------------------------
// Config
// ------------------------------------------------------------
const NVD_API = 'https://services.nvd.nist.gov/rest/json/cves/2.0';
const KEV_FEED = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const FEODO_FEED = 'https://feodotracker.abuse.ch/downloads/ipblocklist.json';
const OPENPHISH_FEED = 'https://raw.githubusercontent.com/openphish/public_feed/refs/heads/main/feed.txt';
const HIBP_API = 'https://haveibeenpwned.com/api/v3/breaches';
const DSHIELD_SOURCES = 'https://isc.sans.edu/api/topips/records/200?json';
const GEO_API = 'https://ipwho.is';
const CORS_RELAY = 'https://r.jina.ai/';

// Per-request timeouts: without these a single stalled feed or relay kept
// Promise.all pending forever and the dashboard never left the loading screen.
const FEED_TIMEOUT_MS = 20_000;
const GEO_TIMEOUT_MS = 6_000;
// Total wall-clock budget for geolocating uncached IPs per refresh. Anything
// not reached is simply looked up on the next refresh (it isn't negative-cached).
const GEO_BUDGET_MS = 15_000;

function timedFetch(url: string, ms: number = FEED_TIMEOUT_MS): Promise<Response> {
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(ms)
      : undefined;
  return fetch(url, signal ? { signal } : undefined);
}

const GEO_CACHE_KEY = 'thor_geo_cache_v1';
const GEO_CACHE_TTL = 7 * 24 * 60 * 60 * 1000; // 1 week
const GEO_CACHE_MAX_ENTRIES = 5000; // cap so the cache can't grow unbounded

// ------------------------------------------------------------
// Simple TTL cache
// ------------------------------------------------------------
interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

/**
 * TTL cache with in-flight de-duplication. Fetchers must THROW on failure:
 * rejections are never cached, so a transient outage can't blank a feed for
 * the whole TTL, and callers (see fetchThreatFeeds) can report feed errors.
 */
function cached<T>(key: string, ttlMs: number, fetcher: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.timestamp < ttlMs) {
    return Promise.resolve(hit.data as T);
  }
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const p = fetcher()
    .then(data => {
      cache.set(key, { data, timestamp: Date.now() });
      return data;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Test hook: clear cached feed data. */
export function clearFeedCache(): void {
  cache.clear();
  epssCache.clear();
  inflight.clear();
}

/** Stable 32-bit FNV-1a hash. */
function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministic pseudo-location for records with no geolocation (CVE/KEV).
 * Lon in [-170, 170), lat in [-60, 60). Callers must flag approxLocation.
 */
export function scatterCoordinates(id: string): [number, number] {
  const h = fnv1a(id);
  const lon = (h % 340) - 170;
  const lat = (fnv1a(`lat:${id}`) % 120) - 60;
  return [lon, lat];
}

/**
 * Fetch through a CORS relay with graceful fallback to direct fetch.
 * Used for feeds that don't send access-control-allow-origin.
 */
/**
 * Whether the analyst allows the public CORS relay (Settings → Privacy).
 * Read from storage at call time so the services layer needs no React state.
 */
export function relayAllowed(): boolean {
  try {
    const s = JSON.parse(localStorage.getItem('thor_settings_v1') || '{}') as { allowRelay?: unknown };
    return s?.allowRelay !== false;
  } catch {
    return true;
  }
}

async function relayFetch<T>(
  url: string,
  validate: (raw: unknown) => T | null,
  localProxyPath?: string
): Promise<T | null> {
  // 0) Same-origin proxy (dev server / preview) — no third party involved
  if (localProxyPath) {
    try {
      const res = await timedFetch(localProxyPath);
      const ct = res.headers?.get?.('content-type') ?? '';
      if (res.ok && ct.includes('json')) {
        const parsed = validate(await res.json());
        if (parsed) return parsed;
      }
    } catch {
      /* fall through to relay */
    }
  }

  // Try relay first (feed lacks CORS headers) — unless the analyst opted out
  if (relayAllowed()) try {
    const res = await timedFetch(CORS_RELAY + url);
    if (res.ok) {
      const text = await res.text();
      // Relay prefixes content with "Title:/URL Source:/Published Time:" metadata lines.
      // Feeds may be JSON objects ({) or arrays ([) — slice from whichever comes first.
      const objStart = text.indexOf('{');
      const arrStart = text.indexOf('[');
      let jsonStart = -1;
      if (objStart === -1) jsonStart = arrStart;
      else if (arrStart === -1) jsonStart = objStart;
      else jsonStart = Math.min(objStart, arrStart);
      if (jsonStart >= 0) {
        const cleaned = text.slice(jsonStart);
        try {
          const parsed = validate(JSON.parse(cleaned));
          if (parsed) return parsed;
        } catch {
          /* fall through to direct */
        }
      }
    }
  } catch {
    /* fall through to direct */
  }

  // Direct fetch (works if CORS policy changes or an extension adds headers)
  try {
    const res = await timedFetch(url);
    if (res.ok) {
      const parsed = validate(await res.json());
      if (parsed) return parsed;
    }
  } catch {
    /* both paths failed */
  }
  return null;
}

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------

export function cvssToSeverity(score: number): SeverityLevel {
  if (score >= 9) return 'critical';
  if (score >= 7) return 'high';
  if (score >= 4) return 'medium';
  return 'low';
}

function alertFromSeverity(sev: SeverityLevel): 'green' | 'yellow' | 'orange' | 'red' {
  switch (sev) {
    case 'critical': return 'red';
    case 'high': return 'orange';
    case 'medium': return 'yellow';
    default: return 'green';
  }
}

// ------------------------------------------------------------
// NVD — recent CVEs (last N days, CVSS scored)
// ------------------------------------------------------------

const NVD_MAX_PAGES = 3;

export async function fetchRecentCves(days = 3, maxResults = 150): Promise<CveRecord[]> {
  return cached(`nvd-${days}-${maxResults}`, 15 * 60 * 1000, async () => {
    const end = new Date();
    const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const fmt = (d: Date) => d.toISOString().replace(/\.\d+Z$/, '+00:00');
    const base = `${NVD_API}?pubStartDate=${encodeURIComponent(fmt(start))}&pubEndDate=${encodeURIComponent(fmt(end))}&resultsPerPage=${maxResults}`;

    // Paginate (capped — unauthenticated NVD allows ~5 requests / 30s)
    const items: NvdCveItem[] = [];
    let startIndex = 0;
    for (let page = 0; page < NVD_MAX_PAGES; page++) {
      const res = await timedFetch(`${base}&startIndex=${startIndex}`);
      if (!res.ok) {
        if (page > 0) break; // keep what we already have
        throw new Error(`NVD HTTP ${res.status}`);
      }
      const data = await res.json();
      const batch: NvdCveItem[] = Array.isArray(data.vulnerabilities) ? data.vulnerabilities : [];
      items.push(...batch);
      startIndex += batch.length;
      const total = typeof data.totalResults === 'number' ? data.totalResults : 0;
      if (batch.length === 0 || startIndex >= total) break;
    }

    return items
      .map(item => normalizeNvdCve(item))
      .filter((c): c is CveRecord => c !== null);
  });
}

export function normalizeNvdCve(item: NvdCveItem): CveRecord | null {
  const cve = item?.cve;
  // Trust boundary: NVD data is third-party; reject malformed records outright
  if (!cve || !isCveId(cve.id)) return null;
  const metrics = cve.metrics || {};

  // Prefer CVSS v3.1, then v3.0, then v2
  const v31 = metrics.cvssMetricV31?.[0];
  const v30 = metrics.cvssMetricV30?.[0];
  const v2 = metrics.cvssMetricV2?.[0];

  // Assigned in every branch below (the last one returns early)
  let cvssScore: number;
  let cvssVector: string;
  let severity: SeverityLevel;
  let attackVector: string | undefined;

  if (v31) {
    cvssScore = v31.cvssData.baseScore;
    cvssVector = v31.cvssData.vectorString;
    severity = cvssToSeverity(cvssScore);
    attackVector = v31.cvssData.attackVector;
  } else if (v30) {
    cvssScore = v30.cvssData.baseScore;
    cvssVector = v30.cvssData.vectorString;
    severity = cvssToSeverity(cvssScore);
    attackVector = v30.cvssData.attackVector;
  } else if (v2) {
    cvssScore = v2.cvssData.baseScore;
    cvssVector = v2.cvssData.vectorString;
    // NVD v2 baseSeverity uses lowercase words
    const s = (v2.baseSeverity || '').toLowerCase();
    severity = s === 'high' ? 'high' : s === 'medium' ? 'medium' : s === 'low' ? 'low' : cvssToSeverity(cvssScore);
  } else {
    return null; // No CVSS data — skip
  }
  cvssScore = cleanNumber(cvssScore, 0, 10, 0);
  cvssVector = /^[A-Za-z0-9:/.]{0,200}$/.test(String(cvssVector ?? '')) ? String(cvssVector ?? '') : '';
  if (typeof attackVector !== 'string') attackVector = undefined;

  const description =
    cleanText(take<{ lang?: string; value?: unknown }>(cve.descriptions, 20).find(d => d?.lang === 'en')?.value, 4000) ||
    'No description available.';

  // Extract vendors from CPE criteria
  const vendors = new Set<string>();
  take<{ nodes?: unknown }>(cve.configurations, 50).forEach(conf =>
    take<{ cpeMatch?: unknown }>(conf?.nodes, 200).forEach(node =>
      take<{ criteria?: unknown }>(node?.cpeMatch, 500).forEach(cpe => {
        if (typeof cpe?.criteria !== 'string') return;
        const parts = cpe.criteria.split(':');
        if (parts.length > 3) {
          const v = cleanText(parts[3].replace(/_/g, ' '), 80);
          if (v) vendors.add(v);
        }
      })
    )
  );
  const cwe = cleanText(cve.weaknesses?.[0]?.description?.[0]?.value, 40);

  return {
    id: cve.id,
    title: `${cve.id} — ${vendors.size > 0 ? [...vendors].slice(0, 2).map(v => v.charAt(0).toUpperCase() + v.slice(1)).join(', ') : 'Vulnerability'}`,
    description,
    published: cleanTimestamp(cve.published),
    lastModified: cleanTimestamp(cve.lastModified),
    cvssScore,
    cvssVector,
    severity,
    attackVector,
    cisaExploitPoc: Boolean(cve.cisaExploitAdd),
    // Only http(s) links survive — references become <a href> in the UI
    references: take<{ url?: unknown }>(cve.references, 50)
      .map(r => safeHttpUrl(r?.url))
      .filter((u): u is string => u !== null)
      .slice(0, 5),
    vendors: [...vendors].slice(0, 6),
    cwe: cwe || undefined,
    sourceIdentifier: cleanText(cve.sourceIdentifier, 120) || undefined,
  };
}

// ------------------------------------------------------------
// CISA KEV — actively exploited vulnerabilities
// ------------------------------------------------------------

const KEV_MAX_AGE_DAYS = 180;

/**
 * The full CISA KEV catalog (all years), newest first. Used for matching —
 * triage and stack watch must recognise e.g. a 2021 Log4Shell entry even
 * though the dashboard views only show recent additions.
 */
/** KEV `cwes` arrive as strings in the live feed (objects in older dumps); keep valid ids only. */
export function normalizeKevCwes(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ids = raw
    .map(c => (typeof c === 'string' ? c : (c as { cweID?: unknown })?.cweID))
    .filter((c): c is string => typeof c === 'string' && /^CWE-\d+$/.test(c));
  return ids.length ? ids : undefined;
}

export async function fetchKevCatalog(): Promise<KevEntry[]> {
  return cached('kev', 30 * 60 * 1000, async () => {
    const parse = (raw: unknown): KevCatalog | null => {
      if (
        raw && typeof raw === 'object' &&
        Array.isArray((raw as { vulnerabilities?: unknown }).vulnerabilities)
      ) {
        return raw as KevCatalog;
      }
      return null;
    };

    const catalog = await relayFetch<KevCatalog>(KEV_FEED, parse, '/feeds/kev');
    if (!catalog) throw new Error('KEV feed unavailable');

    // Trust boundary: this feed may come through a public relay. Every field
    // is type-checked, length-capped and control-character free; entries
    // without a valid CVE id or date are dropped.
    return take<KevCatalog['vulnerabilities'][number]>(catalog.vulnerabilities, 20_000)
      .filter(v => v && isCveId(v.cveID) && cleanDay(v.dateAdded))
      .map(v => ({
        cveID: v.cveID,
        vendorProject: cleanText(v.vendorProject, 120) || 'Unknown',
        product: cleanText(v.product, 160) || 'Unknown',
        vulnerabilityName: cleanText(v.vulnerabilityName, 300),
        dateAdded: cleanDay(v.dateAdded),
        shortDescription: cleanText(v.shortDescription, 2000),
        requiredAction: cleanText(v.requiredAction, 1000),
        dueDate: cleanDay(v.dueDate),
        knownRansomwareCampaignUse: (v.knownRansomwareCampaignUse === 'Known' ? 'Known' : 'Unknown') as 'Known' | 'Unknown',
        notes: cleanText(v.notes, 2000) || undefined,
        cwes: normalizeKevCwes(v.cwes),
      }))
      .sort((a, b) => b.dateAdded.localeCompare(a.dateAdded));
  });
}

/** KEV entries added within the last KEV_MAX_AGE_DAYS (what the dashboard shows). */
export function recentKev(all: KevEntry[], now: number = Date.now()): KevEntry[] {
  const cutoff = now - KEV_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  return all.filter(v => new Date(v.dateAdded).getTime() >= cutoff);
}

export async function fetchKevEntries(): Promise<KevEntry[]> {
  return recentKev(await fetchKevCatalog());
}

// ------------------------------------------------------------
// Feodo Tracker — C2 servers
// ------------------------------------------------------------

export async function fetchC2Ips(): Promise<IocIndicator[]> {
  return cached('feodo', 30 * 60 * 1000, async () => {
    const parse = (raw: unknown): FeodoEntry[] | null =>
      Array.isArray(raw) ? (raw as FeodoEntry[]) : null;

    const entries = await relayFetch<FeodoEntry[]>(FEODO_FEED, parse, '/feeds/feodo');
    if (!entries) throw new Error('Feodo feed unavailable');

    // Stable IDs (no array index) so reordering doesn't look like new events
    const seen = new Set<string>();
    // Trust boundary (may come through a relay): IPs must be valid IPv4,
    // text is cleaned, the list is bounded.
    const out: IocIndicator[] = [];
    for (const e of take<FeodoEntry>(entries, 10_000)) {
      const ip = normalizeIpv4(e?.ip_address);
      if (!ip) continue;
      const port = cleanNumber(e.port, 0, 65535, 0);
      const key = `${ip}-${port}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const country = cleanText(e.country, 2).toUpperCase();
      out.push({
        id: `feodo-${key}`,
        type: 'c2-ip' as const,
        value: ip,
        threat: cleanText(e.malware, 60) || 'Botnet C2',
        source: 'Feodo' as ThreatSource,
        country: /^[A-Z]{2}$/.test(country) ? country : undefined,
        firstSeen: cleanTimestamp(e.first_seen) || undefined,
        lastSeen: cleanTimestamp(e.last_online) || undefined,
        confidence: 'high' as const,
      });
    }
    return out;
  });
}

// ------------------------------------------------------------
// DShield — top attacking sources
// ------------------------------------------------------------

interface DshieldSource {
  rank?: number;
  source: string;
  reports: number;
  targets?: number;
  firstseen?: string;
  lastseen?: string;
}

function isDshieldSourceArray(raw: unknown): raw is DshieldSource[] {
  return (
    Array.isArray(raw) &&
    raw.every(
      s =>
        typeof s === 'object' &&
        s !== null &&
        typeof (s as { source?: unknown }).source === 'string'
    )
  );
}

export async function fetchAttackerIps(): Promise<IocIndicator[]> {
  return cached('dshield', 60 * 60 * 1000, async () => {
    const res = await timedFetch(DSHIELD_SOURCES);
    if (!res.ok) throw new Error(`DShield HTTP ${res.status}`);
    const raw: unknown = await res.json();
    // Guard against unexpected response shapes — a blind cast would produce
    // garbage rows with no error.
    if (!isDshieldSourceArray(raw)) throw new Error('DShield: unexpected response shape');
    const out: IocIndicator[] = [];
    const seen = new Set<string>();
    for (const s of raw.slice(0, 1000)) {
      // DShield has historically zero-padded octets; normalise, drop non-IPs
      const ip = normalizeIpv4(s.source);
      if (!ip || seen.has(ip)) continue;
      seen.add(ip);
      out.push({
        id: `dshield-${ip}`,
        type: 'attacker-ip' as const,
        value: ip,
        threat: 'Network attack source',
        source: 'DShield' as ThreatSource,
        firstSeen: cleanTimestamp(s.firstseen) || undefined,
        lastSeen: cleanTimestamp(s.lastseen) || undefined,
        confidence: 'high' as const,
        eventCount: cleanNumber(s.reports, 0, 1e12, 0),
      });
    }
    return out;
  });
}

// ------------------------------------------------------------
// OpenPhish — phishing URLs
// ------------------------------------------------------------

export async function fetchPhishingUrls(limit = 40): Promise<IocIndicator[]> {
  return cached(`openphish-${limit}`, 30 * 60 * 1000, async () => {
    const res = await timedFetch(OPENPHISH_FEED);
    if (!res.ok) throw new Error(`OpenPhish HTTP ${res.status}`);
    const text = await res.text();
    return text
      .slice(0, 5_000_000)
      .split('\n')
      .map(l => safeHttpUrl(l.trim()))
      .filter((u): u is string => u !== null)
      .slice(0, limit)
      .map((url, i) => ({
        id: `openphish-${i}`,
        type: 'phishing-url' as const,
        value: url,
        threat: 'Phishing URL',
        source: 'OpenPhish' as ThreatSource,
        confidence: 'high' as const,
      }));
  });
}

// ------------------------------------------------------------
// HaveIBeenPwned — public breach catalog
// ------------------------------------------------------------

export async function fetchBreaches(): Promise<BreachRecord[]> {
  return cached('hibp', 6 * 60 * 60 * 1000, async () => {
    {
      const res = await timedFetch(HIBP_API);
      if (!res.ok) throw new Error(`HIBP HTTP ${res.status}`);
      const json: unknown = await res.json();
      if (!Array.isArray(json)) throw new Error('HIBP: unexpected response shape');
      const data: Array<{
        Name: string; Title: string; Domain: string; BreachDate: string;
        AddedDate: string; PwnCount: number; Description: string;
        DataClasses: string[]; IsVerified?: boolean; IsSensitive?: boolean;
      }> = json;

      return data
        .slice(0, 5000)
        .filter(b => b && typeof b.Name === 'string' && b.Name)
        .map(b => ({
          name: cleanText(b.Name, 120),
          title: cleanText(b.Title, 200) || cleanText(b.Name, 120),
          domain: cleanText(b.Domain, 253),
          breachDate: cleanDay(b.BreachDate),
          addedDate: cleanTimestamp(b.AddedDate),
          pwnCount: cleanNumber(b.PwnCount, 0, 1e12, 0),
          // HTML is stripped and the result rendered as text, never as markup
          description: stripHtml(b.Description, 4000),
          dataClasses: take<unknown>(b.DataClasses, 100).map(c => cleanText(c, 80)).filter(Boolean),
          isVerified: b.IsVerified === true,
          isSensitive: b.IsSensitive === true,
        }))
        .sort((a, b) => new Date(b.addedDate).getTime() - new Date(a.addedDate).getTime());
    }
  });
}

// ------------------------------------------------------------
// Geolocation (ipwho.is) — persisted in localStorage
// ------------------------------------------------------------

interface GeoEntry {
  country?: string;
  countryName?: string;
  city?: string;
  coordinates?: [number, number];
  asn?: string;
  fetchedAt: number;
  /** Negative-cache marker: lookup failed; retry after GEO_FAIL_TTL */
  failed?: boolean;
}

const GEO_FAIL_TTL = 60 * 60 * 1000; // 1 hour

function isValidCoord(c: unknown): c is [number, number] {
  return (
    Array.isArray(c) &&
    c.length === 2 &&
    typeof c[0] === 'number' && Number.isFinite(c[0]) && Math.abs(c[0]) <= 180 &&
    typeof c[1] === 'number' && Number.isFinite(c[1]) && Math.abs(c[1]) <= 90
  );
}

/** Rebuild a geo entry from untrusted data (API response or localStorage); null if unusable. */
export function cleanGeoEntry(e: unknown): GeoEntry | null {
  if (!e || typeof e !== 'object') return null;
  const g = e as Record<string, unknown>;
  const fetchedAt = cleanNumber(g.fetchedAt, 0, 8.64e15, NaN);
  if (!Number.isFinite(fetchedAt)) return null;
  if (g.failed === true) return { failed: true, fetchedAt };
  if (!isValidCoord(g.coordinates)) return null;
  const country = cleanText(g.country, 2).toUpperCase();
  const asn = cleanText(g.asn, 16);
  return {
    country: /^[A-Z]{2}$/.test(country) ? country : undefined,
    countryName: cleanText(g.countryName, 80) || undefined,
    city: cleanText(g.city, 80) || undefined,
    coordinates: [g.coordinates[0], g.coordinates[1]],
    asn: /^AS\d{1,10}$/.test(asn) ? asn : undefined,
    fetchedAt,
  };
}

function loadGeoCache(): Record<string, GeoEntry> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, GeoEntry> = {};
    for (const [ip, e] of Object.entries(raw).slice(0, GEO_CACHE_MAX_ENTRIES)) {
      // Keys must be canonical IPv4 (also keeps "__proto__" out of the map)
      if (normalizeIpv4(ip) !== ip) continue;
      const clean = cleanGeoEntry(e);
      if (clean) out[ip] = clean;
    }
    return out;
  } catch {
    return {};
  }
}

function saveGeoCache(c: Record<string, GeoEntry>) {
  try {
    // Evict stale-then-oldest entries when over the cap
    const keys = Object.keys(c);
    if (keys.length > GEO_CACHE_MAX_ENTRIES) {
      keys
        .sort((a, b) => (c[a].fetchedAt || 0) - (c[b].fetchedAt || 0))
        .slice(0, keys.length - GEO_CACHE_MAX_ENTRIES)
        .forEach(k => delete c[k]);
    }
    localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(c));
  } catch { /* storage full/unavailable */ }
}

export async function geolocateIps(ips: string[]): Promise<Record<string, GeoEntry>> {
  const result: Record<string, GeoEntry> = {};
  const cacheData = loadGeoCache();
  const toFetch: string[] = [];

  for (const ip of ips) {
    const hit = cacheData[ip];
    const ttl = hit?.failed ? GEO_FAIL_TTL : GEO_CACHE_TTL;
    if (hit && Date.now() - hit.fetchedAt < ttl) {
      if (!hit.failed) result[ip] = hit;
    } else {
      toFetch.push(ip);
    }
  }

  // ipwho.is free tier — small batches to stay rate-limit friendly
  const BATCH = 10;
  const started = Date.now();
  for (let i = 0; i < toFetch.length; i += BATCH) {
    if (Date.now() - started > GEO_BUDGET_MS) break; // remaining IPs: next refresh
    const batch = toFetch.slice(i, i + BATCH);
    const settled = await Promise.allSettled(
      batch.map(async ip => {
        const res = await timedFetch(`${GEO_API}/${encodeURIComponent(ip)}`, GEO_TIMEOUT_MS);
        if (!res.ok) throw new Error(`geo failed for ${ip}`);
        const data = (await res.json()) as Record<string, unknown> | null;
        // Third-party response: rebuild it through the same validator as the
        // cache (types, coordinate ranges — 0 is valid — and capped strings)
        const conn = data?.connection as { asn?: unknown } | undefined;
        const geo = data && data.success !== false
          ? cleanGeoEntry({
              country: data.country_code,
              countryName: data.country,
              city: data.city,
              coordinates: [data.longitude, data.latitude],
              asn: typeof conn?.asn === 'number' ? `AS${conn.asn}` : undefined,
              fetchedAt: Date.now(),
            })
          : null;
        if (!geo) throw new Error(`no geo data for ${ip}`);
        return { ip, geo };
      })
    );

    settled.forEach((s, idx) => {
      if (s.status === 'fulfilled') {
        result[s.value.ip] = s.value.geo;
        cacheData[s.value.ip] = s.value.geo;
      } else {
        // Negative-cache so dead/unroutable IPs aren't retried every refresh
        cacheData[batch[idx]] = { failed: true, fetchedAt: Date.now() };
      }
    });
  }

  saveGeoCache(cacheData);
  return result;
}

// ------------------------------------------------------------
// FIRST EPSS — probability a CVE is exploited in the next 30 days
// https://www.first.org/epss/api (CORS-enabled, no key)
// ------------------------------------------------------------

const EPSS_API = 'https://api.first.org/data/v1/epss';
const EPSS_TTL_MS = 6 * 60 * 60 * 1000; // scores are published daily
const EPSS_BATCH = 80; // ids per request keeps the URL well under 2 kB
const epssCache = new Map<string, { score: EpssScore | null; at: number }>();

/** Parse one EPSS API page into a CVE -> score map. Exported for tests. */
export function parseEpssResponse(json: unknown): Record<string, EpssScore> {
  const out: Record<string, EpssScore> = {};
  const rows = (json as { data?: { cve?: string; epss?: string; percentile?: string }[] })?.data;
  if (!Array.isArray(rows)) return out;
  for (const r of rows) {
    const epss = Number(r.epss);
    const percentile = Number(r.percentile);
    const id = typeof r.cve === 'string' ? r.cve.toUpperCase() : '';
    // Strict id: also keeps keys like "__proto__" out of the map
    if (!isCveId(id) || !Number.isFinite(epss) || !Number.isFinite(percentile)) continue;
    out[id] = { epss: Math.min(1, Math.max(0, epss)), percentile: Math.min(1, Math.max(0, percentile)) };
  }
  return out;
}

/**
 * EPSS scores for the given CVE ids. Batched, cached for 6 h (including
 * "no score" answers), and best-effort: a failed batch just leaves its ids
 * unscored and is retried next refresh.
 */
export async function fetchEpss(ids: string[]): Promise<Record<string, EpssScore>> {
  const now = Date.now();
  const out: Record<string, EpssScore> = {};
  const todo: string[] = [];
  for (const raw of new Set(ids.map(i => i.toUpperCase()))) {
    const hit = epssCache.get(raw);
    if (hit && now - hit.at < EPSS_TTL_MS) {
      if (hit.score) out[raw] = hit.score;
    } else {
      todo.push(raw);
    }
  }
  const batches: string[][] = [];
  for (let i = 0; i < todo.length; i += EPSS_BATCH) batches.push(todo.slice(i, i + EPSS_BATCH));
  await Promise.all(
    batches.map(async batch => {
      try {
        const res = await timedFetch(`${EPSS_API}?cve=${batch.join(',')}&limit=${batch.length}`);
        if (!res.ok) return;
        const scores = parseEpssResponse(await res.json());
        for (const id of batch) {
          const score = scores[id] ?? null;
          epssCache.set(id, { score, at: now });
          if (score) out[id] = score;
        }
      } catch {
        /* best-effort */
      }
    }),
  );
  return out;
}

// ------------------------------------------------------------
// Map event assembly — the unified ThreatEvent list
// ------------------------------------------------------------

function cvssToAlert(score: number): 'green' | 'yellow' | 'orange' | 'red' {
  return alertFromSeverity(cvssToSeverity(score));
}

export interface ThreatFeedResult {
  events: ThreatEvent[];
  cves: CveRecord[];
  kev: KevEntry[];
  /** Entire KEV catalog, for matching (triage, stack watch) */
  kevAll: KevEntry[];
  iocs: IocIndicator[];
  breaches: BreachRecord[];
  feedStatus: FeedStatusMap;
}

export async function fetchThreatFeeds(): Promise<ThreatFeedResult> {
  const feedStatus: FeedStatusMap = {};

  type FeedId = 'nvd' | 'kev' | 'feodo' | 'dshield' | 'openphish' | 'hibp';
  const track = async <T>(id: FeedId, fn: () => Promise<T[]>): Promise<T[]> => {
    try {
      const rows = await fn();
      feedStatus[id] = 'ok';
      return rows;
    } catch {
      feedStatus[id] = 'error';
      return [];
    }
  };

  const [cves, kevAll, c2Ips, attackerIps, phishing, breaches] = await Promise.all([
    track('nvd', () => fetchRecentCves(3, 150)),
    track('kev', fetchKevCatalog),
    track('feodo', fetchC2Ips),
    track('dshield', fetchAttackerIps),
    track('openphish', () => fetchPhishingUrls(40)),
    track('hibp', fetchBreaches),
  ]);

  const kev = recentKev(kevAll);
  const iocs = [...c2Ips, ...attackerIps, ...phishing];

  // Geolocate all IP-based IOCs
  const ipList = [...new Set(iocs.filter(i => i.type !== 'phishing-url').map(i => i.value))];
  const geoMap = await geolocateIps(ipList).catch(() => ({} as Record<string, GeoEntry>));

  const events: ThreatEvent[] = [];

  // KEV → map events (rich: ransomware use, due date)
  const now = Date.now();
  for (const k of kev.slice(0, 120)) {
    const ageDays = (now - new Date(k.dateAdded).getTime()) / 86400000;
    const sev: SeverityLevel =
      ageDays <= 30 ? 'critical' :
      ageDays <= 90 ? 'high' :
      'medium';
    const threatCategory: ThreatCategory = 'kev';
    events.push({
      id: `kev-${k.cveID}`,
      category: threatCategory,
      title: `${k.cveID} — ${k.vendorProject} ${k.product}`,
      description: k.shortDescription,
      // KEV has no geo — spread across reference positions near vendor-neutral map slots
      coordinates: scatterCoordinates(k.cveID),
      date: k.dateAdded,
      severity: sev,
      alertLevel: alertFromSeverity(sev),
      source: 'CISA-KEV',
      sourceUrl: `https://nvd.nist.gov/vuln/detail/${k.cveID}`,
      magnitudeLabel: k.knownRansomwareCampaignUse === 'Known' ? 'RANSOMWARE' : 'KEV',
      eventCount: Math.round(ageDays),
      approxLocation: true,
    });
  }

  // IP-based IOCs → map events
  for (const ioc of iocs) {
    if (ioc.type === 'phishing-url') continue;
    const geo = geoMap[ioc.value];
    if (!geo?.coordinates) continue;
    const isC2 = ioc.type === 'c2-ip';
    const category: ThreatCategory = 'maliciousIp';
    const sev: SeverityLevel = isC2 ? 'critical' : 'high';
    events.push({
      id: ioc.id,
      category,
      title: isC2 ? `${ioc.value} — ${ioc.threat} C2` : `${ioc.value} — attack source`,
      description: isC2
        ? `Active command-and-control server for ${ioc.threat}.`
        : `${ioc.source} top attacking host (${ioc.eventCount ?? '?'} attacks logged).`,
      coordinates: geo.coordinates,
      date: ioc.lastSeen || new Date().toISOString(),
      severity: sev,
      alertLevel: alertFromSeverity(sev),
      source: ioc.source,
      magnitudeLabel: isC2 ? ioc.threat : `${ioc.eventCount ?? 0} attacks`,
      country: geo.country,
      countryName: geo.countryName,
      city: geo.city,
      asn: geo.asn,
      eventCount: ioc.eventCount,
    });
  }

  // Attach geo to IOC objects for the intel page
  for (const ioc of iocs) {
    if (ioc.type === 'phishing-url') continue;
    const geo = geoMap[ioc.value];
    if (geo) {
      ioc.country = geo.country;
      ioc.countryName = geo.countryName;
      ioc.city = geo.city;
      ioc.coordinates = geo.coordinates;
    }
  }

  // Recent critical/high CVEs → map markers scattered deterministically per-CVE
  // (CVEs have no geolocation — coordinates are a stable hash-scatter; the
  // approxLocation flag tells the UI to render these as "global pressure")
  for (const cve of cves.filter(c => c.severity === 'critical' || c.severity === 'high').slice(0, 60)) {
    events.push({
      id: `cve-${cve.id}`,
      category: 'kev',
      title: `${cve.id} — CVSS ${cve.cvssScore.toFixed(1)}`,
      description: cve.description.slice(0, 240),
      coordinates: scatterCoordinates(cve.id),
      date: cve.published,
      severity: cve.severity,
      alertLevel: cvssToAlert(cve.cvssScore),
      source: 'NVD',
      sourceUrl: `https://nvd.nist.gov/vuln/detail/${cve.id}`,
      magnitudeLabel: `CVSS ${cve.cvssScore.toFixed(1)}`,
      approxLocation: true,
    });
  }

  // Sort newest first
  events.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return { events, cves, kev, kevAll, iocs, breaches, feedStatus };
}

// ------------------------------------------------------------
// Exposure Scan (same-origin Pages Function: functions/api/recon.js)
// ------------------------------------------------------------

export async function fetchRecon(domain: string): Promise<import('../utils/recon').ReconResult> {
  const res = await timedFetch(`/api/recon?domain=${encodeURIComponent(domain)}`, 40_000);
  const ct = res.headers.get('content-type') ?? '';
  if (!ct.includes('json')) {
    throw new Error('The scan backend is not available here. It runs as a Cloudflare Pages Function (deployed site or `wrangler pages dev`).');
  }
  const body = (await res.json()) as unknown;
  if (!res.ok) {
    const msg = (body as { error?: unknown })?.error;
    throw new Error(typeof msg === 'string' ? msg.slice(0, 200) : `Scan failed (${res.status})`);
  }
  return body as import('../utils/recon').ReconResult;
}

export async function fetchDepsScan(deps: import('../utils/deps').Dep[]): Promise<import('../utils/deps').DepsResponse> {
  const res = await fetch('/api/deps', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ deps }),
    signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(45_000) : undefined,
  });
  const ct = res.headers.get('content-type') ?? '';
  if (!ct.includes('json')) {
    throw new Error('The scan backend is not available here. It runs as a Cloudflare Pages Function (deployed site or `wrangler pages dev`).');
  }
  const body = (await res.json()) as unknown;
  if (!res.ok) {
    const msg = (body as { error?: unknown })?.error;
    throw new Error(typeof msg === 'string' ? msg.slice(0, 200) : `Scan failed (${res.status})`);
  }
  return body as import('../utils/deps').DepsResponse;
}

/** Raw NVD record for one CVE (normalised + the raw parts the dossier needs). */
export async function fetchNvdCve(id: string): Promise<{ cve: CveRecord | null; references: unknown; configurations: unknown }> {
  const res = await timedFetch(`${NVD_API}?cveId=${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`NVD HTTP ${res.status}${res.status === 403 || res.status === 429 ? ' (rate limited, retry in 30 s)' : ''}`);
  const data = (await res.json()) as { vulnerabilities?: NvdCveItem[] };
  const item = data.vulnerabilities?.[0];
  if (!item) return { cve: null, references: [], configurations: [] };
  const raw = item.cve as unknown as { references?: unknown; configurations?: unknown };
  return { cve: normalizeNvdCve(item), references: raw?.references ?? [], configurations: raw?.configurations ?? [] };
}

export async function fetchOsvForCve(id: string): Promise<import('../utils/dossier').OsvAdvisory[]> {
  try {
    const res = await timedFetch(`/api/osv?id=${encodeURIComponent(id)}`, 25_000);
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return [];
    const body = (await res.json()) as { advisories?: unknown };
    return Array.isArray(body.advisories) ? (body.advisories as import('../utils/dossier').OsvAdvisory[]) : [];
  } catch {
    return [];
  }
}
