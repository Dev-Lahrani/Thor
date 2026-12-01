import React, { useState, useMemo } from 'react';
import { useThreat } from '../context/ThreatContext';
import type { SeverityLevel } from '../types';
import { SEVERITY_COLORS, cnaLabel, formatDate, formatRelativeTime } from '../utils/helpers';
import { sessionBaseline } from '../utils/snapshot';
import { safeHttpUrl } from '../utils/sanitize';
import { decodeCvssVector, type MetricRisk } from '../utils/cvss';
import { kevDueStatus, summarizeKevDue, topKevVendors, type KevDueState } from '../utils/kev';
import {
  Bug,
  ShieldAlert,
  Skull,
  CalendarClock,
  ExternalLink,
  Search,
  FileText,
} from 'lucide-react';

type SevFilter = 'all' | SeverityLevel;
type KevView = 'newest' | 'overdue' | 'due-soon' | 'ransomware';

const KEV_VIEWS: Array<{ value: KevView; label: string }> = [
  { value: 'newest', label: 'Newest' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'due-soon', label: 'Due ≤7d' },
  { value: 'ransomware', label: 'Ransomware' },
];

const DUE_STYLE: Record<KevDueState, { text: string; label: (d: number | null) => string }> = {
  overdue: { text: 'text-crit', label: d => `${Math.abs(d ?? 0)}d overdue` },
  'due-soon': { text: 'text-med', label: d => (d === 0 ? 'due today' : `due in ${d}d`) },
  open: { text: 'text-muted', label: d => `due in ${d}d` },
  unknown: { text: 'text-dim', label: () => 'no due date' },
};

const KEV_PAGE = 9;

const RISK_TEXT: Record<MetricRisk, string> = { bad: 'text-crit', warn: 'text-med', ok: 'text-ok' };

const sevFilters: Array<{ value: SevFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];

export const VulnerabilitiesPage: React.FC = () => {
  const { cves, kev } = useThreat();
  const [sevFilter, setSevFilter] = useState<SevFilter>('all');
  const [query, setQuery] = useState('');
  const [showOnlyKev, setShowOnlyKev] = useState(false);
  const [expandedCve, setExpandedCve] = useState<string | null>(null);
  const [kevView, setKevView] = useState<KevView>('newest');
  const [kevLimit, setKevLimit] = useState(KEV_PAGE);

  // KEV ids seen on the previous visit -> mark the rest as NEW
  const seenKev = useMemo(() => {
    const b = sessionBaseline();
    return b ? new Set(b.kev) : null;
  }, []);

  const dueSummary = useMemo(() => summarizeKevDue(kev), [kev]);
  const ransomwareCount = useMemo(
    () => kev.filter(k => k.knownRansomwareCampaignUse === 'Known').length,
    [kev]
  );

  const vendors = useMemo(() => topKevVendors(kev, 8), [kev]);
  const maxVendorCount = vendors[0]?.count ?? 1;

  const kevList = useMemo(() => {
    if (kevView === 'ransomware') return kev.filter(k => k.knownRansomwareCampaignUse === 'Known');
    if (kevView === 'newest') return kev;
    // Overdue: most overdue first. Due-soon: soonest first.
    return kev
      .map(k => ({ k, due: kevDueStatus(k.dueDate) }))
      .filter(({ due }) => due.state === kevView)
      .sort((a, b) => (a.due.days ?? 0) - (b.due.days ?? 0))
      .map(({ k }) => k);
  }, [kev, kevView]);

  const kevIds = useMemo(() => new Set(kev.map(k => k.cveID)), [kev]);
  const kevByCve = useMemo(() => {
    const map: Record<string, (typeof kev)[number]> = {};
    kev.forEach(k => { map[k.cveID] = k; });
    return map;
  }, [kev]);

  const filteredCves = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cves.filter(c => {
      if (sevFilter !== 'all' && c.severity !== sevFilter) return false;
      if (showOnlyKev && !kevIds.has(c.id)) return false;
      if (q) {
        const hay = `${c.id} ${c.vendors.join(' ')} ${c.title} ${c.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [cves, sevFilter, showOnlyKev, query, kevIds]);

  const criticalCount = cves.filter(c => c.severity === 'critical').length;

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-3">
            <div className="w-9 h-9 rounded bg-surface flex items-center justify-center border border-crit/20">
              <Bug className="w-4 h-4 text-crit" />
            </div>
            Vulnerabilities
          </h2>
          <p className="text-xs text-gray-500 mt-1 font-mono">
            {cves.length} CVEs from NVD (3-day window) • {kev.length} KEV entries (180-day window)
          </p>
        </div>

        <div className="flex items-center gap-2">
          {criticalCount > 0 && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20">
              <ShieldAlert className="w-3.5 h-3.5 text-red-400" />
              <span className="text-xs font-semibold text-red-400">{criticalCount} Critical</span>
            </div>
          )}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.03] border border-white/5">
            <div className="relative">
              <div className="w-2 h-2 rounded-full bg-accent" />
              <div className="absolute inset-0 w-2 h-2 rounded-full bg-accent animate-ping opacity-50" />
            </div>
            <span className="text-xs font-medium text-gray-400">
              <span className="text-white font-bold text-sm">{kev.length}</span> actively exploited
            </span>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-0.5 border-b border-line" role="tablist" aria-label="Severity">
          {sevFilters.map(({ value, label }) => (
            <button
              key={value}
              role="tab"
              aria-selected={sevFilter === value}
              onClick={() => setSevFilter(value)}
              className={`tab-aegis ${sevFilter === value ? 'active' : ''} px-3 py-1.5`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          onClick={() => setShowOnlyKev(!showOnlyKev)}
          aria-pressed={showOnlyKev}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded border border-l-2 font-mono text-[11px] uppercase tracking-wide transition-colors ${
            showOnlyKev ? 'bg-surface text-crit border-line border-l-crit' : 'bg-transparent text-muted border-line hover:text-ink'
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          KEV Only
        </button>

        <div className="relative flex-1 max-w-xs ml-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
          data-hotkey-search
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Filter by CVE id or vendor..."
            className="input-field w-full !pl-9"
          />
        </div>
      </div>

      {/* CVE table */}
      <div className="panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wider text-gray-500 border-b border-white/10">
                <th className="px-4 py-3 font-medium">CVE</th>
                <th className="px-4 py-3 font-medium">Vendor</th>
                <th className="px-4 py-3 font-medium">CVSS</th>
                <th className="px-4 py-3 font-medium">Severity</th>
                <th className="px-4 py-3 font-medium">Published</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {filteredCves.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-gray-500">
                    No CVEs match the current filters
                  </td>
                </tr>
              ) : (
                filteredCves.map(cve => {
                  const sevStyle = SEVERITY_COLORS[cve.severity];
                  const kevEntry = kevByCve[cve.id];
                  const isOpen = expandedCve === cve.id;
                  const decoded = isOpen ? decodeCvssVector(cve.cvssVector) : null;
                  return (
                    <React.Fragment key={cve.id}>
                    <tr
                      onClick={() => setExpandedCve(isOpen ? null : cve.id)}
                      aria-expanded={isOpen}
                      className={`border-b border-white/5 cursor-pointer transition-colors ${isOpen ? 'bg-surface2' : 'hover:bg-white/[0.03]'}`}
                    >
                      <td className="px-4 py-3 font-mono text-accent">{cve.id}</td>
                      <td className="px-4 py-3 text-gray-300 max-w-[200px] truncate">
                        {cve.vendors.length > 0 ? (
                          cve.vendors.join(', ')
                        ) : (
                          // NVD hasn't attached CPE product data yet — show the
                          // reporting CNA instead of a bare dash
                          <span className="text-dim font-mono text-[11px]" title="No CPE data yet — reported by this CNA">
                            {cnaLabel(cve.sourceIdentifier)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-mono text-white">{cve.cvssScore.toFixed(1)}</span>
                        {cve.cvssVector && (
                          <span className="block text-[10px] text-gray-500 font-mono truncate max-w-[160px]" title={cve.cvssVector}>
                            {cve.cvssVector.split('/').slice(1, 3).join('/')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-[10px] px-2 py-0.5 rounded-md font-bold uppercase tracking-wider ${sevStyle.bg} ${sevStyle.text} border ${sevStyle.border}`}>
                          {cve.severity}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-gray-400 text-xs">{formatRelativeTime(cve.published)}</td>
                      <td className="px-4 py-3">
                        {kevEntry ? (
                          <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md font-bold uppercase bg-red-500/15 text-red-400 border border-red-500/40">
                            <ShieldAlert className="w-3 h-3" />
                            KEV
                            {kevEntry.knownRansomwareCampaignUse === 'Known' && (
                              <Skull className="w-3 h-3" />
                            )}
                          </span>
                        ) : (
                          <span className="text-[10px] px-2 py-0.5 rounded-md uppercase bg-white/5 text-gray-500 border border-white/10">
                            disclosed
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <a
                          href={`https://nvd.nist.gov/vuln/detail/${cve.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={e => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-accent transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </td>
                    </tr>
                    {isOpen && decoded && (
                      <tr className="border-b border-line bg-bg">
                        <td colSpan={7} className="px-4 py-4">
                          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-5">
                            <div>
                              <span className="stat-label block mb-1.5">In plain English</span>
                              <p className="text-sm text-ink mb-3">{decoded.summary}</p>
                              {decoded.metrics.length > 0 && (
                                <div className="gridlines grid-cols-2 text-xs">
                                  {decoded.metrics.map(m => (
                                    <div key={m.key} className="px-3 py-2">
                                      <div className="stat-label !text-[9.5px]">{m.name} <span className="text-dim">· {m.key}:{m.value}</span></div>
                                      <div className={`mt-0.5 ${RISK_TEXT[m.risk]}`}>{m.meaning}</div>
                                    </div>
                                  ))}
                                </div>
                              )}
                              <p className="font-mono text-[10px] text-dim mt-2 break-all">
                                {decoded.version ? `CVSS v${decoded.version} · ` : ''}{cve.cvssVector || 'no vector'}
                              </p>
                            </div>
                            <div className="min-w-0">
                              <span className="stat-label block mb-1.5">Description</span>
                              <p className="text-xs text-muted leading-relaxed mb-3">{cve.description}</p>
                              <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10.5px] text-dim mb-3">
                                {cve.cwe && (
                                  <a href={`https://cwe.mitre.org/data/definitions/${cve.cwe.replace(/^CWE-/, '')}.html`} target="_blank" rel="noopener noreferrer" className="hover:text-accent">
                                    {cve.cwe}
                                  </a>
                                )}
                                {cve.sourceIdentifier && <span>source: {cve.sourceIdentifier}</span>}
                                <span>published {formatDate(cve.published)}</span>
                              </div>
                              {kevEntry && (
                                <div className="p-2.5 bg-surface border border-line border-l-2 border-l-crit rounded-sm mb-3 text-xs">
                                  <span className="stat-label !text-[9.5px] text-crit">Actively exploited · CISA KEV</span>
                                  <p className="text-muted mt-0.5">{kevEntry.requiredAction} <span className="text-dim">Due {formatDate(kevEntry.dueDate)}.</span></p>
                                </div>
                              )}
                              {cve.references.length > 0 && (
                                <ul className="space-y-0.5">
                                  {/* Defence in depth: normalizeNvdCve already drops non-http(s) URLs */}
                                  {cve.references.slice(0, 5).filter(r => safeHttpUrl(r) !== null).map(r => (
                                    <li key={r} className="truncate">
                                      <a href={r} target="_blank" rel="noopener noreferrer" className="font-mono text-[10.5px] text-accent/80 hover:text-accent">{r}</a>
                                    </li>
                                  ))}
                                  {cve.references.length > 5 && <li className="font-mono text-[10px] text-dim">+{cve.references.length - 5} more on NVD</li>}
                                </ul>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vendor exposure — which vendors dominate the actively-exploited list */}
      {vendors.length > 0 && (
        <section className="panel p-4">
          <h3 className="label-mono text-[11.5px] font-semibold text-muted mb-3 flex items-center justify-between">
            <span>Vendor exposure · KEV</span>
            <span className="text-dim normal-case tracking-normal text-[10px]">click to filter CVEs</span>
          </h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8">
            {vendors.map(v => (
              <button
                key={v.vendor}
                onClick={() => setQuery(v.vendor)}
                className="flex items-center gap-3 py-1.5 text-left group"
                title={`Filter CVEs by ${v.vendor}`}
              >
                <span className="font-mono text-xs text-muted w-36 truncate group-hover:text-accent">{v.vendor}</span>
                <span className="flex-1 h-1.5 bg-surface2 rounded-sm overflow-hidden">
                  <span
                    className="block h-full bg-accent"
                    style={{ width: `${(v.count / maxVendorCount) * 100}%` }}
                  />
                </span>
                <span className="font-mono text-[11px] text-ink w-8 text-right">{v.count}</span>
                <span className={`font-mono text-[10px] w-14 text-right ${v.ransomware ? 'text-crit' : 'text-dim'}`}>
                  {v.ransomware ? `${v.ransomware} rw` : '—'}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* KEV remediation tracker */}
      <section>
        <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
          <h3 className="label-mono text-[11.5px] font-semibold text-muted flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5 text-crit" />
            Known Exploited Vulnerabilities
            <span className="text-dim">{kevList.length}</span>
          </h3>
          <div className="flex items-center gap-1 border-b border-line">
            {KEV_VIEWS.map(({ value, label }) => (
              <button
                key={value}
                onClick={() => { setKevView(value); setKevLimit(KEV_PAGE); }}
                className={`tab-aegis ${kevView === value ? 'active' : ''} px-2.5 py-1.5`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Remediation status tiles (CISA BOD 22-01 due dates) */}
        <div className="gridlines grid-cols-2 md:grid-cols-4 mb-4">
          {[
            { label: 'Overdue', value: dueSummary.overdue, cls: 'text-crit', view: 'overdue' as KevView },
            { label: 'Due within 7 days', value: dueSummary.dueSoon, cls: 'text-med', view: 'due-soon' as KevView },
            { label: 'Open, on schedule', value: dueSummary.open, cls: 'text-accent', view: 'newest' as KevView },
            { label: 'Ransomware-linked', value: ransomwareCount, cls: 'text-crit', view: 'ransomware' as KevView },
          ].map(t => (
            <button
              key={t.label}
              onClick={() => { setKevView(t.view); setKevLimit(KEV_PAGE); }}
              className="text-left px-4 py-3 hover:!bg-surface2 transition-colors"
            >
              <div className={`stat-num text-2xl ${t.cls}`}>{t.value}</div>
              <div className="stat-label mt-1.5">{t.label}</div>
            </button>
          ))}
        </div>

        {kevList.length === 0 ? (
          <div className="panel px-4 py-8 text-center text-dim font-mono text-xs">No KEV entries in this view</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {kevList.slice(0, kevLimit).map(k => {
              const due = kevDueStatus(k.dueDate);
              const dueStyle = DUE_STYLE[due.state];
              return (
                <div
                  key={k.cveID}
                  className="glass-card rounded p-4"
                  style={due.state === 'overdue' ? { borderLeftColor: 'var(--color-crit)' } : undefined}
                >
                  <div className="flex items-center justify-between mb-2">
                    <a
                      href={`https://nvd.nist.gov/vuln/detail/${k.cveID}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-sm text-crit hover:underline"
                    >
                      {k.cveID}
                    </a>
                    {seenKev && !seenKev.has(k.cveID) && (
                      <span className="badge badge-cyan ml-2 mr-auto" title="Added since your last visit">New</span>
                    )}
                    {k.knownRansomwareCampaignUse === 'Known' && (
                      <span className="badge badge-red">
                        <Skull className="w-3 h-3" />
                        Ransomware
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ink font-medium mb-1 truncate">{k.vulnerabilityName}</p>
                  <p className="text-[11px] text-dim mb-3">{k.vendorProject} — {k.product}</p>
                  <p className="text-xs text-muted line-clamp-2 mb-3">{k.shortDescription}</p>
                  <div className="flex items-center gap-2 text-[10px] font-mono text-dim mb-3">
                    <CalendarClock className="w-3 h-3" />
                    <span>Added {formatDate(k.dateAdded)}</span>
                    <span className="ml-auto flex items-center gap-1.5">
                      <span className={`status-dot ${due.state === 'overdue' ? 'bg-crit' : due.state === 'due-soon' ? 'bg-med' : 'bg-dim'}`} />
                      <span className={`uppercase tracking-wide ${dueStyle.text}`}>{dueStyle.label(due.days)}</span>
                    </span>
                  </div>
                  <div className="p-2 bg-surface2 border border-line rounded-sm">
                    <span className="stat-label !text-[9px]">Required Action</span>
                    <p className="text-[11px] text-gray-300 mt-0.5 flex items-start gap-1 line-clamp-4" title={k.requiredAction}>
                      <FileText className="w-3 h-3 mt-0.5 flex-shrink-0 text-dim" />
                      {k.requiredAction}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {kevList.length > kevLimit && (
          <button
            onClick={() => setKevLimit(l => l + KEV_PAGE * 2)}
            className="btn-secondary mt-3"
          >
            Show more ({kevList.length - kevLimit} remaining)
          </button>
        )}
      </section>
    </div>
  );
};
