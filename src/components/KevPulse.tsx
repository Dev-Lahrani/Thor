import React, { useMemo, useState } from 'react';
import { Activity, ExternalLink, X } from 'lucide-react';
import type { KevEntry } from '../types';
import { kevPulse, pulseLevel, type PulseDay } from '../utils/pulse';

// Accent ramp, solid colours only (AEGIS: no glow, no gradients)
const LEVEL_BG = ['var(--color-surface2)', 'var(--pulse-1)', 'var(--pulse-2)', 'var(--pulse-3)', 'var(--color-accent)'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const KevPulse: React.FC<{ kevAll: KevEntry[]; now?: Date }> = ({ kevAll, now }) => {
  const pulse = useMemo(() => kevPulse(kevAll, now ?? new Date()), [kevAll, now]);
  const [picked, setPicked] = useState<PulseDay | null>(null);
  const [hover, setHover] = useState<PulseDay | null>(null);
  const shown = hover ?? picked;
  const pickedList = picked ? pulse.byDate.get(picked.date) ?? [] : [];
  const maxWeekday = Math.max(1, ...pulse.byWeekday);

  // Month labels at the first week whose Sunday starts a new month
  // (dropping a label that would collide with the next one, e.g. a partial first week)
  const monthLabels = pulse.weeks.map((w, i) => {
    const m = +w[0].date.slice(5, 7) - 1;
    const prev = i ? +pulse.weeks[i - 1][0].date.slice(5, 7) - 1 : -1;
    return m !== prev ? MONTHS[m] : '';
  });
  monthLabels.forEach((l, i) => {
    if (l && monthLabels.slice(i + 1, i + 3).some(Boolean)) monthLabels[i] = '';
  });

  if (!kevAll.length) return null;

  return (
    <section className="panel">
      <div className="flex items-center justify-between flex-wrap gap-2 px-5 py-3 border-b border-line">
        <h3 className="flex items-center gap-2 stat-label !text-muted">
          <Activity className="w-3.5 h-3.5 text-accent" /> KEV pulse · last 365 days
        </h3>
        <span className="font-mono text-[10.5px] text-dim">
          {shown && !shown.pad
            ? `${shown.date} · ${shown.count} added${shown.ransomware ? ` · ${shown.ransomware} ransomware` : ''}`
            : 'Hover a day · click to list it'}
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_220px] gap-0">
        <div className="p-5 overflow-x-auto">
          {/* Cells stretch to fill the panel (min 9px, square) */}
          <div className="grid gap-[3px] min-w-[600px]" style={{ gridTemplateColumns: `26px repeat(${pulse.weeks.length}, minmax(9px, 1fr))` }}>
            {/* month header row */}
            <span />
            {monthLabels.map((m, i) => (
              <span key={i} className="font-mono text-[9px] text-dim h-3 leading-3 whitespace-nowrap overflow-visible">{m}</span>
            ))}
            {/* 7 weekday rows */}
            {WEEKDAYS.map((wd, row) => (
              <React.Fragment key={wd}>
                <span className="font-mono text-[9px] text-dim self-center">{row % 2 ? wd : ''}</span>
                {pulse.weeks.map(week => {
                  const d = week[row];
                  const level = pulseLevel(d.count, pulse.thresholds);
                  const isPicked = picked?.date === d.date;
                  return (
                    <button
                      key={d.date}
                      disabled={d.pad}
                      onMouseEnter={() => setHover(d)}
                      onMouseLeave={() => setHover(null)}
                      onClick={() => setPicked(isPicked || !d.count ? null : d)}
                      aria-label={`${d.date}: ${d.count} KEV additions`}
                      className="w-full aspect-square rounded-[2px] disabled:invisible hover:brightness-125"
                      style={{
                        background: LEVEL_BG[level],
                        outline: isPicked ? '1px solid var(--color-ink)' : d.ransomware ? '1px solid var(--color-crit)' : undefined,
                        outlineOffset: d.ransomware && !isPicked ? -1 : 1,
                      }}
                    />
                  );
                })}
              </React.Fragment>
            ))}
          </div>
          <div className="flex items-center gap-4 mt-3 font-mono text-[9.5px] text-dim">
            <span className="flex items-center gap-1">
              Less {LEVEL_BG.map((c, i) => <span key={i} className="w-[9px] h-[9px] rounded-[2px] inline-block" style={{ background: c }} />)} More
            </span>
            <span className="flex items-center gap-1">
              <span className="w-[9px] h-[9px] rounded-[2px] inline-block" style={{ outline: '1px solid var(--color-crit)', outlineOffset: -1 }} /> ransomware-linked
            </span>
          </div>
        </div>

        {/* Rhythm stats */}
        <div className="border-t xl:border-t-0 xl:border-l border-line px-5 py-4 space-y-3">
          {[
            ['Added', pulse.total.toLocaleString()],
            ['Ransomware-linked', `${pulse.ransomware} (${pulse.total ? Math.round((pulse.ransomware / pulse.total) * 100) : 0}%)`],
            ['Active days', `${pulse.activeDays} / 365`],
            ['Busiest day', pulse.busiest ? `${pulse.busiest.count} · ${pulse.busiest.date.slice(5)}` : '—'],
            ['Longest quiet run', `${pulse.longestQuiet} days`],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 text-[11.5px]">
              <span className="text-dim">{k}</span>
              <span className="font-mono text-ink text-right whitespace-nowrap">{v}</span>
            </div>
          ))}
          <div className="pt-1">
            <div className="stat-label mb-1.5">By weekday</div>
            <div className="flex items-end gap-1 h-10">
              {pulse.byWeekday.map((n, i) => (
                <div key={i} className="flex-1 flex flex-col items-center gap-1" title={`${WEEKDAYS[i]}: ${n}`}>
                  <div className="w-full bg-accent/70 rounded-[1px]" style={{ height: `${Math.max(2, (n / maxWeekday) * 28)}px` }} />
                  <span className="font-mono text-[8.5px] text-dim">{WEEKDAYS[i][0]}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {picked && pickedList.length > 0 && (
        <div className="border-t border-line">
          <div className="flex items-center justify-between px-5 py-2">
            <span className="stat-label">{picked.date} · {pickedList.length} added</span>
            <button onClick={() => setPicked(null)} className="text-dim hover:text-ink" aria-label="Close day"><X className="w-3.5 h-3.5" /></button>
          </div>
          <ul>
            {pickedList.map(k => (
              <li key={k.cveID} className="flex items-center gap-3 px-5 py-1.5 border-t border-line text-xs">
                <a href={`https://nvd.nist.gov/vuln/detail/${k.cveID}`} target="_blank" rel="noopener noreferrer" className="font-mono text-accent hover:underline flex items-center gap-1 shrink-0">
                  {k.cveID} <ExternalLink className="w-3 h-3" />
                </a>
                <span className="text-muted truncate">{k.vendorProject} {k.product} — {k.vulnerabilityName}</span>
                {k.knownRansomwareCampaignUse === 'Known' && <span className="ml-auto font-mono text-[9px] text-crit border border-crit/40 rounded px-1 shrink-0">RW</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
