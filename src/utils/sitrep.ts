// ============================================================
// Thor — SITREP generator
// Turns the live picture into a Markdown situation report that pastes
// cleanly into Slack, Teams, Jira, GitHub or email. IPs/URLs are defanged.
// ============================================================

import type { CveRecord, IocIndicator, KevEntry } from '../types';
import type { PressureReading } from './pressure';
import type { SnapshotDiff } from './snapshot';
import type { StackMatch } from './stack';
import type { SsvcAssessment } from './ssvc';
import { kevDueStatus } from './kev';
import { defang } from './ioc';

export interface SitrepInput {
  now: Date;
  pressure: PressureReading;
  kev: KevEntry[];
  cves: CveRecord[];
  iocs: IocIndicator[];
  diff?: SnapshotDiff | null;
  stack?: StackMatch[];
  /** SSVC priority queue; its 'Act' items get their own section */
  priority?: SsvcAssessment[];
  /** How many queue items the remediation tracker marks resolved (already excluded from `priority`) */
  resolved?: number;
}

const DAY = 86_400_000;

function utcStamp(d: Date): string {
  return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

/**
 * Make untrusted text inert inside Markdown. Feed fields and shared stack
 * lines are third-party: without this, "[Patch now](https://evil)" or
 * "<img src=x onerror=…>" in a vendor/product name becomes a live link or
 * HTML wherever the SITREP is pasted (GitHub, Jira, Slack, Teams), and a
 * newline or `|` breaks out of the table. Mass-mention keywords are defused
 * so a pasted report can't page a whole Slack channel.
 */
export function md(text: string): string {
  return text
    .replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/[\\`*_{}[\]()<>#!|~]/g, ch => `\\${ch}`)
    .replace(/@(here|channel|everyone)\b/gi, '@\u200b$1')
    .trim();
}

export function buildSitrep({ now, pressure, kev, cves, iocs, diff, stack, priority, resolved = 0 }: SitrepInput): string {
  const out: string[] = [];
  const level = pressure.level.toUpperCase();
  const delta = diff?.scoreDelta ? ` (${diff.scoreDelta > 0 ? '▲' : '▼'}${Math.abs(diff.scoreDelta)} since last brief)` : '';

  const kev7 = kev.filter(k => now.getTime() - Date.parse(k.dateAdded) <= 7 * DAY);
  const rw7 = kev7.filter(k => k.knownRansomwareCampaignUse === 'Known');
  const crit = [...cves].filter(c => c.cvssScore >= 9).sort((a, b) => b.cvssScore - a.cvssScore);
  const c2 = iocs.filter(i => i.type === 'c2-ip');
  const actNow = (stack ?? []).filter(m => m.urgency === 3);
  const exposed = (stack ?? []).filter(m => m.urgency === 2);

  out.push(`# THOR SITREP — ${utcStamp(now)}`);
  out.push('');
  out.push(`**Threat pressure: ${pressure.score}/100 — ${level}**${delta}`);
  out.push('');

  // Bottom line up front
  out.push('## Bottom line');
  out.push(`- ${kev7.length} newly exploited vulnerabilit${kev7.length === 1 ? 'y' : 'ies'} added to CISA KEV in the last 7 days${rw7.length ? `, ${rw7.length} tied to ransomware` : ''}.`);
  if (stack && stack.length) {
    out.push(
      actNow.length
        ? `- **Your stack: ${actNow.length} item(s) need action now** — ${md(actNow.map(m => m.item.raw).join(', '))}.`
        : exposed.length
          ? `- Your stack: ${exposed.length} item(s) exposed to recent exploitation or critical CVEs — ${md(exposed.map(m => m.item.raw).join(', '))}.`
          : `- Your stack (${stack.length} items): no recent exploitation found.`,
    );
  }
  const act = (priority ?? []).filter(a => a.decision === 'act');
  if (priority) out.push(`- SSVC: **${act.length} Act**, ${priority.filter(a => a.decision === 'attend').length} Attend across ${priority.length} open vulnerabilities${resolved ? ` (${resolved} resolved in the tracker)` : ''}.`);
  out.push(`- ${crit.length} critical (CVSS 9+) CVEs published in the last 3 days.`);
  out.push(`- ${c2.length} active botnet C2 server${c2.length === 1 ? '' : 's'} tracked by Feodo.`);
  if (diff?.since && diff.newKev.length + diff.newCves.length + diff.newC2.length + diff.goneC2.length > 0) {
    out.push(`- Since last brief: +${diff.newKev.length} KEV, +${diff.newCves.length} CVEs, +${diff.newC2.length} / -${diff.goneC2.length} C2.`);
  }
  out.push('');

  if (act.length) {
    out.push('## SSVC: Act');
    out.push('| CVE | Vulnerability | Why | EPSS | KEV due |');
    out.push('|---|---|---|---|---|');
    for (const a of act.slice(0, 15)) {
      const why = [a.inputs.automatable ? 'automatable' : '', a.inputs.impact === 'total' ? 'total impact' : '', a.stackHits.length ? 'in your stack' : '']
        .filter(Boolean)
        .join(', ');
      const due = a.kev ? `${a.kev.dueDate}${a.due?.state === 'overdue' ? ' (overdue)' : ''}` : '—';
      out.push(`| ${a.id} | ${md(a.title)} | exploited, ${why} | ${a.epss ? `${(a.epss.epss * 100).toFixed(1)}%` : '—'} | ${due} |`);
    }
    if (act.length > 15) out.push(`\n…and ${act.length - 15} more in Thor → Priority.`);
    out.push('');
  }

  if (actNow.length || exposed.length) {
    out.push('## Your stack');
    out.push('| Item | Status | KEV (90d / all) | Overdue | Ransomware | New CVEs |');
    out.push('|---|---|---|---|---|---|');
    for (const m of [...actNow, ...exposed]) {
      out.push(`| ${md(m.item.raw)} | ${m.urgency === 3 ? 'ACT NOW' : 'Exposed'} | ${m.kevRecent.length} / ${m.kev.length} | ${m.overdue} | ${m.ransomware} | ${m.cves.length} |`);
    }
    out.push('');
  }

  if (kev7.length) {
    out.push('## Newly exploited (KEV, 7 days)');
    out.push('| CVE | Vendor / product | Due | Ransomware |');
    out.push('|---|---|---|---|');
    for (const k of kev7.slice(0, 15)) {
      out.push(`| ${k.cveID} | ${md(`${k.vendorProject} ${k.product}`)} | ${k.dueDate} | ${k.knownRansomwareCampaignUse === 'Known' ? 'yes' : ''} |`);
    }
    if (kev7.length > 15) out.push(`\n_+${kev7.length - 15} more_`);
    out.push('');
  }

  const dueSoon = kev
    .map(k => ({ k, due: kevDueStatus(k.dueDate, now) }))
    .filter(x => x.due.state === 'due-soon')
    .sort((a, b) => (a.due.days ?? 0) - (b.due.days ?? 0));
  if (dueSoon.length) {
    out.push('## Remediation deadlines (next 7 days)');
    for (const { k, due } of dueSoon.slice(0, 10)) {
      out.push(`- **${k.cveID}** ${md(`${k.vendorProject} ${k.product}`)} — ${due.days === 0 ? 'due today' : `due in ${due.days}d`} (${k.dueDate})`);
    }
    out.push('');
  }

  if (crit.length) {
    out.push('## Critical CVEs (last 3 days)');
    for (const c of crit.slice(0, 8)) {
      const vendor = c.vendors.length ? ` — ${md(c.vendors.slice(0, 2).join(', '))}` : '';
      out.push(`- **${c.id}** CVSS ${c.cvssScore.toFixed(1)}${vendor}: ${md(c.description.slice(0, 160))}${c.description.length > 160 ? '…' : ''}`);
    }
    out.push('');
  }

  if (c2.length) {
    const byFamily = new Map<string, IocIndicator[]>();
    c2.forEach(i => byFamily.set(i.threat, [...(byFamily.get(i.threat) ?? []), i]));
    out.push('## Botnet C2 (Feodo Tracker)');
    for (const [family, list] of [...byFamily.entries()].sort((a, b) => b[1].length - a[1].length)) {
      out.push(`- **${md(family)}** (${list.length}): ${list.slice(0, 6).map(i => `\`${defang(i.value)}\``).join(', ')}${list.length > 6 ? ', …' : ''}`);
    }
    out.push('');
  }

  out.push('## Pressure breakdown');
  for (const f of pressure.factors) {
    out.push(`- ${f.label}: ${f.value} → ${f.points.toFixed(1)}/${f.max}`);
  }
  out.push('');
  out.push('---');
  out.push('_Generated by Thor from CISA KEV, NVD, Feodo Tracker, DShield and OpenPhish. Indicators are defanged._');
  return out.join('\n') + '\n';
}
