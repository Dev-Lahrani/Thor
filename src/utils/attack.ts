// ============================================================
// Thor — CVE → MITRE ATT&CK
// Follows the shape of MITRE Engenuity's "Mapping ATT&CK to CVE for
// Impact" methodology: an *exploitation technique* (how the bug is reached)
// plus *impact techniques* (what exploiting it gives the attacker), derived
// from the CVSS vector / description and the CWE weakness class.
// A heuristic aid for threat modelling and detection coverage, not ground truth.
// ============================================================

export type Tactic =
  | 'Initial Access'
  | 'Execution'
  | 'Persistence'
  | 'Privilege Escalation'
  | 'Defense Evasion'
  | 'Credential Access'
  | 'Discovery'
  | 'Collection'
  | 'Command and Control'
  | 'Impact';

export interface Technique {
  id: string;
  name: string;
  tactic: Tactic;
}

export const TACTIC_ORDER: Tactic[] = [
  'Initial Access',
  'Execution',
  'Persistence',
  'Privilege Escalation',
  'Defense Evasion',
  'Credential Access',
  'Discovery',
  'Collection',
  'Command and Control',
  'Impact',
];

const T = (id: string, name: string, tactic: Tactic): Technique => ({ id, name, tactic });

export const TECHNIQUES = {
  publicApp: T('T1190', 'Exploit Public-Facing Application', 'Initial Access'),
  clientExec: T('T1203', 'Exploitation for Client Execution', 'Execution'),
  privEsc: T('T1068', 'Exploitation for Privilege Escalation', 'Privilege Escalation'),
  cmd: T('T1059', 'Command and Scripting Interpreter', 'Execution'),
  webShell: T('T1505.003', 'Web Shell', 'Persistence'),
  validAccounts: T('T1078', 'Valid Accounts', 'Defense Evasion'),
  defaultAccounts: T('T1078.001', 'Default Accounts', 'Persistence'),
  defenseEvasion: T('T1211', 'Exploitation for Defense Evasion', 'Defense Evasion'),
  subvertTrust: T('T1553', 'Subvert Trust Controls', 'Defense Evasion'),
  unsecuredCreds: T('T1552', 'Unsecured Credentials', 'Credential Access'),
  sessionCookie: T('T1539', 'Steal Web Session Cookie', 'Credential Access'),
  fileDiscovery: T('T1083', 'File and Directory Discovery', 'Discovery'),
  localData: T('T1005', 'Data from Local System', 'Collection'),
  infoRepos: T('T1213', 'Data from Information Repositories', 'Collection'),
  proxy: T('T1090', 'Proxy', 'Command and Control'),
  dos: T('T1499', 'Endpoint Denial of Service', 'Impact'),
  dataManip: T('T1565', 'Data Manipulation', 'Impact'),
} as const;

/** CWE → impact techniques. Covers the ~45 CWEs behind >90% of KEV entries. */
const CWE_IMPACT: Record<string, Technique[]> = {};
const map = (ids: number[], techs: Technique[]) => ids.forEach(id => (CWE_IMPACT[`CWE-${id}`] = techs));
const t = TECHNIQUES;
// Code execution: injection, memory corruption, deserialisation, type confusion
map([77, 78, 74, 94, 95, 917, 1336], [t.cmd]);
map([787, 416, 119, 120, 121, 122, 124, 415, 843, 190, 191, 502, 1321, 470], [t.cmd]);
// File write / upload -> web shell persistence
map([434, 73], [t.webShell, t.cmd]);
// Path traversal / file read / XXE / info disclosure
map([22, 23, 24, 35, 36, 59, 552], [t.fileDiscovery, t.localData]);
map([611, 200, 125, 497, 538], [t.localData]);
map([89, 943], [t.infoRepos, t.dataManip]);
// Authentication / authorisation flaws -> acting as a legitimate user
map([287, 288, 290, 294, 302, 306, 862, 863, 284, 285, 639, 425, 1390, 640], [t.validAccounts]);
map([798, 1392, 1393, 521], [t.defaultAccounts]);
map([522, 256, 312, 319, 532, 916], [t.unsecuredCreds]);
// Privilege management
map([269, 250, 264, 266, 732, 276, 281, 268], [t.privEsc]);
// Security feature bypass / trust
map([693, 1188, 358, 642], [t.defenseEvasion]);
map([347, 295, 345, 494], [t.subvertTrust]);
// Web client-side
map([79, 352, 1021, 601], [t.sessionCookie]);
// SSRF -> reach internal services through the victim
map([918], [t.proxy]);
// Resource exhaustion
map([400, 404, 770, 674, 835, 399, 401], [t.dos]);
// Races are mostly local privilege escalation
map([362, 367], [t.privEsc]);

export interface AttackInput {
  cwes: string[];
  /** CVSS v2/v3/v4 vector if known */
  vector?: string;
  /** Description text, used when there is no vector */
  text?: string;
}

export interface AttackMapping {
  exploitation: Technique;
  impacts: Technique[];
  /** True when the exploitation technique was inferred from text */
  inferred: boolean;
}

function vectorMap(vector: string | undefined): Record<string, string> | null {
  if (!vector) return null;
  const m: Record<string, string> = {};
  for (const p of vector.split('/')) {
    const [k, v] = p.split(':');
    if (k && v) m[k] = v;
  }
  return m.AV ? m : null;
}

const UI_RE = /\b(user interaction|crafted (file|document|email|web ?page|link)|malicious (file|document|web ?page|link)|visit(s|ing)?|open(s|ing)? a |browser|convinc)/i;
const LOCAL_RE = /\b(local(ly)?|privilege escalation|elevation of privilege|escalate privileges|authenticated local)\b/i;

export function attackFor({ cwes, vector, text = '' }: AttackInput): AttackMapping {
  const v = vectorMap(vector);
  const privEscCwe = cwes.some(c => CWE_IMPACT[c]?.includes(t.privEsc));
  let exploitation: Technique;
  if (v) {
    if (v.AV === 'L' || v.AV === 'P') exploitation = t.privEsc;
    else if (v.UI === 'R' || v.UI === 'P' || v.UI === 'A') exploitation = t.clientExec;
    else exploitation = t.publicApp;
  } else if (LOCAL_RE.test(text) || privEscCwe) exploitation = t.privEsc;
  else if (UI_RE.test(text)) exploitation = t.clientExec;
  else exploitation = t.publicApp;

  const seen = new Set<string>([exploitation.id]);
  const impacts: Technique[] = [];
  for (const c of cwes) {
    for (const tech of CWE_IMPACT[c] ?? []) {
      if (seen.has(tech.id)) continue;
      seen.add(tech.id);
      impacts.push(tech);
    }
  }
  // Text fallback when the CWE is generic (CWE-20) or missing
  if (!impacts.length && /code execution|execute arbitrary|command injection/i.test(text)) impacts.push(t.cmd);
  return { exploitation, impacts, inferred: !v };
}

export function techniqueUrl(id: string): string {
  return `https://attack.mitre.org/techniques/${id.replace('.', '/')}/`;
}

export interface TechniqueCount {
  technique: Technique;
  count: number;
  /** CVE ids contributing, newest first */
  cves: string[];
}

/** Aggregate techniques over many mappings (for the matrix view). */
export function countTechniques(rows: Array<{ id: string; mapping: AttackMapping }>): TechniqueCount[] {
  const by = new Map<string, TechniqueCount>();
  for (const { id, mapping } of rows) {
    for (const tech of [mapping.exploitation, ...mapping.impacts]) {
      const cur = by.get(tech.id) ?? { technique: tech, count: 0, cves: [] };
      cur.count++;
      cur.cves.push(id);
      by.set(tech.id, cur);
    }
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.technique.id.localeCompare(b.technique.id));
}
