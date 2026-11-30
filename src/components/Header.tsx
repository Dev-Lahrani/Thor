import React, { useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Hammer,
  RefreshCw,
  AlertCircle,
  Map,
  Bug,
  Radar,
  Database,
  ShieldAlert,
  ScanSearch,
  Layers,
  Gauge,
  Fish,
  Radio,
} from 'lucide-react';
import type { FilterState, ThreatCategory, ThreatEvent } from '../types';
import { CATEGORY_INFO, CATEGORY_ORDER } from '../utils/helpers';
import { useThreat } from '../context/ThreatContext';
import { useStackText } from '../hooks/useStack';
import { matchStack, parseStack } from '../utils/stack';

interface HeaderProps {
  filters: FilterState;
  onFilterChange: (category: ThreatCategory) => void;
  onRefresh: () => void;
  lastUpdated: Date | null;
  loading: boolean;
  events: ThreatEvent[];
  kevCount: number;
}

const categoryIcons: Record<ThreatCategory, React.ReactNode> = {
  kev: <ShieldAlert className="w-4 h-4" />,
  maliciousIp: <Radio className="w-4 h-4" />,
  phishing: <Fish className="w-4 h-4" />,
  breach: <Database className="w-4 h-4" />,
};

const NAV_ITEMS = [
  { to: '/', label: 'Map', icon: Map },
  { to: '/vulnerabilities', label: 'Vulns', icon: Bug },
  { to: '/threat-intel', label: 'Intel', icon: Radar },
  { to: '/breaches', label: 'Breaches', icon: Database },
  { to: '/triage', label: 'Triage', icon: ScanSearch },
  { to: '/stack', label: 'Stack', icon: Layers },
  { to: '/brief', label: 'Brief', icon: Gauge },
];

export const Header: React.FC<HeaderProps> = ({
  filters,
  onFilterChange,
  onRefresh,
  lastUpdated,
  loading,
  events,
  kevCount,
}) => {
  const location = useLocation();
  // "Act now" badge for the Stack tab, so stack exposure is visible from any page
  const { kevAll, cves } = useThreat();
  const [stackText] = useStackText();
  const stackAlerts = useMemo(
    () => matchStack(parseStack(stackText), kevAll, cves).filter(m => m.urgency === 3).length,
    [stackText, kevAll, cves]
  );
  // Only show filter toggles for categories that actually appear in the data —
  // phishing/breach entries are never emitted as map events, so toggles for
  // them would do nothing.
  const presentCategories = useMemo(() => {
    const set = new Set<ThreatCategory>();
    events.forEach(e => set.add(e.category));
    return set;
  }, [events]);
  const categories = CATEGORY_ORDER.filter(cat => presentCategories.has(cat));

  // Statistics
  const totalEvents = events.length;
  const criticalCount = events.filter(d => d.severity === 'critical').length;
  const redAlertCount = events.filter(d => d.alertLevel === 'red').length;

  return (
    <header className="bg-bg px-5 flex items-stretch justify-between gap-5 flex-wrap border-b border-line">
      {/* Brand + navigation */}
      <div className="flex items-stretch gap-6">
        <div className="flex items-center gap-2.5 py-2.5">
          <Hammer className="w-4 h-4 text-accent" />
          <h1 className="font-mono font-bold text-[15px] text-ink tracking-wide">THOR</h1>
          <span className="hidden sm:inline font-mono text-[10px] text-dim uppercase tracking-[1.6px] pl-2.5 border-l border-line2">
            Threat Intel
          </span>
          <span className="flex items-center gap-1.5 font-mono text-[10px] text-dim uppercase tracking-wider ml-1">
            <span className={`status-dot ${loading ? 'bg-med' : 'bg-ok'}`} />
            {loading ? 'Syncing' : 'Live'}
          </span>
        </div>

        <nav className="flex items-stretch gap-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
            const isActive = location.pathname === to;
            return (
              <Link
                key={to}
                to={to}
                aria-current={isActive ? 'page' : undefined}
                className={`tab-aegis ${isActive ? 'active' : ''} flex items-center gap-2 px-3`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
                {to === '/stack' && stackAlerts > 0 && (
                  <span className="ml-0.5 px-1 rounded-sm bg-crit text-bg text-[9.5px] font-bold leading-[14px]" title={`${stackAlerts} stack item(s) need action`}>
                    {stackAlerts}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Filter toggles */}
      <div className="flex items-center gap-1.5 flex-wrap py-2">
        {categories.map((cat) => {
          const info = CATEGORY_INFO[cat];
          const isActive = filters[cat];
          const catCount = events.filter(d => d.category === cat).length;
          return (
            <button
              key={cat}
              onClick={() => onFilterChange(cat)}
              aria-pressed={isActive}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded border border-l-2 font-mono text-[11px] uppercase tracking-wide transition-colors ${
                isActive ? 'bg-surface text-ink border-line' : 'bg-transparent text-dim border-line hover:text-muted'
              }`}
              style={{ borderLeftColor: isActive ? info.color : undefined }}
            >
              <span style={{ color: isActive ? info.color : undefined }}>{categoryIcons[cat]}</span>
              <span className="hidden lg:inline">{info.label}</span>
              {catCount > 0 && <span className="text-[10px] text-muted">{catCount}</span>}
            </button>
          );
        })}
      </div>

      {/* Stats + refresh */}
      <div className="flex items-center gap-3 py-2">
        <div className="gridlines grid-flow-col auto-cols-max rounded font-mono text-[11px]">
          <div className="px-2.5 py-1 flex items-center gap-1.5">
            <span className="text-accent font-bold">{totalEvents}</span>
            <span className="text-dim uppercase tracking-wide text-[10px]">signals</span>
          </div>
          {kevCount > 0 && (
            <div className="px-2.5 py-1 flex items-center gap-1.5">
              <ShieldAlert className="w-3 h-3 text-crit" />
              <span className="text-crit font-bold">{kevCount}</span>
              <span className="text-dim uppercase tracking-wide text-[10px]">KEV</span>
            </div>
          )}
          {criticalCount > 0 && (
            <div className="px-2.5 py-1 flex items-center gap-1.5">
              <AlertCircle className="w-3 h-3 text-high" />
              <span className="text-high font-bold">{criticalCount}</span>
              <span className="text-dim uppercase tracking-wide text-[10px]">crit</span>
            </div>
          )}
          {redAlertCount > 0 && (
            <div className="px-2.5 py-1 flex items-center gap-1.5">
              <span className="status-dot bg-crit animate-pulse" />
              <span className="text-crit font-bold">{redAlertCount}</span>
              <span className="text-dim uppercase tracking-wide text-[10px]">alert{redAlertCount > 1 ? 's' : ''}</span>
            </div>
          )}
        </div>

        {lastUpdated && (
          <span className="text-[10px] text-dim font-mono hidden md:block" title="Last refresh">
            {lastUpdated.toLocaleTimeString()}
          </span>
        )}
        <button
          onClick={onRefresh}
          disabled={loading}
          className={`p-1.5 rounded border border-line text-muted hover:text-accent hover:border-accent-soft transition-colors ${
            loading ? 'opacity-50 cursor-not-allowed' : ''
          }`}
          title="Refresh data (R)"
          aria-label="Refresh data"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'spinner' : ''}`} />
        </button>
      </div>
    </header>
  );
};
