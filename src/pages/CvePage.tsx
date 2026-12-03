import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check, Copy, ExternalLink, FileSearch, Loader2, Package, Plus, Search, Skull } from 'lucide-react';
import { useThreat } from '../context/ThreatContext';
import { useStackText } from '../hooks/useStack';
import { fetchEpss, fetchNvdCve, fetchOsvForCve } from '../services/api';
import { dossierMarkdown, exploitSignals, nvdProducts, nvdRefs, type Dossier } from '../utils/dossier';
import { kevDueStatus } from '../utils/kev';
import { parseStack } from '../utils/stack';

const CVE_RE = /^CVE-\d{4}-\d{4,7}$/;
const SEV_COLOR: Record<string, string> = { critical: 'text-crit', high: 'text-high', medium: 'text-med', low: 'text-low' };

export const CvePage: React.FC = () => {
  const params = useParams();
  const navigate = useNavigate();
  const { kevAll } = useThreat();
  const [stackText, setStackText] = useStackText();
  const id = (params.id ?? '').toUpperCase();
  const valid = CVE_RE.test(id);
  const [input, setInput] = useState(id);
  const [state, setState] = useState<{ id: string; dossier?: Omit<Dossier, 'kev'>; error?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [allProducts, setAllProducts] = useState(false);

  useEffect(() => {
    if (!valid) return;
    let alive = true;
    void (async () => {
      const [nvd, epss, osv] = await Promise.all([
        fetchNvdCve(id).catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) })),
        fetchEpss([id]).catch(() => ({} as Awaited<ReturnType<typeof fetchEpss>>)),
        fetchOsvForCve(id),
      ]);
      if (!alive) return;
      const nvdOk = !('error' in nvd);
      setState({
        id,
        error: nvdOk ? undefined : nvd.error,
        dossier: {
          id,
          cve: nvdOk ? nvd.cve : null,
          refs: nvdOk ? nvdRefs(nvd.references) : [],
          products: nvdOk ? nvdProducts(nvd.configurations) : [],
          epss: epss[id],
          osv,
        },
      });
    })();
    return () => { alive = false; };
  }, [id, valid]);

  const loading = valid && state?.id !== id;
  const kev = useMemo(() => kevAll.find(k => k.cveID === id), [kevAll, id]);
  const d: Dossier | null = state?.id === id && state.dossier ? { ...state.dossier, kev } : null;
  const signals = d ? exploitSignals(d) : [];
  const stackKeys = useMemo(() => new Set(parseStack(stackText).map(i => i.raw.toLowerCase())), [stackText]);
  const due = kev ? kevDueStatus(kev.dueDate, new Date()) : null;

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const v = input.trim().toUpperCase();
    if (CVE_RE.test(v)) navigate(`/cve/${v}`);
  };

  const addToStack = (p: string) => {
    if (stackKeys.has(p.toLowerCase())) return;
    setStackText((stackText.trimEnd() ? stackText.trimEnd() + '\n' : '') + p + '\n');
  };

  const copy = async () => {
    if (!d) return;
    try {
      await navigator.clipboard.writeText(dossierMarkdown(d));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable */ }
  };

  const packages = d?.osv.flatMap(a => a.packages.map(p => ({ ...p, advisory: a.id }))) ?? [];
  // Merge the same package across advisories (CVE record + GHSA alias)
  const uniquePkgs = [...packages.reduce((m, p) => {
    const k = `${p.ecosystem}|${p.name}`;
    const prev = m.get(k);
    m.set(k, prev ? { ...prev, fixed: [...new Set([...prev.fixed, ...p.fixed])] } : p);
    return m;
  }, new Map<string, (typeof packages)[number]>()).values()];

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl font-bold text-ink flex items-center gap-3">
            <span className="w-9 h-9 rounded bg-surface flex items-center justify-center border border-line">
              <FileSearch className="w-4 h-4 text-accent" />
            </span>
            CVE Dossier
          </h2>
          <p className="text-xs text-dim mt-1 font-mono">
            One CVE, everything that matters: severity, exploitation in the wild, likelihood, affected products and packages, exploits and patches
          </p>
        </div>
        {d && (
          <button onClick={copy} className="btn-secondary !py-1.5 flex items-center gap-1.5">
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy dossier (Markdown)'}
          </button>
        )}
      </div>

      <form onSubmit={go} className="flex gap-2 max-w-md">
        <div className="flex-1 flex items-center gap-2 border border-line rounded bg-surface px-3">
          <Search className="w-3.5 h-3.5 text-dim" />
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="CVE-2021-44228"
            aria-label="CVE id"
            className="flex-1 bg-transparent py-2 font-mono text-sm text-ink placeholder:text-dim focus:outline-none"
          />
        </div>
        <button className="btn-primary !py-1.5">Open</button>
      </form>

      {!valid && params.id && <div className="panel px-4 py-3 text-xs text-crit">“{params.id}” isn't a CVE id (CVE-YYYY-NNNN).</div>}
      {loading && <div className="font-mono text-xs text-dim flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 spinner" /> Pulling NVD, KEV, EPSS and OSV…</div>}
      {state?.id === id && state.error && <div className="panel border-l-2 border-l-high px-4 py-3 text-xs text-ink">NVD: {state.error}. Showing what the other sources know.</div>}

      {d && (
        <>
          <div className="panel p-5 space-y-3">
            <div className="flex items-baseline gap-4 flex-wrap">
              <span className="font-mono text-2xl text-ink font-bold">{d.id}</span>
              {d.cve && <span className={`stat-num text-3xl ${SEV_COLOR[d.cve.severity] ?? 'text-ink'}`}>{d.cve.cvssScore.toFixed(1)}</span>}
              {d.cve && <span className={`font-mono text-xs uppercase ${SEV_COLOR[d.cve.severity] ?? ''}`}>{d.cve.severity}</span>}
              {kev && <span className="font-mono text-[10.5px] uppercase tracking-wide border border-crit/50 text-crit rounded px-1.5 py-0.5">Exploited · KEV</span>}
              {kev?.knownRansomwareCampaignUse === 'Known' && <span className="font-mono text-[10.5px] uppercase tracking-wide border border-crit/50 text-crit rounded px-1.5 py-0.5">Ransomware</span>}
              {d.epss && <span className="font-mono text-xs text-muted">EPSS {(d.epss.epss * 100).toFixed(1)}% · p{Math.round(d.epss.percentile * 100)}</span>}
            </div>
            {d.cve?.cvssVector && <div className="font-mono text-[11px] text-dim break-all">{d.cve.cvssVector}{d.cve.cwe ? ` · ${d.cve.cwe}` : ''} · published {d.cve.published.slice(0, 10)}</div>}
            <p className="text-sm text-ink leading-relaxed">{d.cve?.description ?? kev?.shortDescription ?? 'NVD has no record for this id yet.'}</p>
          </div>

          <div className="grid lg:grid-cols-2 gap-5">
            <div className="panel">
              <div className="flex items-center gap-2 px-4 py-2.5 border-b border-line">
                <Skull className="w-3.5 h-3.5 text-accent" /><span className="stat-label">Exploitation</span>
              </div>
              <ul className="px-4 py-3 space-y-1.5 text-xs">
                {signals.length ? signals.map(s => <li key={s} className="text-ink">• {s}</li>) : <li className="text-ok">No known exploitation signals</li>}
                {kev && (
                  <li className="pt-2 text-muted">
                    CISA required action: <span className="text-ink">{kev.requiredAction}</span>
                    <span className={due?.state === 'overdue' ? 'text-crit' : 'text-med'}> · due {kev.dueDate}</span>
                  </li>
                )}
              </ul>
            </div>

            <div className="panel">
              <div className="flex items-center gap-2 px-4 py-2.5 border-b border-line">
                <Package className="w-3.5 h-3.5 text-accent" /><span className="stat-label">Affected</span>
              </div>
              <div className="px-4 py-3 space-y-3">
                {d.products.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {(allProducts ? d.products : d.products.slice(0, 12)).map(p => (
                      <li key={p}>
                        <button
                          onClick={() => addToStack(p)}
                          title={stackKeys.has(p.toLowerCase()) ? 'In your stack' : 'Add to my stack'}
                          className={`font-mono text-[10.5px] px-2 py-0.5 rounded border inline-flex items-center gap-1 ${stackKeys.has(p.toLowerCase()) ? 'border-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}
                        >
                          {stackKeys.has(p.toLowerCase()) ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}{p}
                        </button>
                      </li>
                    ))}
                    {d.products.length > 12 && (
                      <li>
                        <button onClick={() => setAllProducts(v => !v)} className="font-mono text-[10.5px] px-2 py-0.5 text-accent hover:underline">
                          {allProducts ? 'show fewer' : `+${d.products.length - 12} more`}
                        </button>
                      </li>
                    )}
                  </ul>
                )}
                {uniquePkgs.length > 0 && (
                  <ul className="divide-y divide-line">
                    {uniquePkgs.map(p => (
                      <li key={`${p.ecosystem}|${p.name}`} className="py-1.5 text-xs flex gap-2 flex-wrap">
                        <span className="font-mono text-[10.5px] text-dim w-20 shrink-0">{p.ecosystem}</span>
                        <span className="font-mono text-ink break-all">{p.name}</span>
                        {p.fixed.length > 0 && <span className="ml-auto font-mono text-[11px] text-ok">fixed in {p.fixed.join(', ')}</span>}
                      </li>
                    ))}
                  </ul>
                )}
                {!d.products.length && !uniquePkgs.length && <p className="text-xs text-dim">No product or package data published yet.</p>}
              </div>
            </div>
          </div>

          {d.refs.length > 0 && (
            <div className="panel">
              <div className="px-4 py-2.5 border-b border-line stat-label">References ({d.refs.length})</div>
              <ul className="divide-y divide-line">
                {d.refs.slice(0, 30).map(r => (
                  <li key={r.url} className="px-4 py-1.5 flex items-center gap-3 text-xs min-w-0">
                    <span className="flex gap-1 shrink-0 w-40 flex-wrap">
                      {r.tags.slice(0, 2).map(t => (
                        <span key={t} className={`font-mono text-[9.5px] uppercase rounded px-1 border ${t === 'Exploit' ? 'border-crit/50 text-crit' : t === 'Patch' ? 'border-ok/50 text-ok' : 'border-line text-dim'}`}>{t}</span>
                      ))}
                    </span>
                    <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="text-muted hover:text-accent truncate inline-flex items-center gap-1 min-w-0">
                      <span className="truncate">{r.url}</span><ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
};
