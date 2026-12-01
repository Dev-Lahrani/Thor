import React, { useDeferredValue, useMemo, useState } from 'react';
import { ScanSearch, Copy, Check, Download, Eraser, FileText, ShieldCheck } from 'lucide-react';
import { useThreat } from '../context/ThreatContext';
import { extractIndicatorsWithMeta, triage, triageHitsToIocs, MAX_INDICATORS, MAX_TRIAGE_INPUT, type TriageResult, type Verdict } from '../utils/triage';
import { defang, buildSigmaRules, buildSuricataRules } from '../utils/ioc';
import { buildCsv } from '../utils/csv';
import { pivotsFor } from '../utils/pivots';

const SAMPLE = `# Paste anything: auth logs, firewall logs, phishing emails, a vendor advisory, a Slack thread.
Dec 01 03:12:44 bastion sshd[2231]: Failed password for root from 185.220.101.4 port 51122 ssh2
Dec 01 03:12:47 bastion sshd[2231]: Failed password for root from 185.220.101.4 port 51130 ssh2
Dec 01 03:14:02 fw01 DROP OUT src=10.20.4.17 dst=162.243.103.246 dpt=443
User reported email linking to hxxps://login-m1crosoft-support[.]com/verify?id=88
Advisory: patch CVE-2024-3400 (PAN-OS) and CVE-2023-4966 (Citrix Bleed) immediately.
EDR quarantined dropper sha256 e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
DNS: workstation-114 resolved xkq7v2mhd9pz.top every 60s; payroll reset link at paypa1-secure[.]com
`;

const VERDICT_STYLE: Record<Verdict, { dot: string; text: string; label: string }> = {
  malicious: { dot: 'bg-crit', text: 'text-crit', label: 'Malicious' },
  exploited: { dot: 'bg-crit', text: 'text-crit', label: 'Exploited' },
  suspicious: { dot: 'bg-high', text: 'text-high', label: 'Suspicious' },
  known: { dot: 'bg-med', text: 'text-med', label: 'Known CVE' },
  internal: { dot: 'bg-low', text: 'text-low', label: 'Internal' },
  unknown: { dot: 'bg-dim', text: 'text-dim', label: 'No match' },
};

const ROW_PAGE = 500;

const KIND_LABEL: Record<TriageResult['kind'], string> = {
  ipv4: 'IPv4',
  url: 'URL',
  domain: 'Domain',
  cve: 'CVE',
  md5: 'MD5',
  sha1: 'SHA1',
  sha256: 'SHA256',
};

export const TriagePage: React.FC = () => {
  const { iocs, kevAll, cves } = useThreat();
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [hideUnknown, setHideUnknown] = useState(false);

  // Analyse a deferred copy so typing/pasting stays responsive on big inputs
  const deferredText = useDeferredValue(text);
  const { results, truncated } = useMemo(() => {
    if (!deferredText.trim()) return { results: [] as TriageResult[], truncated: false };
    const { indicators, truncated } = extractIndicatorsWithMeta(deferredText);
    return { results: triage(indicators, { iocs, kev: kevAll, cves }), truncated };
  }, [deferredText, iocs, kevAll, cves]);
  const [rowLimit, setRowLimit] = useState(ROW_PAGE);
  const filtered = hideUnknown ? results.filter(r => r.verdict !== 'unknown') : results;
  const shown = filtered.slice(0, rowLimit);

  const counts = useMemo(() => {
    const c: Record<Verdict, number> = { malicious: 0, exploited: 0, suspicious: 0, known: 0, internal: 0, unknown: 0 };
    results.forEach(r => c[r.verdict]++);
    return c;
  }, [results]);

  const hits = results.filter(r => r.verdict === 'malicious' || r.verdict === 'suspicious' || r.verdict === 'exploited');

  const copyHits = async () => {
    try {
      await navigator.clipboard.writeText(
        hits.map(h => `${h.kind === 'cve' ? h.value : defang(h.value)}\t${VERDICT_STYLE[h.verdict].label}\t${h.detail}`).join('\n'),
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  };

  const hitIocs = useMemo(() => triageHitsToIocs(results), [results]);
  const hitIps = hitIocs.filter(i => i.type !== 'phishing-url').length;
  const downloadText = (text: string, name: string, type: string) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadReport = () => {
    const csv = buildCsv(
      ['Verdict', 'Type', 'Indicator (defanged)', 'Occurrences', 'Detail'],
      results.map(r => [VERDICT_STYLE[r.verdict].label, KIND_LABEL[r.kind], r.kind === 'cve' ? r.value : defang(r.value), r.count, r.detail]),
    );
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `thor-triage-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl font-bold text-ink flex items-center gap-3">
            <span className="w-9 h-9 rounded bg-surface flex items-center justify-center border border-line">
              <ScanSearch className="w-4 h-4 text-accent" />
            </span>
            Triage
          </h2>
          <p className="text-xs text-dim mt-1 font-mono">
            Paste logs, emails or advisories — indicators are extracted, re-fanged and checked against live feeds
          </p>
        </div>
        <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wide text-dim border border-line rounded px-2 py-1">
          <ShieldCheck className="w-3 h-3 text-ok" />
          Processed in your browser · never uploaded or stored
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-5">
        {/* Input */}
        <section className="panel flex flex-col min-h-[420px]">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-line">
            <span className="stat-label">Input</span>
            <div className="flex items-center gap-3">
              <button onClick={() => setText(SAMPLE)} className="font-mono text-[10.5px] uppercase tracking-wide text-muted hover:text-accent flex items-center gap-1">
                <FileText className="w-3 h-3" /> Sample
              </button>
              <button onClick={() => setText('')} disabled={!text} className="font-mono text-[10.5px] uppercase tracking-wide text-muted hover:text-accent disabled:opacity-40 flex items-center gap-1">
                <Eraser className="w-3 h-3" /> Clear
              </button>
            </div>
          </div>
          <textarea
            data-hotkey-search
            value={text}
            onChange={e => setText(e.target.value)}
            spellCheck={false}
            placeholder={'Paste anything here…\n\n185.220.101.4  ·  hxxps://evil[.]com/login  ·  CVE-2024-3400  ·  sha256 hashes'}
            className="flex-1 w-full resize-none bg-transparent px-4 py-3 font-mono text-[12px] leading-relaxed text-ink placeholder:text-dim focus:outline-none"
          />
          <div className="px-4 py-2 border-t border-line font-mono text-[10px] text-dim flex justify-between">
            <span>
              {text.length.toLocaleString()} chars · {text ? text.split('\n').length : 0} lines
              {text.length > MAX_TRIAGE_INPUT && <span className="text-high"> · only the first {MAX_TRIAGE_INPUT.toLocaleString()} analysed</span>}
            </span>
            <span className={truncated ? 'text-high' : undefined} title={truncated ? `Analysis is limited to ${MAX_TRIAGE_INPUT.toLocaleString()} characters and ${MAX_INDICATORS.toLocaleString()} unique indicators` : undefined}>
              {results.length.toLocaleString()} indicators{truncated ? ' (limit reached)' : ''}
            </span>
          </div>
        </section>

        {/* Results */}
        <section className="space-y-3 min-w-0">
          <div className="gridlines grid-cols-2 md:grid-cols-4">
            {[
              { label: 'Malicious', value: counts.malicious, cls: 'text-crit' },
              { label: 'Exploited CVEs', value: counts.exploited, cls: 'text-crit' },
              { label: 'Suspicious', value: counts.suspicious, cls: 'text-high' },
              { label: 'Indicators', value: results.length, cls: 'text-accent' },
            ].map(t => (
              <div key={t.label} className="px-4 py-3">
                <div className={`stat-num text-2xl ${t.value ? t.cls : '!text-dim'}`}>{t.value}</div>
                <div className="stat-label mt-1.5">{t.label}</div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={() => void copyHits()} disabled={hits.length === 0} className="btn-secondary !py-1.5 flex items-center gap-1.5 disabled:opacity-40">
              {copied ? <Check className="w-3.5 h-3.5 text-ok" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : `Copy hits (${hits.length})`}
            </button>
            <button onClick={downloadReport} disabled={results.length === 0} className="btn-secondary !py-1.5 flex items-center gap-1.5 disabled:opacity-40">
              <Download className="w-3.5 h-3.5" />
              Report CSV
            </button>
            <button
              onClick={() => downloadText(buildSigmaRules(hitIocs), 'thor-triage.sigma.yml', 'application/yaml')}
              disabled={hitIocs.length === 0}
              className="btn-secondary !py-1.5 flex items-center gap-1.5 disabled:opacity-40"
              title="Sigma rules for the flagged IPs, URLs and domains"
            >
              <Download className="w-3.5 h-3.5" />
              Sigma ({hitIocs.length})
            </button>
            <button
              onClick={() => downloadText(buildSuricataRules(hitIocs), 'thor-triage.rules', 'text/plain')}
              disabled={hitIps === 0}
              className="btn-secondary !py-1.5 flex items-center gap-1.5 disabled:opacity-40"
              title="Suricata alert rules for the flagged IPs"
            >
              <Download className="w-3.5 h-3.5" />
              Suricata ({hitIps})
            </button>
            <label className="ml-auto flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wide text-muted cursor-pointer select-none">
              <input type="checkbox" checked={hideUnknown} onChange={e => setHideUnknown(e.target.checked)} className="accent-[#e8711f]" />
              Hide no-match
            </label>
          </div>

          <div className="panel overflow-hidden">
            {shown.length === 0 ? (
              <div className="px-4 py-14 text-center">
                <ScanSearch className="w-6 h-6 text-dim mx-auto mb-3" />
                <p className="font-mono text-xs text-dim">
                  {text.trim() ? 'No indicators to show' : 'Paste text on the left, or load the sample'}
                </p>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left stat-label border-b border-line">
                    <th className="px-4 py-2.5 font-medium">Verdict</th>
                    <th className="px-3 py-2.5 font-medium">Type</th>
                    <th className="px-3 py-2.5 font-medium">Indicator</th>
                    <th className="px-3 py-2.5 font-medium">Detail</th>
                    <th className="px-3 py-2.5 font-medium" title="Opens a third-party site with this indicator">Pivot</th>
                    <th className="px-4 py-2.5 font-medium text-right">×</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(r => {
                    const st = VERDICT_STYLE[r.verdict];
                    return (
                      <tr key={`${r.kind}:${r.value}`} className="border-b border-line last:border-b-0 hover:bg-surface2">
                        <td className="px-4 py-2 whitespace-nowrap">
                          <span className={`flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wide ${st.text}`}>
                            <span className={`status-dot ${st.dot}`} />
                            {st.label}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[10.5px] text-dim">{KIND_LABEL[r.kind]}</td>
                        <td className="px-3 py-2 font-mono text-xs text-ink break-all max-w-[340px]">
                          {r.kind === 'cve' ? (
                            <a href={`https://nvd.nist.gov/vuln/detail/${r.value}`} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                              {r.value}
                            </a>
                          ) : (
                            defang(r.value)
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs text-muted">{r.detail}</td>
                        <td className="px-3 py-2">
                          <span className="flex flex-wrap gap-x-2 gap-y-0.5">
                            {pivotsFor(r.kind, r.value).map(p => (
                              <a
                                key={p.label}
                                href={p.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Look up on ${p.label} (opens a third-party site)`}
                                className="font-mono text-[10px] text-dim hover:text-accent whitespace-nowrap"
                              >
                                {p.label}
                              </a>
                            ))}
                          </span>
                        </td>
                        <td className="px-4 py-2 font-mono text-[11px] text-dim text-right">{r.count}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {filtered.length > rowLimit && (
              <button onClick={() => setRowLimit(l => l + ROW_PAGE)} className="w-full py-2.5 font-mono text-[10.5px] uppercase tracking-wide text-muted hover:text-accent border-t border-line">
                Show {Math.min(ROW_PAGE, filtered.length - rowLimit)} more of {(filtered.length - rowLimit).toLocaleString()}
              </button>
            )}
          </div>
          <p className="font-mono text-[10px] text-dim">
            "No match" means not present in the currently loaded feeds — not that an indicator is safe. Look-alike and DGA checks run offline;
            pivot links send the indicator to that site only when you click them.
          </p>
        </section>
      </div>
    </div>
  );
};
