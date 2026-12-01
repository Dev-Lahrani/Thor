import React, { useMemo, useState } from 'react';
import { Gauge, History, Skull, FileText, Copy, Check, Download, Printer } from 'lucide-react';
import { useThreat } from '../context/ThreatContext';
import { computePressure, type PressureLevel } from '../utils/pressure';
import { diffSnapshot, sessionBaseline } from '../utils/snapshot';
import { formatRelativeTime } from '../utils/helpers';
import { buildSitrep } from '../utils/sitrep';
import { matchStack, parseStack } from '../utils/stack';
import { useStackText } from '../hooks/useStack';
import { KevPulse } from '../components/KevPulse';
import { AttackMatrix } from '../components/AttackMatrix';
import { buildPriorityQueue } from '../utils/ssvc';
import { useRemediation } from '../hooks/useRemediation';
import { isResolved } from '../utils/remediation';

const LEVEL_STYLE: Record<PressureLevel, { text: string; bg: string; label: string; color: string }> = {
  low: { text: 'text-low', bg: 'bg-low', label: 'Low', color: 'var(--color-low)' },
  guarded: { text: 'text-ok', bg: 'bg-ok', label: 'Guarded', color: 'var(--color-ok)' },
  elevated: { text: 'text-med', bg: 'bg-med', label: 'Elevated', color: 'var(--color-med)' },
  high: { text: 'text-high', bg: 'bg-high', label: 'High', color: 'var(--color-high)' },
  severe: { text: 'text-crit', bg: 'bg-crit', label: 'Severe', color: 'var(--color-crit)' },
};

const SEGMENTS = 25;

export const BriefPage: React.FC = () => {
  const { kev, kevAll, cves, iocs, epss, lastUpdated } = useThreat();
  const [stackText] = useStackText();
  const [includeStack, setIncludeStack] = useState(true);
  const [copied, setCopied] = useState(false);
  // Recompute when a refresh lands (lastUpdated) so 'now' stays current
  const pressure = useMemo(
    () => computePressure({ kev, cves, iocs, now: lastUpdated ?? undefined }),
    [kev, cves, iocs, lastUpdated],
  );
  const style = LEVEL_STYLE[pressure.level];

  const diff = useMemo(
    () =>
      diffSnapshot(sessionBaseline(), {
        at: new Date().toISOString(),
        kev: kev.map(k => k.cveID),
        cves: cves.map(c => c.id),
        c2: iocs.filter(i => i.type === 'c2-ip').map(i => i.value),
        score: pressure.score,
      }),
    [kev, cves, iocs, pressure.score],
  );
  const newKevEntries = useMemo(() => {
    const ids = new Set(diff.newKev);
    return kev.filter(k => ids.has(k.cveID));
  }, [kev, diff.newKev]);
  const stack = useMemo(() => matchStack(parseStack(stackText), kevAll, cves), [stackText, kevAll, cves]);

  const [remediation] = useRemediation();
  const { priority, resolved } = useMemo(() => {
    const items = parseStack(stackText);
    const all = buildPriorityQueue({ kev, cves, epss, stack: includeStack && items.length ? items : null, now: lastUpdated ?? undefined });
    const open = all.filter(a => !isResolved(remediation, a.id));
    return { priority: open, resolved: all.length - open.length };
  }, [kev, cves, epss, stackText, includeStack, lastUpdated, remediation]);

  const sitrep = useMemo(
    () =>
      buildSitrep({
        now: lastUpdated ?? new Date(),
        pressure,
        kev,
        cves,
        iocs,
        diff,
        stack: includeStack ? stack : undefined,
        priority,
        resolved,
      }),
    [lastUpdated, pressure, kev, cves, iocs, diff, stack, includeStack, priority, resolved],
  );

  const copySitrep = async () => {
    try {
      await navigator.clipboard.writeText(sitrep);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  };

  const downloadSitrep = () => {
    const url = URL.createObjectURL(new Blob([sitrep], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `thor-sitrep-${(lastUpdated ?? new Date()).toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const newCritCves = useMemo(() => {
    const ids = new Set(diff.newCves);
    return cves.filter(c => ids.has(c.id) && c.cvssScore >= 9).sort((a, b) => b.cvssScore - a.cvssScore);
  }, [cves, diff.newCves]);
  const lit = Math.round((pressure.score / 100) * SEGMENTS);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl font-bold text-ink flex items-center gap-3">
            <span className="w-9 h-9 rounded bg-surface flex items-center justify-center border border-line">
              <Gauge className="w-4 h-4 text-accent" />
            </span>
            Brief
            <span className="hidden print:inline font-mono text-xs text-dim font-normal">
              Thor · {(lastUpdated ?? new Date()).toISOString().slice(0, 16).replace('T', ' ')} UTC
            </span>
          </h2>
          <p className="text-xs text-dim mt-1 font-mono">
            The landscape in one reading — pressure index, what changed, and a shareable situation report
          </p>
        </div>
        <button onClick={() => window.print()} className="no-print btn-secondary !py-1.5 flex items-center gap-1.5" title="Print, or save as PDF from the print dialog">
          <Printer className="w-3.5 h-3.5" /> Print / PDF
        </button>
      </div>

      {/* Threat Pressure Index */}
      <section className="panel border-l-2 p-5" style={{ borderLeftColor: style.color }}>
        <div className="flex items-start gap-8 flex-wrap">
          <div className="min-w-[220px]">
            <span className="stat-label">Threat pressure index</span>
            <div className="flex items-baseline gap-3 mt-2">
              <span className={`font-mono font-bold text-6xl leading-none ${style.text}`}>{pressure.score}</span>
              <span className="font-mono text-dim text-sm">/ 100</span>
            </div>
            <div className="flex items-center gap-3 mt-2">
              <span className={`font-mono uppercase tracking-[1.6px] text-sm ${style.text}`}>{style.label}</span>
              {diff.scoreDelta !== null && diff.scoreDelta !== 0 && (
                <span className={`font-mono text-xs ${diff.scoreDelta > 0 ? 'text-crit' : 'text-ok'}`} title="Change since your last visit">
                  {diff.scoreDelta > 0 ? '▲' : '▼'} {Math.abs(diff.scoreDelta)}
                </span>
              )}
            </div>
            <div className="flex gap-[3px] mt-4" aria-hidden>
              {Array.from({ length: SEGMENTS }, (_, i) => (
                <span key={i} className={`h-3 w-2 rounded-[1px] ${i < lit ? style.bg : 'bg-surface2'}`} />
              ))}
            </div>
          </div>

          <div className="flex-1 min-w-[300px]">
            <span className="stat-label block mb-2">What's driving it</span>
            <ul className="space-y-2">
              {pressure.factors.map(f => (
                <li key={f.key} className="flex items-center gap-3" title={f.hint}>
                  <span className="text-xs text-muted w-52 truncate">{f.label}</span>
                  <span className="font-mono text-[11px] text-ink w-10 text-right">{f.value}</span>
                  <span className="flex-1 h-1.5 bg-surface2 rounded-sm overflow-hidden">
                    <span className="block h-full bg-accent" style={{ width: `${(f.points / f.max) * 100}%` }} />
                  </span>
                  <span className="font-mono text-[10.5px] text-dim w-14 text-right">
                    {f.points.toFixed(1)}/{f.max}
                  </span>
                </li>
              ))}
            </ul>
            <p className="font-mono text-[10px] text-dim mt-3">
              Each factor saturates — the first few events count most — so one noisy feed can't max the index.
            </p>
          </div>
        </div>
      </section>

      <KevPulse kevAll={kevAll} now={lastUpdated ?? undefined} />

      <AttackMatrix kev={kev} now={lastUpdated ?? undefined} />

      {/* Since your last visit */}
      <section>
        <h3 className="label-mono text-[11.5px] font-semibold text-muted mb-3 flex items-center gap-2">
          <History className="w-3.5 h-3.5 text-accent" />
          Since your last visit
          {diff.since && <span className="text-dim normal-case tracking-normal">· {formatRelativeTime(diff.since)}</span>}
        </h3>
        {!diff.since ? (
          <div className="panel px-4 py-6 font-mono text-xs text-dim">
            First visit on this browser — Thor will remember what it saw and show what changed next time.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="gridlines grid-cols-2 md:grid-cols-4">
              {[
                { label: 'New KEV entries', value: diff.newKev.length, cls: 'text-crit' },
                { label: 'New CVEs', value: diff.newCves.length, cls: 'text-accent' },
                { label: 'New C2 servers', value: diff.newC2.length, cls: 'text-high' },
                { label: 'C2 went offline', value: diff.goneC2.length, cls: 'text-ok' },
              ].map(t => (
                <div key={t.label} className="px-4 py-3">
                  <div className={`stat-num text-2xl ${t.value ? t.cls : '!text-dim'}`}>{t.value}</div>
                  <div className="stat-label mt-1.5">{t.label}</div>
                </div>
              ))}
            </div>
            {(newKevEntries.length > 0 || newCritCves.length > 0) && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="panel p-4">
                  <span className="stat-label block mb-2">Newly exploited</span>
                  {newKevEntries.length === 0 ? (
                    <p className="text-xs text-dim">None.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {newKevEntries.slice(0, 8).map(k => (
                        <li key={k.cveID} className="text-xs flex items-baseline gap-2">
                          <a href={`https://nvd.nist.gov/vuln/detail/${k.cveID}`} target="_blank" rel="noopener noreferrer" className="font-mono text-crit hover:underline shrink-0">{k.cveID}</a>
                          <span className="text-muted truncate">{k.vendorProject} {k.product}</span>
                          {k.knownRansomwareCampaignUse === 'Known' && <Skull className="w-3 h-3 text-crit shrink-0 ml-auto" />}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="panel p-4">
                  <span className="stat-label block mb-2">New critical CVEs</span>
                  {newCritCves.length === 0 ? (
                    <p className="text-xs text-dim">None.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {newCritCves.slice(0, 8).map(c => (
                        <li key={c.id} className="text-xs flex items-baseline gap-2">
                          <a href={`https://nvd.nist.gov/vuln/detail/${c.id}`} target="_blank" rel="noopener noreferrer" className="font-mono text-accent hover:underline shrink-0">{c.id}</a>
                          <span className="text-muted truncate">{c.description}</span>
                          <span className="font-mono text-[10px] text-ink ml-auto shrink-0">{c.cvssScore.toFixed(1)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* SITREP */}
      <section>
        <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
          <h3 className="label-mono text-[11.5px] font-semibold text-muted flex items-center gap-2">
            <FileText className="w-3.5 h-3.5 text-accent" />
            Situation report
            <span className="text-dim normal-case tracking-normal">· Markdown for Slack, Jira, GitHub or email</span>
          </h3>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wide text-muted cursor-pointer select-none mr-2">
              <input type="checkbox" checked={includeStack} onChange={e => setIncludeStack(e.target.checked)} className="accent-[#e8711f]" />
              Include my stack{stack.length ? ` (${stack.length})` : ''}
            </label>
            <button onClick={() => void copySitrep()} className="btn-primary !py-1.5 flex items-center gap-1.5">
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button onClick={downloadSitrep} className="btn-secondary !py-1.5 flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" />
              .md
            </button>
          </div>
        </div>
        <pre className="panel p-4 max-h-[420px] overflow-auto font-mono text-[11.5px] leading-relaxed text-muted whitespace-pre-wrap">
          {sitrep}
        </pre>
      </section>
    </div>
  );
};