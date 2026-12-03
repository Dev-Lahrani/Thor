import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Globe, Loader2, Mail, Plus, Radar, ScanLine, ShieldAlert, X } from 'lucide-react';
import { useThreat } from '../context/ThreatContext';
import { useStackText } from '../hooks/useStack';
import { fetchRecon } from '../services/api';
import { parseStack } from '../utils/stack';
import {
  fingerprint, gradeDns, gradeHeaders, matchKev, normalizeDomain, reconMarkdown,
  type Grade, type ReconResult,
} from '../utils/recon';

const GRADE_COLOR: Record<Grade['grade'], string> = {
  A: 'text-ok', B: 'text-ok', C: 'text-med', D: 'text-high', F: 'text-crit',
};

const GradeBadge: React.FC<{ g: Grade | null }> = ({ g }) =>
  g ? (
    <span className="flex items-baseline gap-2">
      <span className={`stat-num text-3xl ${GRADE_COLOR[g.grade]}`}>{g.grade}</span>
      <span className="font-mono text-[11px] text-dim">{g.score}/100</span>
    </span>
  ) : (
    <span className="stat-num text-3xl text-dim">—</span>
  );

const Findings: React.FC<{ g: Grade | null; error?: string }> = ({ g, error }) => {
  if (!g) return <div className="font-mono text-xs text-dim py-3">Unavailable{error ? `: ${error}` : ''}</div>;
  return (
    <ul className="divide-y divide-line">
      {g.findings.map(f => (
        <li key={f.label} className="flex items-start gap-2.5 py-1.5 text-xs">
          {f.ok ? <Check className="w-3.5 h-3.5 text-ok shrink-0 mt-px" /> : <X className="w-3.5 h-3.5 text-crit shrink-0 mt-px" />}
          <span className="font-mono text-[11px] uppercase tracking-wide text-muted w-24 shrink-0">{f.label}</span>
          <span className="text-ink min-w-0 break-words">{f.detail}</span>
          {f.cost > 0 && <span className="ml-auto font-mono text-[10px] text-crit shrink-0">−{f.cost}</span>}
        </li>
      ))}
    </ul>
  );
};

export const ReconPage: React.FC = () => {
  const { kevAll } = useThreat();
  const [stackText, setStackText] = useStackText();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReconResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const dnsGrade = useMemo(() => (result?.dns.ok && result.dns.data ? gradeDns(result.dns.data) : null), [result]);
  const httpGrade = useMemo(() => (result?.http.ok && result.http.data ? gradeHeaders(result.http.data) : null), [result]);
  const exposed = useMemo(
    () => (result?.http.ok && result.http.data ? matchKev(fingerprint(result.http.data), kevAll) : []),
    [result, kevAll],
  );
  const stackKeys = useMemo(() => new Set(parseStack(stackText).map(i => i.raw.toLowerCase())), [stackText]);
  const exploitedTotal = exposed.reduce((s, e) => s + e.kev.length, 0);

  const scan = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const domain = normalizeDomain(input);
    if (!domain) {
      setError('Enter a public domain name, e.g. example.com (no IPs or internal names)');
      return;
    }
    setInput(domain);
    setBusy(true);
    setError(null);
    setResult(null);
    setShowAll(false);
    try {
      setResult(await fetchRecon(domain));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setBusy(false);
    }
  };

  const addToStack = (line: string) => {
    if (stackKeys.has(line.toLowerCase())) return;
    setStackText(`${stackText.replace(/\s+$/, '')}${stackText.trim() ? '\n' : ''}${line}\n`);
  };

  const copyReport = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(reconMarkdown(result, dnsGrade, httpGrade, exposed));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  };

  const ct = result?.ct.ok ? result.ct.data : undefined;
  const http = result?.http.ok ? result.http.data : undefined;
  const names = ct ? (showAll ? ct.names : ct.names.slice(0, 40)) : [];

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl font-bold text-ink flex items-center gap-3">
            <span className="w-9 h-9 rounded bg-surface flex items-center justify-center border border-line">
              <Radar className="w-4 h-4 text-accent" />
            </span>
            Exposure Scan
          </h2>
          <p className="text-xs text-dim mt-1 font-mono">
            See your domain the way an attacker does: certificate-log subdomains, mail &amp; DNS posture, edge headers, and which exploited CVEs your edge tech carries
          </p>
        </div>
        {result && (
          <button onClick={copyReport} className="btn-secondary !py-1.5 flex items-center gap-1.5">
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy report (Markdown)'}
          </button>
        )}
      </div>

      <form onSubmit={scan} className="flex items-center gap-2 flex-wrap">
        <div className="relative">
          <Globe className="w-3.5 h-3.5 text-dim absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            data-hotkey-search
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="yourcompany.com"
            spellCheck={false}
            autoCapitalize="off"
            className="input-field !pl-8 !py-1.5 w-72 text-xs font-mono"
          />
        </div>
        <button type="submit" disabled={busy || !input.trim()} className="btn-secondary !py-1.5 flex items-center gap-1.5 disabled:opacity-40">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ScanLine className="w-3.5 h-3.5" />}
          {busy ? 'Scanning… (up to 20 s)' : 'Scan'}
        </button>
        <span className="font-mono text-[10px] text-dim">Passive only: public CT logs, public DNS, one HTTPS GET. Scan domains you own or are authorised to assess.</span>
      </form>

      {error && <div className="panel px-4 py-3 text-xs text-crit font-mono">{error}</div>}

      {result && (
        <>
          <div className="gridlines grid-cols-2 lg:grid-cols-4">
            <div className="px-4 py-3">
              <GradeBadge g={dnsGrade} />
              <div className="stat-label mt-1.5">DNS &amp; mail</div>
            </div>
            <div className="px-4 py-3">
              <GradeBadge g={httpGrade} />
              <div className="stat-label mt-1.5">Edge headers{http ? ` · HTTP ${http.status}` : ''}</div>
            </div>
            <div className="px-4 py-3">
              <div className={`stat-num text-3xl ${exploitedTotal ? 'text-crit' : 'text-ok'}`}>{exploitedTotal}</div>
              <div className="stat-label mt-1.5">Exploited CVEs on your edge tech</div>
            </div>
            <div className="px-4 py-3">
              <div className="stat-num text-3xl text-accent">{ct ? ct.total : '—'}</div>
              <div className="stat-label mt-1.5">Hostnames in CT logs</div>
            </div>
          </div>

          <div className="panel">
            <div className="px-4 py-2.5 border-b border-line stat-label flex items-center gap-2">
              <ShieldAlert className="w-3.5 h-3.5 text-accent" /> Exposed technology → CISA KEV
            </div>
            {!http && <div className="px-4 py-4 font-mono text-xs text-dim">Edge unreachable{result.http.error ? `: ${result.http.error}` : ''}</div>}
            {http && exposed.length === 0 && (
              <div className="px-4 py-4 font-mono text-xs text-dim">Nothing identifiable in the response headers. Good: the edge isn't advertising its stack.</div>
            )}
            {exposed.map(e => {
              const inStack = stackKeys.has(e.stackLine.toLowerCase());
              return (
                <div key={e.tech} className="px-4 py-3 border-b border-line last:border-b-0" style={{ boxShadow: e.kev.length ? 'inset 2px 0 0 var(--color-crit)' : undefined }}>
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="text-[13px] text-ink font-semibold">{e.tech}</span>
                    <span className="font-mono text-[10.5px] text-dim truncate max-w-[40ch]">{e.evidence}</span>
                    <span className={`font-mono text-xs ${e.kev.length ? 'text-crit' : 'text-ok'}`}>
                      {e.kev.length} exploited{e.ransomware ? ` · ${e.ransomware} ransomware` : ''}
                    </span>
                    <button
                      onClick={() => addToStack(e.stackLine)}
                      disabled={inStack}
                      className="ml-auto btn-secondary !py-1 !px-2.5 text-xs flex items-center gap-1 disabled:opacity-40"
                      title="Watch this technology in Stack Watch"
                    >
                      {inStack ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                      {inStack ? 'In your stack' : 'Add to my stack'}
                    </button>
                  </div>
                  {e.kev.length > 0 && (
                    <ul className="mt-2">
                      {e.kev.slice(0, 6).map(k => (
                        <li key={k.cveID} className="flex items-center gap-3 py-1 border-t border-line text-xs">
                          <span className="font-mono text-[10.5px] text-dim shrink-0">{k.dateAdded}</span>
                          <a href={`https://nvd.nist.gov/vuln/detail/${k.cveID}`} target="_blank" rel="noopener noreferrer" className="font-mono text-accent hover:underline flex items-center gap-1 shrink-0">
                            {k.cveID} <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                          <span className="text-muted truncate">{k.vulnerabilityName}</span>
                          {k.knownRansomwareCampaignUse === 'Known' && <span className="ml-auto font-mono text-[9px] text-crit border border-crit/40 rounded px-1 shrink-0">RW</span>}
                        </li>
                      ))}
                      {e.kev.length > 6 && <li className="text-[11px] text-dim pt-1">+{e.kev.length - 6} more in Vendors / Stack Watch</li>}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="panel">
              <div className="px-4 py-2.5 border-b border-line stat-label flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-accent" /> DNS &amp; mail posture
              </div>
              <div className="px-4 py-2"><Findings g={dnsGrade} error={result.dns.error} /></div>
            </div>
            <div className="panel">
              <div className="px-4 py-2.5 border-b border-line stat-label flex items-center gap-2">
                <ShieldAlert className="w-3.5 h-3.5 text-accent" /> Edge security headers
              </div>
              <div className="px-4 py-2"><Findings g={httpGrade} error={result.http.error} /></div>
            </div>
          </div>

          <div className="panel">
            <div className="px-4 py-2.5 border-b border-line stat-label flex items-center gap-2">
              <Globe className="w-3.5 h-3.5 text-accent" /> Attack surface · Certificate Transparency
              {ct && <span className="ml-auto normal-case tracking-normal text-dim">{ct.total} hostnames{ct.total > ct.names.length ? ` (showing newest ${ct.names.length})` : ''}</span>}
            </div>
            {!ct && <div className="px-4 py-4 font-mono text-xs text-dim">crt.sh unavailable{result.ct.error ? `: ${result.ct.error}` : ''}. It is often overloaded; try again in a minute.</div>}
            {ct && ct.total === 0 && <div className="px-4 py-4 font-mono text-xs text-dim">No unexpired certificates found in public CT logs.</div>}
            {ct && ct.total > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 px-4 py-2">
                {names.map(n => (
                  <div key={n.name} className="flex items-center gap-2 py-1 border-b border-line text-xs min-w-0">
                    <span className="font-mono text-ink truncate">{n.name}</span>
                    <span className="ml-auto font-mono text-[10px] text-dim shrink-0">{n.seen}</span>
                  </div>
                ))}
              </div>
            )}
            {ct && ct.names.length > 40 && !showAll && (
              <button onClick={() => setShowAll(true)} className="w-full py-2.5 font-mono text-[10.5px] uppercase tracking-wide text-muted hover:text-accent border-t border-line">
                Show all {ct.names.length}
              </button>
            )}
          </div>
          <p className="font-mono text-[10px] text-dim">
            Scanned {result.scannedAt.replace('T', ' ').slice(0, 19)} UTC · results cached for an hour · fingerprints come from response headers and cookie names only, so a match means "advertises", not "vulnerable": check versions.
          </p>
        </>
      )}

      {!result && !busy && !error && (
        <div className="panel px-6 py-10 text-center">
          <Radar className="w-8 h-8 text-accent mx-auto mb-3" />
          <div className="text-sm text-ink">Point Thor at a domain you own.</div>
          <div className="font-mono text-[11px] text-dim mt-1.5 max-w-xl mx-auto">
            In one pass: every hostname that ever got a certificate, whether your mail can be spoofed, how your edge is hardened,
            and whether the products it advertises are on CISA's exploited list right now. No API keys, nothing stored.
          </div>
        </div>
      )}
    </div>
  );
};
