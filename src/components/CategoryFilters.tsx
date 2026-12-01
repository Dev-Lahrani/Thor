import React, { useMemo } from 'react';
import { ShieldAlert, Radio, Fish, Database } from 'lucide-react';
import { useThreat } from '../context/ThreatContext';
import { CATEGORY_INFO, CATEGORY_ORDER } from '../utils/helpers';
import type { ThreatCategory } from '../types';

const ICONS: Record<ThreatCategory, React.ReactNode> = {
  kev: <ShieldAlert className="w-3.5 h-3.5" />,
  maliciousIp: <Radio className="w-3.5 h-3.5" />,
  phishing: <Fish className="w-3.5 h-3.5" />,
  breach: <Database className="w-3.5 h-3.5" />,
};

/**
 * Map category toggles. Built from *all* events (not the filtered list), so a
 * category switched off keeps its button and can be switched back on.
 */
export const CategoryFilters: React.FC = () => {
  const { events, filters, toggleFilter } = useThreat();
  const counts = useMemo(() => {
    const c: Partial<Record<ThreatCategory, number>> = {};
    events.forEach(e => { c[e.category] = (c[e.category] ?? 0) + 1; });
    return c;
  }, [events]);
  const categories = CATEGORY_ORDER.filter(cat => counts[cat]);

  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {categories.map(cat => {
        const info = CATEGORY_INFO[cat];
        const isActive = filters[cat];
        return (
          <button
            key={cat}
            onClick={() => toggleFilter(cat)}
            aria-pressed={isActive}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border border-l-2 font-mono text-[11px] uppercase tracking-wide transition-colors ${
              isActive ? 'bg-surface text-ink border-line' : 'bg-transparent text-dim border-line hover:text-muted line-through decoration-dim'
            }`}
            style={{ borderLeftColor: isActive ? info.color : undefined }}
            title={isActive ? `Hide ${info.label}` : `Show ${info.label}`}
          >
            <span style={{ color: isActive ? info.color : undefined }}>{ICONS[cat]}</span>
            <span className="hidden lg:inline">{info.label}</span>
            <span className="text-[10px] text-muted no-underline">{counts[cat]}</span>
          </button>
        );
      })}
    </div>
  );
};
