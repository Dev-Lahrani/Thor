import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, CornerDownLeft, Bug, Radar, LayoutGrid, Zap, type LucideIcon } from 'lucide-react';
import { useThreat } from '../context/ThreatContext';
import { searchPalette, type PaletteEntry } from '../utils/palette';
import { defang } from '../utils/ioc';

export interface PaletteCommand extends PaletteEntry {
  run: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  /** Layout-level actions (refresh, export, …) */
  actions: Array<{ id: string; label: string; hint?: string; keywords?: string; run: () => void }>;
}

const PAGES: Array<{ to: string; label: string; hint: string; keywords: string }> = [
  { to: '/', label: 'Map', hint: 'Live threat map', keywords: 'globe geo world 1' },
  { to: '/vulnerabilities', label: 'Vulnerabilities', hint: 'NVD CVEs + KEV remediation tracker', keywords: 'vulns cve kev 2' },
  { to: '/threat-intel', label: 'Threat intel', hint: 'C2 servers, attackers, phishing', keywords: 'ioc intel feodo 3' },
  { to: '/breaches', label: 'Breaches', hint: 'Recent data breaches', keywords: 'hibp 4' },
  { to: '/triage', label: 'Triage', hint: 'Paste text, match indicators', keywords: 'paste logs extract 5' },
  { to: '/stack', label: 'Stack Watch', hint: 'What you run vs. what is exploited', keywords: 'inventory assets 6' },
  { to: '/brief', label: 'Brief', hint: 'Pressure index & SITREP', keywords: 'sitrep report pressure 7' },
  { to: '/priority', label: 'Priority', hint: 'SSVC patch queue', keywords: 'ssvc epss patch queue act attend remediation 8' },
  { to: '/vendors', label: 'Vendors', hint: 'Who keeps getting exploited', keywords: 'scorecard leaderboard trend 9' },
  { to: '/tv', label: 'SOC wall / TV mode', hint: 'Fullscreen auto-cycling wall display', keywords: 'tv wall kiosk soc fullscreen display noc' },
  { to: '/cve', label: 'CVE Dossier', hint: 'Everything about one CVE', keywords: 'cve dossier lookup nvd epss osv exploit patch' },
  { to: '/deps', label: 'Dependency Scan', hint: 'Lockfile / SBOM → OSV + KEV + EPSS', keywords: 'deps dependencies sbom lockfile package-lock requirements cargo go.sum osv supply chain' },
  { to: '/recon', label: 'Exposure Scan', hint: 'Your domain as an attacker sees it', keywords: 'recon domain subdomain ct dns spf dmarc headers attack surface' },
];

const GROUP_ICON: Record<PaletteEntry['group'], LucideIcon> = {
  Pages: LayoutGrid,
  Actions: Zap,
  Vulnerabilities: Bug,
  Indicators: Radar,
};

const Inner: React.FC<CommandPaletteProps> = ({ onClose, actions }) => {
  const navigate = useNavigate();
  const { kevAll, cves, iocs } = useThreat();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  const entries = useMemo<PaletteCommand[]>(() => {
    const go = (to: string, state?: unknown) => () => navigate(to, state ? { state } : undefined);
    const out: PaletteCommand[] = [
      ...PAGES.map(p => ({ id: `page:${p.to}`, group: 'Pages' as const, label: p.label, hint: p.hint, keywords: p.keywords, run: go(p.to) })),
      ...actions.map(a => ({ ...a, id: `action:${a.id}`, group: 'Actions' as const })),
    ];
    const seen = new Set<string>();
    for (const c of cves) {
      seen.add(c.id);
      out.push({
        id: `cve:${c.id}`,
        group: 'Vulnerabilities',
        label: c.id,
        hint: `${c.vendors.slice(0, 2).join(', ') || 'NVD'} · CVSS ${c.cvssScore.toFixed(1)}`,
        keywords: c.description.slice(0, 160),
        run: go('/priority', { query: c.id, open: c.id }),
      });
    }
    for (const k of kevAll) {
      if (seen.has(k.cveID)) continue;
      out.push({
        id: `kev:${k.cveID}`,
        group: 'Vulnerabilities',
        label: k.cveID,
        hint: `KEV · ${k.vendorProject} ${k.product}${k.knownRansomwareCampaignUse === 'Known' ? ' · ransomware' : ''}`,
        keywords: k.vulnerabilityName,
        // Recent KEV is in the priority queue; older catalog entries open the dossier
        run: () => {
          const ageDays = (Date.now() - Date.parse(k.dateAdded)) / 86_400_000;
          if (ageDays <= 180) navigate('/priority', { state: { query: k.cveID, open: k.cveID } });
          else navigate(`/cve/${k.cveID}`);
        },
      });
    }
    for (const i of iocs) {
      out.push({
        id: `ioc:${i.id}`,
        group: 'Indicators',
        label: defang(i.value),
        hint: `${i.source} · ${i.threat}`,
        keywords: `${i.value} ${i.type}`,
        run: go('/threat-intel', { focusIoc: i.value }),
      });
    }
    return out;
  }, [actions, cves, kevAll, iocs, navigate]);

  const results = useMemo(() => {
    const found = searchPalette(entries, query, query.trim() ? 6 : 12);
    // Any CVE id, even one Thor hasn't loaded, opens its dossier
    const id = query.trim().toUpperCase();
    if (!/^CVE-\d{4}-\d{4,7}$/.test(id)) return found;
    const dossier: PaletteCommand = {
      id: `dossier:${id}`, group: 'Vulnerabilities', label: `${id}: open dossier`,
      hint: 'NVD + KEV + EPSS + OSV', keywords: id, run: () => navigate(`/cve/${id}`),
    };
    return [dossier, ...found.filter(r => r.id !== dossier.id)];
  }, [entries, query, navigate]);
  const active = Math.min(cursor, Math.max(0, results.length - 1));

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (c: PaletteCommand | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((active + 1) % Math.max(1, results.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((active - 1 + results.length) % Math.max(1, results.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(results[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <>
      <div className="fixed inset-0 bg-black/70 z-[60]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="fixed top-[12vh] left-1/2 -translate-x-1/2 w-[min(640px,calc(100vw-32px))] z-[61] panel border-t-2 border-t-accent shadow-2xl animate-scale-up"
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-line">
          <Search className="w-4 h-4 text-accent shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => { setQuery(e.target.value); setCursor(0); }}
            placeholder="Jump to a page, CVE, vendor, IP, action…"
            aria-label="Search"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            aria-activedescendant={results[active] ? `palette-${active}` : undefined}
            className="flex-1 bg-transparent text-sm text-ink placeholder:text-dim focus:outline-none"
            // The global :focus-visible ring is unlayered and beats utilities; the
            // palette's accent top border already shows where focus is.
            style={{ outline: 'none' }}
          />
          <kbd>Esc</kbd>
        </div>
        <ul id="palette-results" ref={listRef} role="listbox" className="max-h-[min(440px,60vh)] overflow-y-auto py-1">
          {results.length === 0 && (
            <li className="px-4 py-8 text-center font-mono text-xs text-dim">No matches in the loaded feeds</li>
          )}
          {results.map((r, idx) => {
            const header = idx === 0 || results[idx - 1].group !== r.group;
            const Icon = GROUP_ICON[r.group];
            const on = idx === active;
            return (
              <React.Fragment key={r.id}>
                {header && <li className="stat-label px-4 pt-2.5 pb-1" role="presentation">{r.group}</li>}
                <li
                  id={`palette-${idx}`}
                  data-idx={idx}
                  role="option"
                  aria-selected={on}
                  onMouseMove={() => setCursor(idx)}
                  onClick={() => run(r)}
                  className={`flex items-center gap-3 px-4 py-2 cursor-pointer ${on ? 'bg-surface2' : ''}`}
                  style={{ boxShadow: on ? 'inset 2px 0 0 var(--color-accent)' : undefined }}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${on ? 'text-accent' : 'text-dim'}`} />
                  <span className={`text-[13px] shrink-0 ${r.group === 'Vulnerabilities' || r.group === 'Indicators' ? 'font-mono text-xs' : ''} ${on ? 'text-ink' : 'text-muted'}`}>
                    {r.label}
                  </span>
                  {r.hint && <span className="text-[11px] text-dim truncate">{r.hint}</span>}
                  {on && <CornerDownLeft className="w-3.5 h-3.5 text-dim ml-auto shrink-0" />}
                </li>
              </React.Fragment>
            );
          })}
        </ul>
        <div className="flex items-center gap-4 px-4 py-2 border-t border-line font-mono text-[10px] text-dim">
          <span><kbd>↑</kbd> <kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
          <span className="ml-auto">{entries.length.toLocaleString()} searchable items</span>
        </div>
      </div>
    </>
  );
};

/** Ctrl/⌘+K palette. Mounted only while open, so its state resets each time. */
export const CommandPalette: React.FC<CommandPaletteProps> = props => (props.isOpen ? <Inner {...props} /> : null);
