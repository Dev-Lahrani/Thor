// ============================================================
// Thor — SSVC prioritisation
// Stakeholder-Specific Vulnerability Categorization, modelled on the CISA
// SSVC decision tree. Instead of "CVSS 9.8, panic", every vulnerability gets
// one of four decisions — Track, Track*, Attend, Act — from four questions:
//
//   Exploitation   none | poc | active      (KEV ⇒ active; EPSS ≥ 10% ⇒ poc)
//   Automatable    yes | no                 (AV:N + AC:L + PR:N + UI:N)
//   Tech. impact   partial | total          (C:H + I:H, or code-exec wording)
//   Mission        low | medium | high      (does it hit *your* declared stack?)
//
// Every answer carries the evidence used, and whether it was read from the
// CVSS vector or inferred from text, so the decision is auditable.
// ============================================================

import type { CveRecord, KevEntry } from '../types';
import { kevDueStatus, type KevDueState } from './kev';
import { cveMatchesItem, kevMatchesItem, type StackItem } from './stack';

export type Exploitation = 'none' | 'poc' | 'active';
export type TechnicalImpact = 'partial' | 'total';
export type MissionImpact = 'low' | 'medium' | 'high';
export type Decision = 'track' | 'track*' | 'attend' | 'act';

export interface SsvcInputs {
  exploitation: Exploitation;
  automatable: boolean;
  impact: TechnicalImpact;
  mission: MissionImpact;
}

/** EPSS probability at/above which an unlisted CVE is treated as having a public PoC. */
export const EPSS_POC_THRESHOLD = 0.1;

export const DECISION_RANK: Record<Decision, number> = { act: 3, attend: 2, 'track*': 1, track: 0 };

export const DECISION_INFO: Record<Decision, { label: string; meaning: string }> = {
  act: { label: 'Act', meaning: 'Remediate as soon as possible — out-of-cycle, leadership aware' },
  attend: { label: 'Attend', meaning: 'Remediate sooner than standard update timelines' },
  'track*': { label: 'Track*', meaning: 'Standard timelines, but watch closely for change' },
  track: { label: 'Track', meaning: 'Remediate within standard update timelines' },
};

// Decision table indexed [exploitation][automatable][impact] -> [low, medium, high] mission.
const TREE: Record<Exploitation, Record<'no' | 'yes', Record<TechnicalImpact, [Decision, Decision, Decision]>>> = {
  none: {
    no: { partial: ['track', 'track', 'track'], total: ['track', 'track', 'track*'] },
    yes: { partial: ['track', 'track', 'attend'], total: ['track', 'track', 'attend'] },
  },
  poc: {
    no: { partial: ['track', 'track', 'track*'], total: ['track', 'track*', 'attend'] },
    yes: { partial: ['track', 'track', 'attend'], total: ['track', 'track*', 'attend'] },
  },
  active: {
    no: { partial: ['track', 'track', 'attend'], total: ['track', 'attend', 'act'] },
    yes: { partial: ['attend', 'attend', 'act'], total: ['attend', 'act', 'act'] },
  },
};

const MISSION_INDEX: Record<MissionImpact, 0 | 1 | 2> = { low: 0, medium: 1, high: 2 };

export function ssvcDecide(i: SsvcInputs): Decision {
  return TREE[i.exploitation][i.automatable ? 'yes' : 'no'][i.impact][MISSION_INDEX[i.mission]];
}

// ------------------------------------------------------------
// Signal extraction
// ------------------------------------------------------------

export interface VectorSignals {
  automatable: boolean;
  total: boolean;
}

/** Read automatability / total impact from a CVSS v2, v3.x or v4.0 vector. null if unparseable. */
export function vectorSignals(vector: string | undefined): VectorSignals | null {
  if (!vector) return null;
  const m: Record<string, string> = {};
  for (const part of vector.split('/')) {
    const [k, v] = part.split(':');
    if (k && v) m[k] = v;
  }
  if (!m.AV) return null;
  if (m.Au) {
    // CVSS v2: no UI metric; Au:N ≈ PR:N; "C" = complete
    return {
      automatable: m.AV === 'N' && m.AC === 'L' && m.Au === 'N',
      total: m.C === 'C' && m.I === 'C',
    };
  }
  const c = m.C ?? m.VC; // v4 uses VC/VI/VA
  const i = m.I ?? m.VI;
  return {
    automatable: m.AV === 'N' && m.AC === 'L' && m.PR === 'N' && m.UI === 'N' && (m.AT ?? 'N') === 'N',
    total: c === 'H' && i === 'H',
  };
}

const TOTAL_RE = /\b(remote code execution|code execution|execute arbitrary (code|commands)|command injection|os command|arbitrary command|authentication bypass|auth(entication)? bypass|privilege escalation|elevation of privilege|deserializ|arbitrary file upload|take ?over|full control|root access|sql injection)\b/i;
const AUTOMATABLE_RE = /\b(unauthenticated|pre-?auth(entication)?|without authentication|remote,? unauthenticated|wormable|no authentication)\b/i;
const NEEDS_USER_RE = /\b(user interaction|social engineering|convinc|crafted (file|document|email|link)|malicious (file|document|link)|open(s|ing)? a )/i;

/** Fallback when there is no vector (KEV-only rows): conservative keyword reading. */
export function textSignals(text: string): VectorSignals {
  return {
    automatable: AUTOMATABLE_RE.test(text) && !NEEDS_USER_RE.test(text),
    total: TOTAL_RE.test(text),
  };
}

// ------------------------------------------------------------
// Assessment
// ------------------------------------------------------------

export interface EpssScore {
  /** Probability of exploitation activity in the next 30 days (0–1) */
  epss: number;
  /** Percentile among all scored CVEs (0–1) */
  percentile: number;
}

export interface SsvcAssessment {
  id: string;
  decision: Decision;
  inputs: SsvcInputs;
  /** Human-readable reason for each of the four answers */
  why: Record<keyof SsvcInputs, string>;
  /** True when automatable/impact came from text, not a CVSS vector */
  inferred: boolean;
  /** Which stack lines this CVE hits */
  stackHits: string[];
  kev?: KevEntry;
  cve?: CveRecord;
  epss?: EpssScore;
  due?: { state: KevDueState; days: number | null };
  title: string;
}

export interface AssessInput {
  id: string;
  kev?: KevEntry;
  cve?: CveRecord;
  epss?: EpssScore;
  /** null = no stack declared (mission defaults to medium) */
  stack: StackItem[] | null;
  now?: Date;
}

function pct(n: number): string {
  return `${(n * 100).toFixed(n < 0.01 ? 2 : 1)}%`;
}

export function assessVulnerability({ id, kev, cve, epss, stack, now = new Date() }: AssessInput): SsvcAssessment {
  // Exploitation
  let exploitation: Exploitation = 'none';
  let exWhy = epss ? `No known exploitation; EPSS ${pct(epss.epss)}` : 'No known exploitation';
  if (kev || cve?.cisaExploitPoc) {
    exploitation = 'active';
    exWhy = kev
      ? `CISA KEV since ${kev.dateAdded}${kev.knownRansomwareCampaignUse === 'Known' ? ' · used by ransomware' : ''}`
      : 'Flagged exploited by CISA in NVD';
  } else if (epss && epss.epss >= EPSS_POC_THRESHOLD) {
    exploitation = 'poc';
    exWhy = `EPSS ${pct(epss.epss)} (top ${pct(1 - epss.percentile)}) — exploitation likely`;
  }

  // Automatable + technical impact
  const vec = vectorSignals(cve?.cvssVector);
  const text = [kev?.vulnerabilityName, kev?.shortDescription, cve?.description].filter(Boolean).join(' ');
  const sig = vec ?? textSignals(text);
  const inferred = !vec;
  const autoWhy = vec
    ? sig.automatable
      ? 'Network, low complexity, no privileges, no user interaction'
      : 'Needs privileges, user interaction or local/complex access'
    : sig.automatable
      ? 'Description says unauthenticated/pre-auth (inferred)'
      : 'No sign of unauthenticated remote exploitation (inferred)';
  const impWhy = vec
    ? sig.total
      ? 'High confidentiality and integrity impact'
      : 'Limited confidentiality or integrity impact'
    : sig.total
      ? 'Code execution / auth bypass class (inferred)'
      : 'Limited impact class (inferred)';

  // Mission: your stack
  const stackHits = stack
    ? stack
        .filter(item => (kev && kevMatchesItem(kev, item)) || (cve && cveMatchesItem(cve, item)))
        .map(item => item.raw)
    : [];
  const mission: MissionImpact = stack === null || stack.length === 0 ? 'medium' : stackHits.length ? 'high' : 'low';
  const missionWhy =
    mission === 'high'
      ? `In your stack: ${stackHits.join(', ')}`
      : mission === 'low'
        ? 'Not in your declared stack'
        : 'No stack declared — assumed medium';

  const inputs: SsvcInputs = { exploitation, automatable: sig.automatable, impact: sig.total ? 'total' : 'partial', mission };
  const due = kev ? kevDueStatus(kev.dueDate, now) : undefined;
  const title = kev
    ? `${kev.vendorProject} ${kev.product} — ${kev.vulnerabilityName}`
    : cve
      ? cve.description.split(/(?<=\.)\s/)[0].slice(0, 160)
      : id;

  return {
    id,
    decision: ssvcDecide(inputs),
    inputs,
    why: { exploitation: exWhy, automatable: autoWhy, impact: impWhy, mission: missionWhy },
    inferred,
    stackHits,
    kev,
    cve,
    epss,
    due: due ? { state: due.state, days: due.days } : undefined,
    title,
  };
}

export interface QueueInput {
  kev: KevEntry[];
  cves: CveRecord[];
  epss: Record<string, EpssScore>;
  stack: StackItem[] | null;
  now?: Date;
}

/**
 * Union of recent KEV entries and fresh NVD CVEs, de-duplicated by CVE id and
 * ranked: decision → overdue first → EPSS → CVSS.
 */
export function buildPriorityQueue({ kev, cves, epss, stack, now = new Date() }: QueueInput): SsvcAssessment[] {
  const byId = new Map<string, { kev?: KevEntry; cve?: CveRecord }>();
  for (const k of kev) byId.set(k.cveID.toUpperCase(), { kev: k });
  for (const c of cves) {
    const key = c.id.toUpperCase();
    byId.set(key, { ...byId.get(key), cve: c });
  }
  const out = [...byId.entries()].map(([id, v]) =>
    assessVulnerability({ id, ...v, epss: epss[id], stack, now }),
  );
  const overdueRank = (a: SsvcAssessment) => (a.due?.state === 'overdue' ? 1 : 0);
  return out.sort(
    (a, b) =>
      DECISION_RANK[b.decision] - DECISION_RANK[a.decision] ||
      overdueRank(b) - overdueRank(a) ||
      (b.epss?.epss ?? -1) - (a.epss?.epss ?? -1) ||
      (b.cve?.cvssScore ?? 0) - (a.cve?.cvssScore ?? 0) ||
      a.id.localeCompare(b.id),
  );
}

export function countDecisions(items: SsvcAssessment[]): Record<Decision, number> {
  const c: Record<Decision, number> = { act: 0, attend: 0, 'track*': 0, track: 0 };
  for (const i of items) c[i.decision]++;
  return c;
}
