// ============================================================
// Thor — dependency scan
// Parse a lockfile / manifest / SBOM into (ecosystem, name, version) triples
// for OSV.dev, then join the vulnerabilities OSV reports with CISA KEV and
// EPSS so "a CVE in your dependencies" becomes "exploited in the wild".
// Parsing is pure and runs in the browser; only the package list is sent.
// ============================================================

import type { KevEntry } from '../types';

export type Ecosystem = 'npm' | 'PyPI' | 'Go' | 'crates.io' | 'Packagist' | 'RubyGems' | 'Maven' | 'NuGet';

export interface Dep {
  ecosystem?: Ecosystem;
  name?: string;
  version?: string;
  /** Package URL; when present OSV resolves ecosystem/name/version from it */
  purl?: string;
}

export interface ParsedDeps {
  format: string;
  deps: Dep[];
  /** Entries we could not pin to an exact version (ranges, git refs) */
  skipped: number;
}

export const MAX_DEPS = 1000;

const key = (d: Dep) => d.purl ?? `${d.ecosystem}|${d.name}|${d.version}`;

function finish(format: string, deps: Dep[], skipped: number): ParsedDeps {
  const seen = new Set<string>();
  const out: Dep[] = [];
  for (const d of deps) {
    const k = key(d);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(d);
  }
  return { format, deps: out.slice(0, MAX_DEPS), skipped: skipped + Math.max(0, out.length - MAX_DEPS) };
}

/** An exact version, optionally after one leading = or v. Ranges return null. */
function exact(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = v.trim().match(/^[=v]?(\d+(?:\.\d+){0,3}(?:[-+.][0-9A-Za-z.-]+)?)$/);
  return m ? m[1] : null;
}

function parseJson(text: string): ParsedDeps | null {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return null;
  }
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;

  // CycloneDX SBOM
  if (o.bomFormat === 'CycloneDX' && Array.isArray(o.components)) {
    const deps: Dep[] = [];
    let skipped = 0;
    const walk = (cs: unknown[]) => {
      for (const c of cs) {
        const comp = c as { purl?: unknown; components?: unknown };
        if (typeof comp?.purl === 'string' && /^pkg:[a-z]+\/.+@.+/.test(comp.purl)) deps.push({ purl: comp.purl });
        else skipped++;
        if (Array.isArray(comp?.components)) walk(comp.components);
      }
    };
    walk(o.components);
    return finish('CycloneDX SBOM', deps, skipped);
  }

  // SPDX JSON SBOM
  if (typeof o.spdxVersion === 'string' && Array.isArray(o.packages)) {
    const deps: Dep[] = [];
    let skipped = 0;
    for (const p of o.packages as { externalRefs?: { referenceType?: string; referenceLocator?: string }[] }[]) {
      const ref = p?.externalRefs?.find(r => r.referenceType === 'purl' && typeof r.referenceLocator === 'string');
      if (ref?.referenceLocator && ref.referenceLocator.includes('@')) deps.push({ purl: ref.referenceLocator });
      else skipped++;
    }
    return finish('SPDX SBOM', deps, skipped);
  }

  // npm package-lock.json v2/v3
  if (o.packages && typeof o.packages === 'object' && !Array.isArray(o.packages)) {
    const deps: Dep[] = [];
    let skipped = 0;
    for (const [path, meta] of Object.entries(o.packages as Record<string, { version?: string; name?: string; link?: boolean }>)) {
      if (!path) continue; // the root project
      const name = meta?.name ?? path.slice(path.lastIndexOf('node_modules/') + 13);
      const v = exact(meta?.version);
      if (meta?.link || !name || !v) { skipped++; continue; }
      deps.push({ ecosystem: 'npm', name, version: v });
    }
    return finish('package-lock.json', deps, skipped);
  }

  // npm package-lock.json v1
  if (o.lockfileVersion === 1 && o.dependencies && typeof o.dependencies === 'object') {
    const deps: Dep[] = [];
    let skipped = 0;
    const walk = (d: Record<string, { version?: string; dependencies?: unknown }>) => {
      for (const [name, meta] of Object.entries(d)) {
        const v = exact(meta?.version);
        if (v) deps.push({ ecosystem: 'npm', name, version: v });
        else skipped++;
        if (meta?.dependencies && typeof meta.dependencies === 'object') walk(meta.dependencies as Record<string, { version?: string }>);
      }
    };
    walk(o.dependencies as Record<string, { version?: string }>);
    return finish('package-lock.json (v1)', deps, skipped);
  }

  // composer.lock
  if (Array.isArray(o.packages) || Array.isArray(o['packages-dev'])) {
    const deps: Dep[] = [];
    let skipped = 0;
    for (const p of [...((o.packages as unknown[]) ?? []), ...((o['packages-dev'] as unknown[]) ?? [])] as { name?: string; version?: string }[]) {
      const v = exact(p?.version);
      if (p?.name && v) deps.push({ ecosystem: 'Packagist', name: p.name, version: v });
      else skipped++;
    }
    return finish('composer.lock', deps, skipped);
  }

  // Pipfile.lock
  if (o._meta && (o.default || o.develop)) {
    const deps: Dep[] = [];
    let skipped = 0;
    for (const sec of [o.default, o.develop] as (Record<string, { version?: string }> | undefined)[]) {
      for (const [name, meta] of Object.entries(sec ?? {})) {
        const v = typeof meta?.version === 'string' ? exact(meta.version.replace(/^==/, '')) : null;
        if (v) deps.push({ ecosystem: 'PyPI', name, version: v });
        else skipped++;
      }
    }
    return finish('Pipfile.lock', deps, skipped);
  }

  // package.json: only exactly pinned versions can be checked
  if (o.dependencies || o.devDependencies) {
    const deps: Dep[] = [];
    let skipped = 0;
    for (const sec of [o.dependencies, o.devDependencies] as (Record<string, string> | undefined)[]) {
      for (const [name, range] of Object.entries(sec ?? {})) {
        const v = exact(range);
        if (v) deps.push({ ecosystem: 'npm', name, version: v });
        else skipped++;
      }
    }
    return finish('package.json (pinned versions only, use the lockfile for full coverage)', deps, skipped);
  }
  return null;
}

/** Detect the format from content and parse it. Returns null when unrecognised. */
export function parseDeps(text: string): ParsedDeps | null {
  const t = text.trim();
  if (!t) return null;
  if (t.startsWith('{')) return parseJson(t);

  // Cargo.lock
  if (/^\[\[package\]\]/m.test(t)) {
    const deps: Dep[] = [];
    for (const block of t.split(/^\[\[package\]\]/m).slice(1)) {
      const name = block.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
      const v = exact(block.match(/^version\s*=\s*"([^"]+)"/m)?.[1]);
      if (name && v) deps.push({ ecosystem: 'crates.io', name, version: v });
    }
    return finish('Cargo.lock', deps, 0);
  }

  // Gemfile.lock
  if (/^GEM\s*$/m.test(t) && /^\s+specs:/m.test(t)) {
    const deps: Dep[] = [];
    for (const m of t.matchAll(/^ {4}([A-Za-z0-9_.-]+) \(([^)\s]+)\)\s*$/gm)) {
      const v = exact(m[2]);
      if (v) deps.push({ ecosystem: 'RubyGems', name: m[1], version: v });
    }
    return finish('Gemfile.lock', deps, 0);
  }

  // go.sum / go.mod
  if (/^\S+ v\d+\.\d+\.\d+\S* (h1:|\/go\.mod h1:)/m.test(t) || /^module \S+/m.test(t)) {
    const deps: Dep[] = [];
    for (const m of t.matchAll(/^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]{2,}\/\S+) v(\d+\.\d+\.\d+[^\s/]*)/gm)) {
      if (!m[2].includes('+incompatible')) deps.push({ ecosystem: 'Go', name: m[1], version: m[2] });
    }
    return finish(t.includes('h1:') ? 'go.sum' : 'go.mod', deps, 0);
  }

  // requirements.txt (and pip freeze output)
  const lines = t.split('\n').map(l => l.replace(/#.*$/, '').trim()).filter(l => l && !l.startsWith('-'));
  const reqLine = /^[A-Za-z0-9][A-Za-z0-9._-]*(\[[^\]]*\])?\s*(?:(?:===|==|>=|<=|~=|!=|<|>)\s*[^\s;,]+(?:\s*,\s*(?:==|>=|<=|~=|!=|<|>)\s*[^\s;,]+)*)?\s*(?:;.*)?$/;
  if (lines.length && lines.every(l => reqLine.test(l)) && lines.some(l => /==/.test(l))) {
    const deps: Dep[] = [];
    let skipped = 0;
    for (const l of lines) {
      const m = l.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*===?\s*([^\s;,]+)/);
      const v = m ? exact(m[2]) : null;
      if (m && v) deps.push({ ecosystem: 'PyPI', name: m[1], version: v });
      else skipped++;
    }
    return finish('requirements.txt', deps, skipped);
  }
  return null;
}

// ------------------------------------------------------------
// Results
// ------------------------------------------------------------
export interface DepVuln {
  id: string;
  summary: string;
  aliases: string[];
  /** Highest CVSS base score we could derive, if any */
  cvss?: number;
  severity?: string;
  /** Fixed versions mentioned by the advisory for this package */
  fixed: string[];
  published?: string;
}

export interface DepFinding {
  dep: Dep;
  vulns: DepVuln[];
}

export interface DepsResponse {
  results: { dep: Dep; vulnIds: string[] }[];
  vulns: Record<string, DepVuln>;
  epss: Record<string, { epss: number; percentile: number }>;
  truncated?: boolean;
}

export interface RankedVuln {
  vuln: DepVuln;
  deps: Dep[];
  cves: string[];
  kev?: KevEntry;
  epss?: number;
  /** 4 = KEV, 3 = EPSS ≥ 0.1 or critical, 2 = high, 1 = other */
  tier: 1 | 2 | 3 | 4;
}

export function depLabel(d: Dep): string {
  if (d.purl) {
    const m = d.purl.match(/^pkg:([a-z]+)\/(.+)@([^?#]+)/);
    return m ? `${decodeURIComponent(m[2])}@${decodeURIComponent(m[3])}` : d.purl;
  }
  return `${d.name}@${d.version}`;
}

export function rankDepVulns(resp: DepsResponse, kevAll: KevEntry[]): RankedVuln[] {
  const kevById = new Map(kevAll.map(k => [k.cveID, k]));
  const byVuln = new Map<string, Dep[]>();
  for (const r of resp.results) for (const id of r.vulnIds) byVuln.set(id, [...(byVuln.get(id) ?? []), r.dep]);
  const out: RankedVuln[] = [];
  for (const [id, deps] of byVuln) {
    const vuln = resp.vulns[id] ?? { id, summary: '', aliases: [], fixed: [] };
    const cves = [...new Set([id, ...vuln.aliases].filter(a => /^CVE-\d{4}-\d{4,}$/.test(a)))];
    const kev = cves.map(c => kevById.get(c)).find(Boolean);
    const epss = Math.max(0, ...cves.map(c => resp.epss[c]?.epss ?? 0)) || undefined;
    const sev = (vuln.severity ?? '').toUpperCase();
    const tier: RankedVuln['tier'] = kev ? 4
      : (epss ?? 0) >= 0.1 || sev === 'CRITICAL' || (vuln.cvss ?? 0) >= 9 ? 3
        : sev === 'HIGH' || (vuln.cvss ?? 0) >= 7 ? 2 : 1;
    out.push({ vuln, deps, cves, kev, epss, tier });
  }
  return out.sort((a, b) => b.tier - a.tier || (b.epss ?? 0) - (a.epss ?? 0) || (b.vuln.cvss ?? 0) - (a.vuln.cvss ?? 0) || a.vuln.id.localeCompare(b.vuln.id));
}

export function depsMarkdown(format: string, total: number, ranked: RankedVuln[]): string {
  const lines = [`# Dependency scan (${format})`, '', `${total} packages checked against OSV.dev, CISA KEV and EPSS.`, ''];
  const kev = ranked.filter(r => r.tier === 4);
  lines.push(`**${ranked.length} vulnerabilities**: ${kev.length} actively exploited (KEV).`, '');
  for (const r of ranked) {
    lines.push(
      `- ${r.kev ? '**[KEV]** ' : ''}${r.cves[0] ?? r.vuln.id} (${r.vuln.id})${r.vuln.severity ? ` ${r.vuln.severity}` : ''}${r.epss !== undefined ? ` · EPSS ${(r.epss * 100).toFixed(1)}%` : ''}: ${r.vuln.summary || 'no summary'}`,
      `  - in: ${r.deps.map(depLabel).join(', ')}${r.vuln.fixed.length ? ` · fixed in ${r.vuln.fixed.join(', ')}` : ''}`,
    );
  }
  return lines.join('\n') + '\n';
}
