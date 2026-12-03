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
  Crosshair,
  Building2,
  ScanLine,
  Package,
} from 'lucide-react';
import type { ThreatEvent } from '../types';
import { useThreat } from '../context/ThreatContext';
import { useStackText } from '../hooks/useStack';
import { matchStack, parseStack } from '../utils/stack';
import { buildPriorityQueue } from '../utils/ssvc';
import { useRemediation } from '../hooks/useRemediation';
import { isResolved } from '../utils/remediation';

interface HeaderProps {
  onRefresh: () => void;
  lastUpdated: Date | null;
  loading: boolean;
  events: ThreatEvent[];
  kevCount: number;
}

const NAV_ITEMS = [
  { to: '/', label: 'Map', icon: Map },
  { to: '/vulnerabilities', label: 'Vulns', icon: Bug },
  { to: '/threat-intel', label: 'Intel', icon: Radar },
  { to: '/breaches', label: 'Breaches', icon: Database },
  { to: '/triage', label: 'Triage', icon: ScanSearch },
  { to: '/stack', label: 'Stack', icon: Layers },
  { to: '/brief', label: 'Brief', icon: Gauge },
  { to: '/priority', label: 'Priority', icon: Crosshair },
  { to: '/vendors', label: 'Vendors', icon: Building2 },
  { to: '/recon', label: 'Recon', icon: ScanLine },
  { to: '/deps', label: 'Deps', icon: Package },
];

export const Header: React.FC<HeaderProps> = ({
  onRefresh,
  lastUpdated,
  loading,
  events,
  kevCount,
}) => {
  const location = useLocation();
  // "Act now" badge for the Stack tab, so stack exposure is visible from any page
  const { kevAll, kev, cves, epss } = useThreat();
  const [stackText] = useStackText();
  const stackAlerts = useMemo(
    () => matchStack(parseStack(stackText), kevAll, cves).filter(m => m.urgency === 3).length,
    [stackText, kevAll, cves]
  );
  // SSVC "Act" count for the Priority tab (resolved items excluded)
  const [remediation] = useRemediation();
  const actCount = useMemo(() => {
    const items = parseStack(stackText);
    return buildPriorityQueue({ kev, cves, epss, stack: items.length ? items : null }).filter(
      a => a.decision === 'act' && !isResolved(remediation, a.id),
    ).length;
  }, [stackText, kev, cves, epss, remediation]);
  // Statistics
  const totalEvents = events.length;
  const criticalCount = events.filter(d => d.severity === 'critical').length;
  const redAlertCount = events.filter(d => d.alertLevel === 'red').length;

  return (
    <header className="bg-bg px-5 flex items-stretch gap-5 border-b border-line">
      {/* Brand + navigation */}
      <div className="flex items-stretch gap-5 min-w-0 flex-1">
        <div className="flex items-center gap-2.5 py-2.5 shrink-0">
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

        <nav className="flex items-stretch gap-0.5 min-w-0 overflow-x-auto no-scrollbar">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
            const isActive = location.pathname === to;
            return (
              <Link
                key={to}
                to={to}
                aria-current={isActive ? 'page' : undefined}
                className={`tab-aegis ${isActive ? 'active' : ''} flex items-center gap-2 px-2.5 whitespace-nowrap`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
                {to === '/stack' && stackAlerts > 0 && (
                  <span className="ml-0.5 px-1 rounded-sm bg-crit text-bg text-[9.5px] font-bold leading-[14px]" title={`${stackAlerts} stack item(s) need action`}>
                    {stackAlerts}
                  </span>
                )}
                {to === '/priority' && actCount > 0 && (
                  <span className="ml-0.5 px-1 rounded-sm border border-crit text-crit text-[9.5px] font-bold leading-[12px]" title={`${actCount} SSVC "Act" decision(s)`}>
                    {actCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Stats + refresh */}
      <div className="flex items-center gap-3 py-2 shrink-0">
        {/* Wrapper carries the breakpoint: .gridlines sets display:grid outside the
            utilities layer, so `hidden` on the same element never applied. 2xl: the eight tabs need the room below that */}
        <div className="hidden 2xl:block">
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
