import React, { useMemo } from 'react';
import { Gauge } from 'lucide-react';
import { useThreat } from '../context/ThreatContext';
import { computePressure, type PressureLevel } from '../utils/pressure';

const LEVEL_STYLE: Record<PressureLevel, { text: string; bg: string; label: string; color: string }> = {
  low: { text: 'text-low', bg: 'bg-low', label: 'Low', color: 'var(--color-low)' },
  guarded: { text: 'text-ok', bg: 'bg-ok', label: 'Guarded', color: 'var(--color-ok)' },
  elevated: { text: 'text-med', bg: 'bg-med', label: 'Elevated', color: 'var(--color-med)' },
  high: { text: 'text-high', bg: 'bg-high', label: 'High', color: 'var(--color-high)' },
  severe: { text: 'text-crit', bg: 'bg-crit', label: 'Severe', color: 'var(--color-crit)' },
};

const SEGMENTS = 25;

export const BriefPage: React.FC = () => {
  const { kev, cves, iocs, lastUpdated } = useThreat();
  // Recompute when a refresh lands (lastUpdated) so 'now' stays current
  const pressure = useMemo(
    () => computePressure({ kev, cves, iocs, now: lastUpdated ?? undefined }),
    [kev, cves, iocs, lastUpdated],
  );
  const style = LEVEL_STYLE[pressure.level];
  const lit = Math.round((pressure.score / 100) * SEGMENTS);

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div>
        <h2 className="text-xl font-bold text-ink flex items-center gap-3">
          <span className="w-9 h-9 rounded bg-surface flex items-center justify-center border border-line">
            <Gauge className="w-4 h-4 text-accent" />
          </span>
          Brief
        </h2>
        <p className="text-xs text-dim mt-1 font-mono">
          The landscape in one reading — pressure index, what changed, and a shareable situation report
        </p>
      </div>

      {/* Threat Pressure Index */}
      <section className="panel border-l-2 p-5" style={{ borderLeftColor: style.color }}>
        <div className="flex items-start gap-8 flex-wrap">
          <div className="min-w-[220px]">
            <span className="stat-label">Threat pressure index</span>
            <div className="flex items-baseline gap-3 mt-2">
              <span className={`font-mono font-bold text-6xl leading-none ${style.text}`}>{pressure.score}</span>
              <span className="font-mono text-dim text-sm">/ 100</span>
            </div>
            <div className={`font-mono uppercase tracking-[1.6px] text-sm mt-2 ${style.text}`}>{style.label}</div>
            <div className="flex gap-[3px] mt-4" aria-hidden>
              {Array.from({ length: SEGMENTS }, (_, i) => (
                <span key={i} className={`h-3 w-2 rounded-[1px] ${i < lit ? style.bg : 'bg-surface2'}`} />
              ))}
            </div>
          </div>

          <div className="flex-1 min-w-[300px]">
            <span className="stat-label block mb-2">What's driving it</span>
            <ul className="space-y-2">
              {pressure.factors.map(f => (
                <li key={f.key} className="flex items-center gap-3" title={f.hint}>
                  <span className="text-xs text-muted w-52 truncate">{f.label}</span>
                  <span className="font-mono text-[11px] text-ink w-10 text-right">{f.value}</span>
                  <span className="flex-1 h-1.5 bg-surface2 rounded-sm overflow-hidden">
                    <span className="block h-full bg-accent" style={{ width: `${(f.points / f.max) * 100}%` }} />
                  </span>
                  <span className="font-mono text-[10.5px] text-dim w-14 text-right">
                    {f.points.toFixed(1)}/{f.max}
                  </span>
                </li>
              ))}
            </ul>
            <p className="font-mono text-[10px] text-dim mt-3">
              Each factor saturates — the first few events count most — so one noisy feed can't max the index.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
