import React, { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Crosshair, ChevronRight, CalendarPlus, Download, Search, ExternalLink, Info, TrendingUp } from 'lucide-react';
import { useThreat } from '../context/ThreatContext';
import { useStackText } from '../hooks/useStack';
import { parseStack } from '../utils/stack';
import {
  buildPriorityQueue,
  countDecisions,
  DECISION_INFO,
  EPSS_POC_THRESHOLD,
  type Decision,
  type SsvcAssessment,
  type SsvcInputs,
} from '../utils/ssvc';
import { buildIcs, downloadIcs } from '../utils/ics';
import { buildCsv } from '../utils/csv';
import { attackFor, techniqueUrl, type AttackMapping } from '../utils/attack';
import { useRemediation } from '../hooks/useRemediation';
import { isResolved, statusOf, STATUS_INFO, STATUSES, type RemediationEntry, type RemediationStatus } from '../utils/remediation';
import { formatRelativeTime } from '../utils/helpers';
import { EPSS_HISTORY_KEY, epssBaseline, epssMovers, parseEpssHistory, type EpssMove } from '../utils/epssHistory';

const DECISIONS: Decision[] = ['act', 'attend', 'track*', 'track'];

const DECISION_STYLE: Record<Decision, { color: string; text: string; bg: string }> = {
  act: { color: 'var(--color-crit)', text: 'text-crit', bg: 'bg-crit' },
  attend: { color: 'var(--color-high)', text: 'text-high', bg: 'bg-high' },
  'track*': { color: 'var(--color-med)', text: 'text-med', bg: 'bg-med' },
  track: { color: 'var(--color-line2)', text: 'text-muted', bg: 'bg-dim' },
};

const PAGE = 60;

// ------------------------------------------------------------
// Decision path: the four SSVC questions as a left-to-right rail, each node
// listing every possible answer with the chosen one lit.
// ------------------------------------------------------------
type Step = { key: keyof SsvcInputs; label: string; options: string[]; chosen: string; risky: boolean };

function stepsFor(a: SsvcAssessment): Step[] {
  const { inputs } = a;
  return [
    { key: 'exploitation', label: 'Exploitation', options: ['none', 'poc', 'active'], chosen: inputs.exploitation, risky: inputs.exploitation !== 'none' },
    { key: 'automatable', label: 'Automatable', options: ['no', 'yes'], chosen: inputs.automatable ? 'yes' : 'no', risky: inputs.automatable },
    { key: 'impact', label: 'Technical impact', options: ['partial', 'total'], chosen: inputs.impact, risky: inputs.impact === 'total' },
    { key: 'mission', label: 'Mission (your stack)', options: ['low', 'medium', 'high'], chosen: inputs.mission, risky: inputs.mission === 'high' },
  ];
}

const DecisionPath: React.FC<{ a: SsvcAssessment }> = ({ a }) => {
  const st = DECISION_STYLE[a.decision];
  return (
    <div className="flex flex-col lg:flex-row lg:items-stretch gap-0">
      {stepsFor(a).map(step => (
        <React.Fragment key={step.key}>
          <div className="flex-1 min-w-0 border border-line rounded bg-bg px-3 py-2.5">
            <div className="stat-label mb-2">{step.label}</div>
            <div className="flex gap-1 mb-2">
              {step.options.map(o => {
                const on = o === step.chosen;
                return (
                  <span
                    key={o}
                    className={`font-mono text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded border ${
                      on
                        ? step.risky
                          ? 'border-crit text-crit bg-crit/10'
                          : 'border-line2 text-ink bg-surface2'
                        : 'border-transparent text-dim'
                    }`}
                  >
                    {o === 'poc' ? 'PoC' : o}
                  </span>
                );
              })}
            </div>
            <p className="text-[11px] text-muted leading-snug">{a.why[step.key]}</p>
          </div>
          <div className="flex items-center justify-center lg:w-6 h-4 lg:h-auto shrink-0" aria-hidden>
            <span className="block bg-line2 lg:w-full lg:h-px w-px h-full" />
          </div>
        </React.Fragment>
      ))}
      <div
        className="lg:w-40 shrink-0 rounded border px-3 py-2.5 flex flex-col justify-center"
        style={{ borderColor: st.color, background: 'var(--color-surface2)' }}
      >
        <div className="stat-label mb-1">Decision</div>
        <div className={`font-mono text-lg font-semibold uppercase ${st.text}`}>{DECISION_INFO[a.decision].label}</div>
        <p className="text-[10.5px] text-muted leading-snug mt-1">{DECISION_INFO[a.decision].meaning}</p>
      </div>
    </div>
  );
};

function attackOf(a: SsvcAssessment): AttackMapping {
  const cwes = a.kev?.cwes ?? (a.cve?.cwe && /^CWE-\d+$/.test(a.cve.cwe) ? [a.cve.cwe] : []);
  return attackFor({
    cwes,
    vector: a.cve?.cvssVector,
    text: [a.kev?.vulnerabilityName, a.kev?.shortDescription, a.cve?.description].filter(Boolean).join(' '),
  });
}

const AttackChips: React.FC<{ a: SsvcAssessment }> = ({ a }) => {
  const m = attackOf(a);
  const chips = [m.exploitation, ...m.impacts];
  return (
    <div className="flex items-center flex-wrap gap-1.5">
      <span className="stat-label mr-1">ATT&amp;CK</span>
      {chips.map((tech, i) => (
        <React.Fragment key={tech.id}>
          {i === 1 && <span className="text-dim font-mono text-[10px]">→</span>}
          <a
            href={techniqueUrl(tech.id)}
            target="_blank"
            rel="noopener noreferrer"
            title={`${tech.tactic}: ${tech.name}`}
            className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-line2 text-muted hover:text-accent hover:border-accent-soft whitespace-nowrap"
          >
            <span className="text-accent">{tech.id}</span> {tech.name}
          </a>
        </React.Fragment>
      ))}
      {m.inferred && <span className="font-mono text-[9.5px] text-dim">(exploitation inferred)</span>}
    </div>
  );
};

const TONE_CLS: Record<(typeof STATUS_INFO)[RemediationStatus]['tone'], string> = {
  dim: 'text-dim border-line2',
  med: 'text-med border-med/50',
  high: 'text-high border-high/50',
  ok: 'text-ok border-ok/50',
  low: 'text-low border-low/50',
};

const StatusPill: React.FC<{ status: RemediationStatus }> = ({ status }) => (
  <span className={`font-mono text-[9.5px] uppercase tracking-wide border rounded px-1 mr-2 ${TONE_CLS[STATUS_INFO[status].tone]}`}>
    {STATUS_INFO[status].label}
  </span>
);

/** Status buttons + note for one CVE. The note commits on blur. */
const RemediationEditor: React.FC<{
  id: string;
  entry: RemediationEntry | undefined;
  onChange: (patch: Partial<Pick<RemediationEntry, 'status' | 'note'>>) => void;
}> = ({ id, entry, onChange }) => {
  const status = entry?.status ?? 'open';
  return (
    <div className="border border-line rounded bg-bg px-3 py-2.5 space-y-2">
      <div className="flex items-center flex-wrap gap-1.5">
        <span className="stat-label mr-1">Remediation</span>
        {STATUSES.map(st => {
          const on = st === status;
          return (
            <button
              key={st}
              onClick={() => onChange({ status: st })}
              aria-pressed={on}
              className={`font-mono text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded border ${on ? TONE_CLS[STATUS_INFO[st].tone] + ' bg-surface2' : 'border-transparent text-dim hover:text-ink'}`}
            >
              {STATUS_INFO[st].label}
            </button>
          );
        })}
        {entry && <span className="ml-auto font-mono text-[10px] text-dim">updated {formatRelativeTime(entry.updatedAt)}</span>}
      </div>
      <textarea
        key={`${id}:${entry?.updatedAt ?? ''}`}
        defaultValue={entry?.note ?? ''}
        onBlur={e => { if (e.target.value !== (entry?.note ?? '')) onChange({ note: e.target.value }); }}
        rows={2}
        placeholder="Note — change ticket, compensating control, why it doesn't apply…"
        aria-label={`Remediation note for ${id}`}
        className="w-full resize-y bg-transparent text-xs text-ink placeholder:text-dim focus:outline-none"
      />
    </div>
  );
};

const EpssCell: React.FC<{ a: SsvcAssessment; loading: boolean; move?: EpssMove }> = ({ a, loading, move }) => {
  if (!a.epss) return <span className="font-mono text-[11px] text-dim">{loading ? '…' : '—'}</span>;
  const p = a.epss.epss;
  const hot = p >= EPSS_POC_THRESHOLD;
  return (
    <div className="w-24" title={`EPSS ${(p * 100).toFixed(2)}% · percentile ${(a.epss.percentile * 100).toFixed(1)}`}>
      <div className={`font-mono text-[11px] ${hot ? 'text-high' : 'text-muted'}`}>
        {(p * 100).toFixed(p < 0.1 ? 2 : 1)}%
        {move && <span className="ml-1.5 text-crit" title={`Up from ${(move.from * 100).toFixed(1)}%`}>▲{Math.round(move.delta * 100)}</span>}
      </div>
      <div className="h-1 bg-surface2 rounded-sm mt-1 overflow-hidden">
        <div className={`h-full ${hot ? 'bg-high' : 'bg-dim'}`} style={{ width: `${Math.max(2, p * 100)}%` }} />
      </div>
    </div>
  );
};

function dueLabel(a: SsvcAssessment): { text: string; cls: string } {
  if (!a.due || a.due.days === null) return { text: a.kev ? '—' : 'not KEV', cls: 'text-dim' };
  const d = a.due.days;
  if (a.due.state === 'overdue') return { text: `${-d}d overdue`, cls: 'text-crit' };
  if (a.due.state === 'due-soon') return { text: d === 0 ? 'due today' : `in ${d}d`, cls: 'text-high' };
  return { text: `in ${d}d`, cls: 'text-muted' };
}

export const PriorityPage: React.FC = () => {
  const { kev, cves, epss } = useThreat();
  const [stackText] = useStackText();
  const stack = useMemo(() => {
    const items = parseStack(stackText);
    return items.length ? items : null;
  }, [stackText]);

  const [filter, setFilter] = useState<Decision | 'all'>('all');
  const [onlyStack, setOnlyStack] = useState(false);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);

  // Deep link from the command palette: { query, open }. Resolved during
  // render (React's "adjust state on prop change" pattern), once per navigation.
  const location = useLocation();
  const [handledNav, setHandledNav] = useState<unknown>(null);
  const navState = location.state as { query?: string; open?: string } | null;
  if (navState?.query && location.state !== handledNav) {
    setHandledNav(location.state);
    setQuery(navState.query);
    setOpen(navState.open ?? null);
    setFilter('all');
    setOnlyStack(false);
    setLimit(PAGE);
  }

  const [remediation, setRemediation] = useRemediation();
  // Yesterday's (or the last earlier day's) EPSS, read once per mount
  const [epssBase] = useState(() => {
    try {
      return epssBaseline(parseEpssHistory(localStorage.getItem(EPSS_HISTORY_KEY)));
    } catch {
      return null;
    }
  });
  const movers = useMemo(() => epssMovers(epss, epssBase), [epss, epssBase]);
  const moveById = useMemo(() => new Map(movers.map(m => [m.id, m])), [movers]);
  const [showResolved, setShowResolved] = useState(false);
  const queue = useMemo(() => buildPriorityQueue({ kev, cves, epss, stack }), [kev, cves, epss, stack]);
  // Resolved items (patched / mitigated / accepted / not affected) leave the worklist
  const active = useMemo(() => queue.filter(a => !isResolved(remediation, a.id)), [queue, remediation]);
  const resolvedCount = queue.length - active.length;
  const counts = useMemo(() => countDecisions(active), [active]);
  const epssLoading = queue.length > 0 && Object.keys(epss).length === 0;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    // The expanded row stays visible after it's resolved, so it doesn't vanish mid-edit
    return (showResolved ? queue : queue.filter(a => a.id === open || !isResolved(remediation, a.id))).filter(
      a =>
        (filter === 'all' || a.decision === filter) &&
        (!onlyStack || a.stackHits.length > 0) &&
        (!q || `${a.id} ${a.title} ${a.cve?.vendors.join(' ') ?? ''}`.toLowerCase().includes(q)),
    );
  }, [queue, remediation, open, showResolved, filter, onlyStack, query]);

  const deadlines = useMemo(
    () =>
      active
        .filter(a => a.kev && (a.decision === 'act' || a.decision === 'attend') && a.due?.state !== 'overdue')
        .map(a => ({
          kev: a.kev!,
          note: `SSVC: ${DECISION_INFO[a.decision].label}${a.stackHits.length ? ` · in your stack: ${a.stackHits.join(', ')}` : ''}`,
        })),
    [active],
  );

  const exportCsv = () => {
    const csv = buildCsv(
      ['Decision', 'CVE', 'Title', 'Exploitation', 'Automatable', 'Technical impact', 'Mission', 'EPSS', 'CVSS', 'KEV due', 'Inferred', 'Status', 'Note'],
      shown.map(a => [
        DECISION_INFO[a.decision].label,
        a.id,
        a.title,
        a.inputs.exploitation,
        a.inputs.automatable ? 'yes' : 'no',
        a.inputs.impact,
        a.inputs.mission,
        a.epss ? a.epss.epss.toFixed(4) : '',
        a.cve ? a.cve.cvssScore.toFixed(1) : '',
        a.kev?.dueDate ?? '',
        a.inferred ? 'yes' : 'no',
        STATUS_INFO[statusOf(remediation, a.id)].label,
        remediation[a.id]?.note ?? '',
      ]),
    );
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const el = document.createElement('a');
    el.href = url;
    el.download = `thor-priority-${new Date().toISOString().slice(0, 10)}.csv`;
    el.click();
    URL.revokeObjectURL(url);
  };

  const total = queue.length || 1;

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl font-bold text-ink flex items-center gap-3">
            <span className="w-9 h-9 rounded bg-surface flex items-center justify-center border border-line">
              <Crosshair className="w-4 h-4 text-accent" />
            </span>
            Priority
          </h2>
          <p className="text-xs text-dim mt-1 font-mono">
            Not "CVSS 9.8, panic" — an SSVC decision for every exploited or new CVE, tuned to your stack
          </p>
        </div>
        <a
          href="https://www.cisa.gov/stakeholder-specific-vulnerability-categorization-ssvc"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wide text-dim border border-line rounded px-2 py-1 hover:text-accent"
        >
          <Info className="w-3 h-3" />
          Modelled on CISA SSVC · EPSS by FIRST
        </a>
      </div>

      {/* Decision tiles double as filters */}
      <div className="gridlines grid-cols-2 lg:grid-cols-4">
        {DECISIONS.map(d => {
          const st = DECISION_STYLE[d];
          const active = filter === d;
          return (
            <button
              key={d}
              onClick={() => { setFilter(active ? 'all' : d); setLimit(PAGE); }}
              aria-pressed={active}
              className={`text-left px-4 py-3 transition-colors ${active ? 'bg-surface2' : 'hover:bg-surface2/60'}`}
              style={{ boxShadow: active ? `inset 2px 0 0 ${st.color}` : undefined }}
            >
              <div className={`stat-num text-3xl ${counts[d] ? st.text : '!text-dim'}`}>{counts[d]}</div>
              <div className="stat-label mt-1.5">{DECISION_INFO[d].label}</div>
              <div className="text-[11px] text-dim mt-1 leading-snug">{DECISION_INFO[d].meaning}</div>
            </button>
          );
        })}
      </div>

      {/* Distribution bar */}
      <div className="flex h-2 rounded-sm overflow-hidden bg-surface2" role="img" aria-label="Decision distribution">
        {DECISIONS.map(d => (
          <div key={d} className={DECISION_STYLE[d].bg} style={{ width: `${(counts[d] / total) * 100}%`, opacity: d === 'track' ? 0.5 : 1 }} title={`${DECISION_INFO[d].label}: ${counts[d]}`} />
        ))}
      </div>

      {/* EPSS movers: probability jumps since the last day Thor saw */}
      {movers.length > 0 && epssBase && (
        <div className="panel px-4 py-3 flex items-start gap-3 flex-wrap">
          <span className="flex items-center gap-1.5 stat-label !text-muted shrink-0 pt-0.5">
            <TrendingUp className="w-3.5 h-3.5 text-crit" /> EPSS movers since {epssBase.date}
          </span>
          <div className="flex flex-wrap gap-1.5 min-w-0">
            {movers.slice(0, 10).map(m => (
              <button
                key={m.id}
                onClick={() => { setQuery(m.id); setOpen(m.id); setFilter('all'); setShowResolved(true); }}
                className="font-mono text-[10.5px] px-1.5 py-0.5 rounded border border-line2 hover:border-crit text-muted hover:text-ink"
                title={`${(m.from * 100).toFixed(1)}% → ${(m.to * 100).toFixed(1)}%`}
              >
                <span className="text-accent">{m.id}</span> <span className="text-crit">▲{Math.round(m.delta * 100)} pts</span>{' '}
                <span className="text-dim">{(m.from * 100).toFixed(0)}→{(m.to * 100).toFixed(0)}%</span>
              </button>
            ))}
            {movers.length > 10 && <span className="font-mono text-[10.5px] text-dim self-center">+{movers.length - 10} more</span>}
          </div>
        </div>
      )}

      {/* Controls */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-dim absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            data-hotkey-search
            value={query}
            onChange={e => { setQuery(e.target.value); setLimit(PAGE); }}
            placeholder="CVE, vendor, product…"
            className="input-field !pl-8 !py-1.5 w-64 text-xs"
          />
        </div>
        <label className={`flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wide cursor-pointer select-none ${stack ? 'text-muted' : 'text-dim'}`}>
          <input type="checkbox" checked={onlyStack} disabled={!stack} onChange={e => setOnlyStack(e.target.checked)} className="accent-[#e8711f]" />
          Only my stack
        </label>
        <label className={`flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wide cursor-pointer select-none ${resolvedCount ? 'text-muted' : 'text-dim'}`}>
          <input type="checkbox" checked={showResolved} disabled={!resolvedCount} onChange={e => setShowResolved(e.target.checked)} className="accent-[#e8711f]" />
          Show resolved ({resolvedCount})
        </label>
        {!stack && <span className="font-mono text-[10px] text-dim">· declare a stack in Stack Watch to weigh mission impact</span>}
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => downloadIcs(buildIcs(deadlines), 'thor-priority-deadlines.ics')} disabled={!deadlines.length} className="btn-secondary !py-1.5 flex items-center gap-1.5 disabled:opacity-40" title="Upcoming KEV due dates for Act/Attend items">
            <CalendarPlus className="w-3.5 h-3.5" /> Deadlines .ics ({deadlines.length})
          </button>
          <button onClick={exportCsv} disabled={!shown.length} className="btn-secondary !py-1.5 flex items-center gap-1.5 disabled:opacity-40">
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      {/* Queue */}
      <div className="panel overflow-hidden">
        <div className="grid grid-cols-[88px_150px_minmax(0,1fr)_110px_60px_96px] gap-3 px-4 py-2.5 border-b border-line stat-label max-md:hidden">
          <span>Decision</span>
          <span>CVE</span>
          <span>Vulnerability</span>
          <span>EPSS {epssLoading && <span className="normal-case text-dim">· loading</span>}</span>
          <span>CVSS</span>
          <span className="text-right">KEV due</span>
        </div>
        {shown.length === 0 ? (
          <div className="px-4 py-14 text-center font-mono text-xs text-dim">
            {queue.length ? 'Nothing matches these filters' : 'Waiting for KEV and NVD feeds…'}
          </div>
        ) : (
          shown.slice(0, limit).map(a => {
            const st = DECISION_STYLE[a.decision];
            const isOpen = open === a.id;
            const due = dueLabel(a);
            return (
              <div key={a.id} className={`border-b border-line last:border-b-0 ${isResolved(remediation, a.id) && !isOpen ? 'opacity-55' : ''}`} style={{ boxShadow: `inset 2px 0 0 ${st.color}` }}>
                <button
                  onClick={() => setOpen(isOpen ? null : a.id)}
                  aria-expanded={isOpen}
                  className={`w-full text-left grid grid-cols-[88px_150px_minmax(0,1fr)_110px_60px_96px] max-md:grid-cols-[80px_minmax(0,1fr)] gap-3 items-center px-4 py-2.5 ${isOpen ? 'bg-surface2' : 'hover:bg-surface2/60'}`}
                >
                  <span className={`flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wide font-semibold ${st.text}`}>
                    <ChevronRight className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                    {DECISION_INFO[a.decision].label}
                  </span>
                  <span className="font-mono text-xs text-accent">
                    {a.id}
                    {a.kev?.knownRansomwareCampaignUse === 'Known' && <span className="ml-1.5 text-[9px] text-crit border border-crit/40 rounded px-1">RW</span>}
                  </span>
                  <span className="text-xs text-ink truncate max-md:col-span-2" title={a.title}>
                    {statusOf(remediation, a.id) !== 'open' && <StatusPill status={statusOf(remediation, a.id)} />}
                    {a.stackHits.length > 0 && <span className="font-mono text-[9.5px] uppercase text-accent border border-accent-soft rounded px-1 mr-2">stack</span>}
                    {a.title}
                  </span>
                  <span className="max-md:hidden"><EpssCell a={a} loading={epssLoading} move={moveById.get(a.id)} /></span>
                  <span className="font-mono text-xs text-muted max-md:hidden">{a.cve ? a.cve.cvssScore.toFixed(1) : '—'}</span>
                  <span className={`font-mono text-[11px] text-right max-md:hidden ${due.cls}`}>{due.text}</span>
                </button>
                {isOpen && (
                  <div className="px-4 pb-4 pt-1 bg-surface2 space-y-3">
                    <DecisionPath a={a} />
                    <AttackChips a={a} />
                    <RemediationEditor id={a.id} entry={remediation[a.id]} onChange={patch => setRemediation(a.id, patch)} />
                    <div className="flex flex-wrap items-start gap-x-6 gap-y-2 text-[11px]">
                      {a.kev && (
                        <p className="text-muted flex-1 min-w-[260px]">
                          <span className="stat-label mr-2">Required action</span>
                          {a.kev.requiredAction}
                        </p>
                      )}
                      {a.inferred && (
                        <p className="text-dim font-mono">No CVSS vector in the loaded NVD window — automatable/impact inferred from the description.</p>
                      )}
                      <a href={`https://nvd.nist.gov/vuln/detail/${a.id}`} target="_blank" rel="noopener noreferrer" className="font-mono text-accent hover:underline flex items-center gap-1 ml-auto">
                        NVD <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
        {shown.length > limit && (
          <button onClick={() => setLimit(l => l + PAGE)} className="w-full py-2.5 font-mono text-[10.5px] uppercase tracking-wide text-muted hover:text-accent border-t border-line">
            Show {Math.min(PAGE, shown.length - limit)} more of {shown.length - limit}
          </button>
        )}
      </div>
      <p className="font-mono text-[10px] text-dim">
        Exploitation: KEV ⇒ active, EPSS ≥ {EPSS_POC_THRESHOLD * 100}% ⇒ PoC. Mission is "high" when the CVE matches your declared stack. A decision aid, not a substitute for your asset inventory.
      </p>
    </div>
  );
};
