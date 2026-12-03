import React, { useMemo, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, FileUp, Loader2, Package, Skull } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useThreat } from '../context/ThreatContext';
import { fetchDepsScan } from '../services/api';
import { depLabel, depsMarkdown, parseDeps, rankDepVulns, type DepsResponse, type ParsedDeps, type RankedVuln } from '../utils/deps';

const TIER: Record<RankedVuln['tier'], { label: string; cls: string }> = {
  4: { label: 'Exploited', cls: 'text-crit border-crit/50' },
  3: { label: 'Likely', cls: 'text-high border-high/50' },
  2: { label: 'High', cls: 'text-med border-med/50' },
  1: { label: 'Other', cls: 'text-muted border-line' },
};

const SAMPLE = `# requirements.txt: try it
Django==3.2.0
requests==2.19.1
urllib3==1.24.1
PyYAML==5.3
Pillow==8.0.0
`;

const MAX_FILE = 5 * 1024 * 1024;

export const DepsPage: React.FC = () => {
  const { kevAll } = useThreat();
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<ParsedDeps | null>(null);
  const [resp, setResp] = useState<DepsResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const ranked = useMemo(() => (resp ? rankDepVulns(resp, kevAll) : []), [resp, kevAll]);
  const vulnerablePkgs = useMemo(() => new Set(ranked.flatMap(r => r.deps.map(depLabel))).size, [ranked]);
  const exploited = ranked.filter(r => r.tier === 4).length;
  const likely = ranked.filter(r => r.tier === 3).length;

  const scan = async (input = text) => {
    setError(null);
    setResp(null);
    const p = parseDeps(input);
    if (!p) {
      setParsed(null);
      setError('Unrecognised format. Paste a package-lock.json, package.json, requirements.txt, Pipfile.lock, go.sum, Cargo.lock, Gemfile.lock, composer.lock, or a CycloneDX / SPDX JSON SBOM.');
      return;
    }
    setParsed(p);
    if (!p.deps.length) {
      setError('No exactly pinned versions found. Use the lockfile rather than the manifest.');
      return;
    }
    setBusy(true);
    try {
      setResp(await fetchDepsScan(p.deps));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX_FILE) {
      setError('File too large (5 MB max)');
      return;
    }
    const t = await f.text();
    setText(t);
    void scan(t);
  };

  const copyReport = async () => {
    if (!parsed) return;
    try {
      await navigator.clipboard.writeText(depsMarkdown(parsed.format, parsed.deps.length, ranked));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable */ }
  };

  return (
    <div
      className="h-full overflow-y-auto p-6 space-y-5"
      onDragOver={e => e.preventDefault()}
      onDrop={e => { e.preventDefault(); void onFile(e.dataTransfer.files?.[0]); }}
    >
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl font-bold text-ink flex items-center gap-3">
            <span className="w-9 h-9 rounded bg-surface flex items-center justify-center border border-line">
              <Package className="w-4 h-4 text-accent" />
            </span>
            Dependency Scan
          </h2>
          <p className="text-xs text-dim mt-1 font-mono">
            Drop a lockfile or SBOM: every known vulnerability from OSV.dev, ranked by what attackers actually exploit (CISA KEV) and are likely to (EPSS)
          </p>
        </div>
        {resp && (
          <button onClick={copyReport} className="btn-secondary !py-1.5 flex items-center gap-1.5">
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy report (Markdown)'}
          </button>
        )}
      </div>

      <div className="panel">
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          rows={8}
          spellCheck={false}
          placeholder="Paste package-lock.json, requirements.txt, go.sum, Cargo.lock, Gemfile.lock, composer.lock, Pipfile.lock, or a CycloneDX / SPDX SBOM, or drop the file anywhere on this page"
          aria-label="Lockfile or SBOM"
          className="w-full resize-y bg-transparent px-4 py-3 font-mono text-[12px] leading-relaxed text-ink placeholder:text-dim focus:outline-none"
        />
        <div className="flex items-center gap-2 border-t border-line px-3 py-2 flex-wrap">
          <button onClick={() => void scan()} disabled={busy || !text.trim()} className="btn-primary !py-1.5 flex items-center gap-1.5 disabled:opacity-40">
            {busy ? <Loader2 className="w-3.5 h-3.5 spinner" /> : <Package className="w-3.5 h-3.5" />}
            {busy ? 'Scanning…' : 'Scan'}
          </button>
          <button onClick={() => fileRef.current?.click()} className="btn-secondary !py-1.5 flex items-center gap-1.5">
            <FileUp className="w-3.5 h-3.5" /> Open file
          </button>
          <input ref={fileRef} type="file" className="hidden" accept=".json,.txt,.lock,.sum,.mod,text/plain,application/json" onChange={e => void onFile(e.target.files?.[0])} />
          <button onClick={() => { setText(SAMPLE); void scan(SAMPLE); }} className="font-mono text-[10.5px] uppercase tracking-wide px-2.5 py-1 rounded border border-line text-muted hover:text-accent">
            Try a sample
          </button>
          <span className="ml-auto text-[11px] text-dim">
            Parsed in your browser. Only package names and versions are sent to OSV.dev; nothing is stored.
          </span>
        </div>
      </div>

      {error && <div className="panel border-l-2 border-l-crit px-4 py-3 text-xs text-ink" role="alert">{error}</div>}

      {parsed && resp && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 border border-line rounded divide-x divide-line bg-surface">
            {[
              { n: parsed.deps.length, label: `packages · ${parsed.format}`, cls: 'text-ink' },
              { n: vulnerablePkgs, label: 'vulnerable packages', cls: vulnerablePkgs ? 'text-high' : 'text-ok' },
              { n: exploited, label: 'exploited in the wild (KEV)', cls: exploited ? 'text-crit' : 'text-ok' },
              { n: likely, label: 'likely next (EPSS ≥ 10% or critical)', cls: likely ? 'text-high' : 'text-ok' },
            ].map(s => (
              <div key={s.label} className="px-4 py-3">
                <div className={`stat-num text-3xl ${s.cls}`}>{s.n}</div>
                <div className="stat-label mt-1">{s.label}</div>
              </div>
            ))}
          </div>
          {(parsed.skipped > 0 || resp.truncated) && (
            <p className="text-[11px] text-dim font-mono">
              {parsed.skipped > 0 && `${parsed.skipped} entries without an exact version were skipped. `}
              {resp.truncated && 'Advisory details were fetched for the first 46 vulnerabilities only; the rest are listed by ID.'}
            </p>
          )}

          <div className="panel">
            <div className="panel-header flex items-center gap-2 px-4 py-2.5 border-b border-line">
              <Skull className="w-3.5 h-3.5 text-accent" />
              <span className="stat-label">Vulnerabilities, worst first</span>
            </div>
            {ranked.length === 0 ? (
              <div className="px-4 py-10 text-center font-mono text-xs text-ok">No known vulnerabilities in these {parsed.deps.length} packages.</div>
            ) : (
              <ul className="divide-y divide-line">
                {ranked.map(r => (
                  <li key={r.vuln.id} className="px-4 py-3 flex items-start gap-3">
                    <span className={`font-mono text-[10px] uppercase tracking-wide border rounded px-1.5 py-0.5 shrink-0 w-20 text-center ${TIER[r.tier].cls}`}>{TIER[r.tier].label}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {r.cves[0] ? (
                          <Link to={`/cve/${r.cves[0]}`} className="font-mono text-xs text-accent hover:underline">{r.cves[0]}</Link>
                        ) : null}
                        <a href={`https://osv.dev/vulnerability/${encodeURIComponent(r.vuln.id)}`} target="_blank" rel="noopener noreferrer" className={`font-mono text-xs hover:underline inline-flex items-center gap-1 ${r.cves[0] ? 'text-dim' : 'text-accent'}`}>
                          {r.vuln.id}<ExternalLink className="w-3 h-3" />
                        </a>
                        {r.vuln.severity && <span className="font-mono text-[10.5px] text-muted">{r.vuln.severity}</span>}
                        {r.epss !== undefined && <span className="font-mono text-[10.5px] text-muted">EPSS {(r.epss * 100).toFixed(1)}%</span>}
                        {r.kev?.knownRansomwareCampaignUse === 'Known' && <span className="font-mono text-[10px] text-crit border border-crit/50 rounded px-1">RANSOMWARE</span>}
                      </div>
                      <div className="text-xs text-ink mt-1">{r.vuln.summary || 'No summary published'}</div>
                      <div className="text-[11px] text-dim mt-1 font-mono break-all">
                        in {r.deps.map(depLabel).join(', ')}
                        {r.vuln.fixed.length > 0 && <span className="text-ok"> · upgrade to {r.vuln.fixed.join(' / ')}</span>}
                        {r.kev && <span className="text-crit"> · CISA due date {r.kev.dueDate}</span>}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
};
