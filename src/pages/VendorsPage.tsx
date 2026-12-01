import React, { useMemo, useState } from 'react';
import { Building2, Search, ChevronRight, ExternalLink, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { useThreat } from '../context/ThreatContext';
import { useStackText } from '../hooks/useStack';
import { parseStack } from '../utils/stack';
import { sparklinePoints, vendorScorecards, type VendorScore } from '../utils/vendors';

type SortKey = 'last365' | 'last90' | 'trend' | 'total' | 'ransomware';

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'last365', label: '12 months' },
  { key: 'last90', label: '90 days' },
  { key: 'trend', label: 'Accelerating' },
  { key: 'ransomware', label: 'Ransomware' },
  { key: 'total', label: 'All time' },
];

const SPARK_W = 120;
const SPARK_H = 22;

const Sparkline: React.FC<{ values: number[] }> = ({ values }) => {
  const pts = sparklinePoints(values, SPARK_W, SPARK_H);
  const last = values[values.length - 1];
  const max = Math.max(1, ...values);
  return (
    <svg width={SPARK_W} height={SPARK_H + 2} viewBox={`0 -1 ${SPARK_W} ${SPARK_H + 2}`} aria-hidden className="block">
      <polyline points={`0,${SPARK_H} ${pts} ${SPARK_W},${SPARK_H}`} fill="var(--color-accent)" fillOpacity={0.12} stroke="none" />
      <polyline points={pts} fill="none" stroke="var(--color-accent)" strokeWidth={1.25} strokeLinejoin="round" />
      {last > 0 && <circle cx={SPARK_W} cy={SPARK_H - (last / max) * SPARK_H} r={2} fill="var(--color-accent)" />}
    </svg>
  );
};

const Trend: React.FC<{ v: VendorScore }> = ({ v }) => {
  if (v.trend > 0)
    return <span className="flex items-center gap-1 text-crit"><TrendingUp className="w-3 h-3" />+{v.trend}</span>;
  if (v.trend < 0)
    return <span className="flex items-center gap-1 text-ok"><TrendingDown className="w-3 h-3" />{v.trend}</span>;
  return <span className="flex items-center gap-1 text-dim"><Minus className="w-3 h-3" />0</span>;
};

const PAGE = 40;

export const VendorsPage: React.FC = () => {
  const { kevAll, lastUpdated } = useThreat();
  const [stackText] = useStackText();
  const [sort, setSort] = useState<SortKey>('last365');
  const [query, setQuery] = useState('');
  const [onlyStack, setOnlyStack] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);

  const stack = useMemo(() => parseStack(stackText), [stackText]);
  const scores = useMemo(
    () => vendorScorecards(kevAll, lastUpdated ?? new Date(), stack),
    [kevAll, lastUpdated, stack],
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scores
      .filter(v => (!onlyStack || v.inStack) && (!q || `${v.vendor} ${v.products.map(p => p.product).join(' ')}`.toLowerCase().includes(q)))
      .sort((a, b) => b[sort] - a[sort] || b.last365 - a.last365 || a.vendor.localeCompare(b.vendor));
  }, [scores, sort, query, onlyStack]);

  const totals = useMemo(() => {
    const active = scores.filter(v => v.last365 > 0);
    const accelerating = scores.filter(v => v.trend > 0 && v.last90 >= 2).sort((a, b) => b.trend - a.trend);
    return {
      vendors: active.length,
      top: active[0],
      accelerating: accelerating.length,
      fastest: accelerating[0],
      stackVendors: scores.filter(v => v.inStack).length,
    };
  }, [scores]);

  const maxYear = Math.max(1, ...shown.map(v => v.last365));

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl font-bold text-ink flex items-center gap-3">
            <span className="w-9 h-9 rounded bg-surface flex items-center justify-center border border-line">
              <Building2 className="w-4 h-4 text-accent" />
            </span>
            Vendors
          </h2>
          <p className="text-xs text-dim mt-1 font-mono">
            Who keeps getting exploited — every CISA KEV entry, per vendor, with the trend
          </p>
        </div>
      </div>

      <div className="gridlines grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Vendors exploited · 12 mo', value: totals.vendors, sub: `of ${scores.length} in the KEV catalog` },
          { label: 'Most exploited · 12 mo', value: totals.top?.vendor ?? '—', sub: totals.top ? `${totals.top.last365} KEV additions` : '' },
          { label: 'Accelerating', value: totals.accelerating, sub: totals.fastest ? `fastest: ${totals.fastest.vendor} (+${totals.fastest.trend} vs prior 90d)` : 'more in the last 90d than the 90 before' },
          { label: 'Your stack vendors', value: totals.stackVendors, sub: stack.length ? 'with KEV history' : 'declare a stack in Stack Watch' },
        ].map(t => (
          <div key={t.label} className="px-4 py-3 min-w-0">
            <div className={`stat-num ${typeof t.value === 'string' ? 'text-xl truncate' : 'text-3xl'} text-accent`}>{t.value}</div>
            <div className="stat-label mt-1.5">{t.label}</div>
            <div className="text-[11px] text-dim mt-1 truncate">{t.sub}</div>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-dim absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            data-hotkey-search
            value={query}
            onChange={e => { setQuery(e.target.value); setLimit(PAGE); }}
            placeholder="Vendor or product…"
            className="input-field !pl-8 !py-1.5 w-56 text-xs"
          />
        </div>
        <div className="flex items-center border-b border-line">
          {SORTS.map(s => (
            <button key={s.key} onClick={() => setSort(s.key)} className={`tab-aegis ${sort === s.key ? 'active' : ''} px-2.5 py-1.5`}>
              {s.label}
            </button>
          ))}
        </div>
        <label className={`flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wide cursor-pointer select-none ${stack.length ? 'text-muted' : 'text-dim'}`}>
          <input type="checkbox" checked={onlyStack} disabled={!stack.length} onChange={e => setOnlyStack(e.target.checked)} className="accent-[#e8711f]" />
          Only my stack
        </label>
      </div>

      <div className="panel overflow-x-auto">
        <div className="min-w-[860px]">
          <div className="grid grid-cols-[28px_minmax(0,1.4fr)_130px_minmax(0,1fr)_70px_70px_90px_88px] gap-3 px-4 py-2.5 border-b border-line stat-label items-center">
            <span>#</span>
            <span>Vendor</span>
            <span>24 months</span>
            <span>12 months</span>
            <span>90d</span>
            <span>Trend</span>
            <span>Ransomware</span>
            <span className="text-right">All time</span>
          </div>
          {shown.length === 0 && (
            <div className="px-4 py-14 text-center font-mono text-xs text-dim">{kevAll.length ? 'No vendors match' : 'Waiting for the KEV catalog…'}</div>
          )}
          {shown.slice(0, limit).map((v, i) => {
            const isOpen = open === v.vendor;
            const rwPct = v.total ? Math.round((v.ransomware / v.total) * 100) : 0;
            return (
              <div key={v.vendor} className="border-b border-line last:border-b-0" style={{ boxShadow: v.inStack ? 'inset 2px 0 0 var(--color-accent)' : undefined }}>
                <button
                  onClick={() => setOpen(isOpen ? null : v.vendor)}
                  aria-expanded={isOpen}
                  className={`w-full text-left grid grid-cols-[28px_minmax(0,1.4fr)_130px_minmax(0,1fr)_70px_70px_90px_88px] gap-3 items-center px-4 py-2 ${isOpen ? 'bg-surface2' : 'hover:bg-surface2/60'}`}
                >
                  <span className="font-mono text-[11px] text-dim">{i + 1}</span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-[13px] text-ink">
                      <ChevronRight className={`w-3 h-3 text-dim shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                      <span className="truncate">{v.vendor}</span>
                      {v.inStack && <span className="font-mono text-[9px] uppercase text-accent border border-accent-soft rounded px-1 shrink-0">stack</span>}
                    </span>
                    <span className="block text-[10.5px] text-dim truncate pl-[18px]">{v.products.slice(0, 3).map(p => p.product).join(' · ')}</span>
                  </span>
                  <Sparkline values={v.monthly} />
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="h-1.5 bg-surface2 rounded-sm flex-1 overflow-hidden">
                      <span className="block h-full bg-accent" style={{ width: `${(v.last365 / maxYear) * 100}%` }} />
                    </span>
                    <span className="font-mono text-xs text-ink w-7 text-right">{v.last365}</span>
                  </span>
                  <span className={`font-mono text-xs ${v.last90 ? 'text-ink' : 'text-dim'}`}>{v.last90}</span>
                  <span className="font-mono text-xs"><Trend v={v} /></span>
                  <span className={`font-mono text-xs ${v.ransomware ? 'text-crit' : 'text-dim'}`}>
                    {v.ransomware} <span className="text-dim text-[10px]">({rwPct}%)</span>
                  </span>
                  <span className="font-mono text-xs text-muted text-right">{v.total}</span>
                </button>
                {isOpen && (
                  <div className="bg-surface2 px-4 pb-4 pt-1 grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4">
                    <div>
                      <div className="stat-label mb-2">Products · all time</div>
                      <ul className="space-y-1">
                        {v.products.slice(0, 10).map(p => (
                          <li key={p.product} className="flex justify-between gap-3 text-xs">
                            <span className="text-muted truncate">{p.product}</span>
                            <span className="font-mono text-ink">{p.count}</span>
                          </li>
                        ))}
                        {v.products.length > 10 && <li className="text-[11px] text-dim">+{v.products.length - 10} more</li>}
                      </ul>
                      <div className="font-mono text-[10.5px] text-dim mt-3">Last added {v.lastAdded}</div>
                    </div>
                    <div className="min-w-0">
                      <div className="stat-label mb-2">Latest KEV entries</div>
                      <ul>
                        {v.entries.slice(0, 8).map(k => (
                          <li key={k.cveID} className="flex items-center gap-3 py-1 border-t border-line text-xs">
                            <span className="font-mono text-[10.5px] text-dim shrink-0">{k.dateAdded}</span>
                            <a href={`https://nvd.nist.gov/vuln/detail/${k.cveID}`} target="_blank" rel="noopener noreferrer" className="font-mono text-accent hover:underline flex items-center gap-1 shrink-0">
                              {k.cveID} <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                            <span className="text-muted truncate">{k.vulnerabilityName}</span>
                            {k.knownRansomwareCampaignUse === 'Known' && <span className="ml-auto font-mono text-[9px] text-crit border border-crit/40 rounded px-1 shrink-0">RW</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {shown.length > limit && (
            <button onClick={() => setLimit(l => l + PAGE)} className="w-full py-2.5 font-mono text-[10.5px] uppercase tracking-wide text-muted hover:text-accent border-t border-line">
              Show {Math.min(PAGE, shown.length - limit)} more of {shown.length - limit}
            </button>
          )}
        </div>
      </div>
      <p className="font-mono text-[10px] text-dim">
        Counts are CISA KEV additions (exploited in the wild), not total CVEs — a large vendor with good disclosure can rank high. Accent bar = in your stack.
      </p>
    </div>
  );
};
