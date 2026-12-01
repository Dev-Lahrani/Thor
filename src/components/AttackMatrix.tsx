import React, { useMemo, useState } from 'react';
import { Swords, ExternalLink, ShieldCheck, Check } from 'lucide-react';
import { useCoverage } from '../hooks/useCoverage';
import { coverageStats, isCovered } from '../utils/coverage';
import type { KevEntry } from '../types';
import { attackFor, countTechniques, techniqueUrl, TACTIC_ORDER, type TechniqueCount } from '../utils/attack';

const DAY = 86_400_000;

/**
 * ATT&CK view of recent exploitation: which techniques the last N days of
 * KEV additions hand to attackers, laid out by tactic like the ATT&CK matrix.
 */
export const AttackMatrix: React.FC<{ kev: KevEntry[]; now?: Date; days?: number }> = ({ kev, now, days = 90 }) => {
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [covered, toggleCovered] = useCoverage();

  const { counts, total } = useMemo(() => {
    const cutoff = (now ?? new Date()).getTime() - days * DAY;
    const recent = kev.filter(k => Date.parse(k.dateAdded) >= cutoff);
    const rows = recent.map(k => ({
      id: k.cveID,
      mapping: attackFor({ cwes: k.cwes ?? [], text: `${k.vulnerabilityName} ${k.shortDescription}` }),
    }));
    return { counts: countTechniques(rows), total: recent.length };
  }, [kev, now, days]);

  const byTactic = useMemo(() => {
    const m = new Map<string, TechniqueCount[]>();
    for (const c of counts) {
      const list = m.get(c.technique.tactic) ?? [];
      list.push(c);
      m.set(c.technique.tactic, list);
    }
    return TACTIC_ORDER.filter(t => m.has(t)).map(t => ({ tactic: t, items: m.get(t)! }));
  }, [counts]);

  const stats = useMemo(() => coverageStats(counts, covered), [counts, covered]);
  const configured = covered.length > 0;

  if (!total) return null;
  const max = Math.max(...counts.map(c => c.count));
  const pickedRow = counts.find(c => c.technique.id === picked);
  const kevById = new Map(kev.map(k => [k.cveID, k]));

  return (
    <section className="panel">
      <div className="flex items-center justify-between flex-wrap gap-2 px-5 py-3 border-b border-line">
        <h3 className="flex items-center gap-2 stat-label !text-muted">
          <Swords className="w-3.5 h-3.5 text-accent" /> What exploitation gives attackers · ATT&amp;CK · last {days} days
        </h3>
        <span className="flex items-center gap-3">
          <span className="font-mono text-[10.5px] text-dim">{total} KEV additions mapped via CWE + description</span>
          <button
            onClick={() => setEditing(e => !e)}
            aria-pressed={editing}
            className={`no-print font-mono text-[10.5px] uppercase tracking-wide px-2 py-0.5 rounded border flex items-center gap-1 ${editing ? 'border-accent text-accent bg-accent-soft/30' : 'border-line text-muted hover:text-ink'}`}
          >
            <ShieldCheck className="w-3 h-3" /> {editing ? 'Done' : 'My coverage'}
          </button>
        </span>
      </div>
      {/* Detection coverage vs. what's being exploited */}
      <div className="flex items-center flex-wrap gap-x-6 gap-y-1 px-5 py-2 border-b border-line text-[11px]">
        {configured ? (
          <>
            <span className="text-muted">
              Detection coverage{' '}
              <span className={`font-mono font-semibold ${stats.weighted >= 0.75 ? 'text-ok' : stats.weighted >= 0.4 ? 'text-med' : 'text-crit'}`}>
                {Math.round(stats.weighted * 100)}%
              </span>{' '}
              <span className="text-dim">of exploited technique occurrences</span>
            </span>
            <span className="text-muted font-mono">{stats.coveredSeen}/{stats.seen} <span className="text-dim font-sans">techniques</span></span>
            {stats.gaps[0] && (
              <span className="text-muted">
                Biggest gap: <span className="font-mono text-crit">{stats.gaps[0].technique.id}</span> {stats.gaps[0].technique.name}{' '}
                <span className="text-dim">({stats.gaps[0].count} CVEs)</span>
              </span>
            )}
          </>
        ) : (
          <span className="text-dim">
            {editing ? 'Click every technique your detections cover — sub-techniques inherit from their parent.' : 'Mark which techniques your detections cover to see the gaps that live exploitation is hitting.'}
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <div className="grid gap-px bg-line min-w-[720px]" style={{ gridTemplateColumns: `repeat(${byTactic.length}, minmax(0, 1fr))` }}>
          {byTactic.map(({ tactic, items }) => (
            <div key={tactic} className="bg-surface flex flex-col">
              <div className="px-3 py-2 border-b border-line">
                <div className="font-mono text-[9.5px] uppercase tracking-wide text-muted leading-tight">{tactic}</div>
                <div className="font-mono text-[9.5px] text-dim">{items.length} technique{items.length === 1 ? '' : 's'}</div>
              </div>
              {items.map(c => {
                const on = picked === c.technique.id;
                const intensity = 0.15 + 0.85 * (c.count / max);
                const cov = isCovered(covered, c.technique.id);
                const edge = on ? 'var(--color-accent)' : configured ? (cov ? 'var(--color-ok)' : 'var(--color-crit)') : undefined;
                return (
                  <button
                    key={c.technique.id}
                    onClick={() => (editing ? toggleCovered(c.technique.id) : setPicked(on ? null : c.technique.id))}
                    aria-pressed={editing ? cov : on}
                    title={editing ? (cov ? 'Covered — click to unmark' : 'Click to mark as covered') : undefined}
                    className={`text-left px-3 py-2 border-b border-line last:border-b-0 relative ${on ? 'bg-surface2' : 'hover:bg-surface2/60'} ${editing ? 'cursor-copy' : ''}`}
                    style={{ boxShadow: edge ? `inset 2px 0 0 ${edge}` : undefined }}
                  >
                    {configured && (
                      <span className={`absolute top-1.5 right-2 font-mono text-[9px] uppercase ${cov ? 'text-ok' : 'text-crit'}`}>
                        {cov ? <Check className="w-3 h-3" /> : 'gap'}
                      </span>
                    )}
                    <span className="absolute inset-y-0 left-0 bg-accent pointer-events-none" style={{ width: `${(c.count / max) * 100}%`, opacity: intensity * 0.18 }} />
                    <span className="relative block font-mono text-[10px] text-accent">{c.technique.id}</span>
                    <span className="relative block text-[11px] text-ink leading-snug">{c.technique.name}</span>
                    <span className="relative block font-mono text-[10px] text-dim mt-0.5">{c.count} CVE{c.count === 1 ? '' : 's'}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {pickedRow && (
        <div className="border-t border-line">
          <div className="flex items-center justify-between px-5 py-2">
            <span className="stat-label">
              {pickedRow.technique.id} {pickedRow.technique.name} · {pickedRow.count}
            </span>
            <a href={techniqueUrl(pickedRow.technique.id)} target="_blank" rel="noopener noreferrer" className="font-mono text-[10.5px] text-accent hover:underline flex items-center gap-1">
              MITRE ATT&amp;CK <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <ul className="max-h-60 overflow-y-auto">
            {pickedRow.cves.map(id => {
              const k = kevById.get(id);
              return (
                <li key={id} className="flex items-center gap-3 px-5 py-1.5 border-t border-line text-xs">
                  <a href={`https://nvd.nist.gov/vuln/detail/${id}`} target="_blank" rel="noopener noreferrer" className="font-mono text-accent hover:underline shrink-0">{id}</a>
                  <span className="text-muted truncate">{k ? `${k.vendorProject} ${k.product} — ${k.vulnerabilityName}` : ''}</span>
                  {k?.cwes?.length ? <span className="ml-auto font-mono text-[10px] text-dim shrink-0">{k.cwes.join(' ')}</span> : null}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p className="px-5 py-2 border-t border-line font-mono text-[10px] text-dim">
        Heuristic mapping in the spirit of MITRE's CVE→ATT&amp;CK methodology — use it to sanity-check detection coverage, not as attribution.
      </p>
    </section>
  );
};
