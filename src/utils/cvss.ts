// ============================================================
// Thor — CVSS vector decoder
// Turns "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H" into plain English,
// with each metric marked by how much it worsens exploitability/impact.
// ============================================================

export type MetricRisk = 'bad' | 'warn' | 'ok';

export interface DecodedMetric {
  key: string;
  name: string;
  value: string;
  meaning: string;
  risk: MetricRisk;
}

export interface DecodedVector {
  version: string | null;
  metrics: DecodedMetric[];
  /** One-sentence plain-English summary */
  summary: string;
}

type Table = Record<string, { name: string; values: Record<string, [string, MetricRisk]> }>;

const V3: Table = {
  AV: { name: 'Attack vector', values: { N: ['Network — exploitable remotely', 'bad'], A: ['Adjacent network only', 'warn'], L: ['Local access required', 'ok'], P: ['Physical access required', 'ok'] } },
  AC: { name: 'Attack complexity', values: { L: ['Low — no special conditions', 'bad'], H: ['High — needs specific conditions', 'ok'] } },
  PR: { name: 'Privileges required', values: { N: ['None — unauthenticated', 'bad'], L: ['Low — basic user account', 'warn'], H: ['High — admin account', 'ok'] } },
  UI: { name: 'User interaction', values: { N: ['None — no victim action needed', 'bad'], R: ['Required — victim must act', 'ok'] } },
  S: { name: 'Scope', values: { U: ['Unchanged — stays in the component', 'ok'], C: ['Changed — can break out to other components', 'bad'] } },
  C: { name: 'Confidentiality', values: { H: ['High — total information disclosure', 'bad'], L: ['Low — limited disclosure', 'warn'], N: ['None', 'ok'] } },
  I: { name: 'Integrity', values: { H: ['High — attacker can modify anything', 'bad'], L: ['Low — limited modification', 'warn'], N: ['None', 'ok'] } },
  A: { name: 'Availability', values: { H: ['High — full denial of service', 'bad'], L: ['Low — degraded performance', 'warn'], N: ['None', 'ok'] } },
};

const V2: Table = {
  AV: { name: 'Access vector', values: { N: ['Network — exploitable remotely', 'bad'], A: ['Adjacent network only', 'warn'], L: ['Local access required', 'ok'] } },
  AC: { name: 'Access complexity', values: { L: ['Low', 'bad'], M: ['Medium', 'warn'], H: ['High', 'ok'] } },
  Au: { name: 'Authentication', values: { N: ['None — unauthenticated', 'bad'], S: ['Single login', 'warn'], M: ['Multiple logins', 'ok'] } },
  C: { name: 'Confidentiality', values: { C: ['Complete', 'bad'], P: ['Partial', 'warn'], N: ['None', 'ok'] } },
  I: { name: 'Integrity', values: { C: ['Complete', 'bad'], P: ['Partial', 'warn'], N: ['None', 'ok'] } },
  A: { name: 'Availability', values: { C: ['Complete', 'bad'], P: ['Partial', 'warn'], N: ['None', 'ok'] } },
};

export function decodeCvssVector(vector: string): DecodedVector {
  const parts = (vector || '').trim().split('/').filter(Boolean);
  let version: string | null = null;
  if (parts[0]?.startsWith('CVSS:')) version = parts.shift()!.slice(5);
  const table = version ? V3 : V2;
  if (!version && parts.some(p => p.startsWith('Au:'))) version = '2.0';

  const metrics: DecodedMetric[] = [];
  for (const part of parts) {
    const [key, value] = part.split(':');
    const def = table[key];
    const v = def?.values[value];
    if (!def || !v) continue; // temporal/environmental or unknown metrics are skipped
    metrics.push({ key, name: def.name, value, meaning: v[0], risk: v[1] });
  }

  const get = (k: string) => metrics.find(m => m.key === k)?.value;
  const bits: string[] = [];
  const av = get('AV');
  bits.push(av === 'N' ? 'Remotely exploitable' : av === 'A' ? 'Exploitable from the adjacent network' : av === 'L' ? 'Needs local access' : av === 'P' ? 'Needs physical access' : 'Exploitable');
  const pr = get('PR') ?? get('Au');
  if (pr === 'N') bits.push('without authentication');
  else if (pr) bits.push('by an authenticated attacker');
  const ui = get('UI');
  if (ui === 'N') bits.push('and with no user interaction');
  else if (ui === 'R') bits.push('but a user must be tricked into acting');
  const impacts = (['C', 'I', 'A'] as const).filter(k => ['H', 'C'].includes(get(k) ?? ''));
  const impactWords: Record<string, string> = { C: 'data theft', I: 'tampering', A: 'outage' };
  let summary = bits.join(' ');
  if (impacts.length === 3) summary += ' — full compromise (data theft, tampering and outage).';
  else if (impacts.length) summary += ` — severe ${impacts.map(k => impactWords[k]).join(' and ')}.`;
  else summary += '.';
  if (get('S') === 'C') summary += ' Impact can spread beyond the vulnerable component.';

  return { version, metrics, summary: metrics.length ? summary : 'No CVSS base metrics available.' };
}
