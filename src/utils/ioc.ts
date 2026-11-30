// ============================================================
// Thor — IOC helpers
// Defanging and machine-readable exports (Suricata rules, STIX 2.1).
// Pure functions, unit-tested in ioc.test.ts.
// ============================================================

import type { IocIndicator } from '../types';

// ------------------------------------------------------------
// Defanging — safe to paste into tickets, chat, and email
// ------------------------------------------------------------
export function defang(value: string): string {
  return value
    .replace(/^http(s?):\/\//i, (_m, s: string) => `hxxp${s}[://]`)
    .replace(/\./g, '[.]')
    .replace(/@/g, '[@]');
}

// ------------------------------------------------------------
// Suricata rules for IP indicators
// ------------------------------------------------------------
const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isIpv4(value: string): boolean {
  return IPV4.test(value);
}

/** Strip characters that would break out of a Suricata msg:"..." option. */
function ruleSafe(text: string): string {
  return text.replace(/["';\\|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/**
 * Build Suricata `alert` rules, one per IP indicator, matching traffic in
 * either direction. Non-IP indicators (URLs) are skipped. SIDs start in the
 * local-use range (>= 1,000,000) so they won't collide with ET/Talos sets.
 */
export function buildSuricataRules(iocs: IocIndicator[], sidBase = 9_100_000): string {
  const header = [
    '# Thor — generated Suricata rules',
    `# Generated: ${new Date().toISOString()}`,
    '# Review before deploying. Sources: Feodo Tracker (C2), DShield (attack sources).',
  ];
  let sid = sidBase;
  const rules = iocs
    .filter(i => (i.type === 'c2-ip' || i.type === 'attacker-ip') && isIpv4(i.value))
    .map(i => {
      const kind = i.type === 'c2-ip' ? 'C2' : 'Attack source';
      const msg = ruleSafe(`THOR ${kind} ${i.threat} (${i.source})`);
      return `alert ip [${i.value}] any <> $HOME_NET any (msg:"${msg}"; classtype:trojan-activity; sid:${sid++}; rev:1; metadata:created_by thor;)`;
    });
  return [...header, ...rules].join('\n') + '\n';
}

// ------------------------------------------------------------
// STIX 2.1 bundle
// ------------------------------------------------------------
function stixString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function stixPattern(ioc: IocIndicator): string | null {
  if (ioc.type === 'phishing-url') return `[url:value = '${stixString(ioc.value)}']`;
  if (isIpv4(ioc.value)) return `[ipv4-addr:value = '${ioc.value}']`;
  return null;
}

const CONFIDENCE: Record<IocIndicator['confidence'], number> = { low: 30, medium: 60, high: 85 };

export interface StixObject {
  type: string;
  spec_version?: string;
  id: string;
  [key: string]: unknown;
}

export interface StixBundle {
  type: 'bundle';
  id: string;
  objects: StixObject[];
}

/** Convert indicators into a STIX 2.1 bundle of `indicator` SDOs. */
export function buildStixBundle(
  iocs: IocIndicator[],
  now: Date = new Date(),
  uuid: () => string = () => crypto.randomUUID(),
): StixBundle {
  const ts = now.toISOString();
  const objects: StixObject[] = [];
  for (const ioc of iocs) {
    const pattern = stixPattern(ioc);
    if (!pattern) continue;
    const validFrom = ioc.firstSeen && !Number.isNaN(Date.parse(ioc.firstSeen))
      ? new Date(ioc.firstSeen).toISOString()
      : ts;
    objects.push({
      type: 'indicator',
      spec_version: '2.1',
      id: `indicator--${uuid()}`,
      created: ts,
      modified: ts,
      name: `${ioc.threat} — ${ioc.value}`,
      indicator_types: [ioc.type === 'phishing-url' ? 'malicious-activity' : ioc.type === 'c2-ip' ? 'malicious-activity' : 'anomalous-activity'],
      pattern,
      pattern_type: 'stix',
      valid_from: validFrom,
      confidence: CONFIDENCE[ioc.confidence],
      labels: [ioc.type, ioc.source.toLowerCase()],
      external_references: [{ source_name: ioc.source }],
    });
  }
  return { type: 'bundle', id: `bundle--${uuid()}`, objects };
}
