import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Hammer, Maximize2, Pause, Play } from 'lucide-react';
import { useThreat } from '../context/ThreatContext';
import { ThreatMap } from '../components/ThreatMap';
import { KevPulse } from '../components/KevPulse';
import { LoadingScreen } from '../components/LoadingScreen';
import { computePressure, type PressureLevel } from '../utils/pressure';
import { defang } from '../utils/ioc';

// SOC wall / TV mode: a chrome-less, auto-cycling view for a big screen.
// Keys: ←/→ change slide, Space pause, F fullscreen, Esc back to the app.

const SLIDE_MS = 20_000;
const DAY = 86_400_000;

const LEVEL_TEXT: Record<PressureLevel, string> = {
  low: 'text-low', guarded: 'text-ok', elevated: 'text-med', high: 'text-high', severe: 'text-crit',
};

export const TvPage: React.FC = () => {
  const { kev, kevAll, cves, iocs, filteredEvents, loading, lastUpdated, selectEvent, selectedEvent } = useThreat();
  const navigate = useNavigate();
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const pressure = useMemo(() => computePressure({ kev, cves, iocs, now: lastUpdated ?? undefined }), [kev, cves, iocs, lastUpdated]);

  const thisWeek = useMemo(() => {
    const cutoff = (lastUpdated ?? new Date()).getTime() - 7 * DAY;
    return kevAll
      .filter(k => Date.parse(k.dateAdded) >= cutoff)
      .sort((a, b) => b.dateAdded.localeCompare(a.dateAdded));
  }, [kevAll, lastUpdated]);

  const families = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of iocs) if (i.type === 'c2-ip' && i.threat) m.set(i.threat, (m.get(i.threat) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [iocs]);

  const slides = useMemo(
    () => [
      { key: 'map', title: 'Live threat map' },
      { key: 'pressure', title: 'Threat pressure' },
      { key: 'week', title: 'Exploited this week' },
      { key: 'pulse', title: 'KEV pulse · 12 months' },
      { key: 'c2', title: 'Botnet C2 & attack sources' },
    ],
    [],
  );

  const go = useCallback((d: number) => setSlide(s => (s + d + slides.length) % slides.length), [slides.length]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => go(1), SLIDE_MS);
    return () => clearInterval(t);
  }, [paused, go, slide]);

  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === ' ') { e.preventDefault(); setPaused(p => !p); }
      else if (e.key === 'f' || e.key === 'F') fullscreen();
      else if (e.key === 'Escape' && !document.fullscreenElement) navigate('/');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, fullscreen, navigate]);

  const ticker = useMemo(() => {
    const items = [
      ...thisWeek.slice(0, 12).map(k => `KEV ${k.cveID} · ${k.vendorProject} ${k.product}${k.knownRansomwareCampaignUse === 'Known' ? ' · RANSOMWARE' : ''}`),
      ...iocs.filter(i => i.type === 'c2-ip').slice(0, 12).map(i => `C2 ${defang(i.value)} · ${i.threat}${i.countryName ? ` · ${i.countryName}` : ''}`),
    ];
    return items.length ? items : ['Waiting for feeds…'];
  }, [thisWeek, iocs]);

  if (loading && !lastUpdated) return <LoadingScreen message="Connecting to global threat feeds..." />;

  const current = slides[slide];

  return (
    <div className="fixed inset-0 bg-bg text-ink flex flex-col select-none">
      <div className="flex items-center gap-4 px-6 h-14 border-b border-line shrink-0">
        <Hammer className="w-5 h-5 text-accent" />
        <span className="font-bold tracking-wide">THOR</span>
        <span className="font-mono text-[11px] text-dim uppercase tracking-widest">SOC wall</span>
        <span className="flex items-center gap-1.5 font-mono text-[11px] text-ok"><span className="w-1.5 h-1.5 rounded-full bg-ok animate-pulse" />LIVE</span>
        <span className="ml-6 font-mono text-sm text-muted uppercase tracking-widest">{current.title}</span>
        <div className="ml-auto flex items-center gap-4">
          <div className="flex gap-1.5" aria-label="Slides">
            {slides.map((s, i) => (
              <button key={s.key} onClick={() => setSlide(i)} aria-label={s.title} className={`h-1.5 rounded-full transition-all ${i === slide ? 'w-6 bg-accent' : 'w-1.5 bg-line2'}`} />
            ))}
          </div>
          <button onClick={() => setPaused(p => !p)} className="text-muted hover:text-accent" aria-label={paused ? 'Resume' : 'Pause'}>
            {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
          </button>
          <button onClick={fullscreen} className="text-muted hover:text-accent" aria-label="Fullscreen"><Maximize2 className="w-4 h-4" /></button>
          <span className="font-mono text-2xl tabular-nums text-ink">{now.toLocaleTimeString([], { hour12: false })}</span>
        </div>
      </div>

      <div key={current.key} className="flex-1 min-h-0 animate-fade-in">
        {current.key === 'map' && (
          <div className="h-full relative">
            <ThreatMap events={filteredEvents} onSelectEvent={selectEvent} selectedEvent={selectedEvent} />
          </div>
        )}

        {current.key === 'pressure' && (
          <div className="h-full flex items-center justify-center gap-20 px-16">
            <div className="text-center">
              <div className={`font-mono font-bold leading-none text-[11rem] ${LEVEL_TEXT[pressure.level]}`}>{pressure.score}</div>
              <div className={`font-mono text-2xl uppercase tracking-[0.3em] mt-4 ${LEVEL_TEXT[pressure.level]}`}>{pressure.level}</div>
            </div>
            <ul className="space-y-5 min-w-[420px]">
              {pressure.factors.map(f => (
                <li key={f.key}>
                  <div className="flex justify-between font-mono text-sm text-muted mb-1.5"><span>{f.label}</span><span className="text-ink">{f.value}</span></div>
                  <div className="h-2 bg-surface2 rounded-sm overflow-hidden">
                    <div className="h-full bg-accent" style={{ width: `${Math.min(100, (f.points / Math.max(1, f.max)) * 100)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {current.key === 'week' && (
          <div className="h-full px-16 py-10 overflow-hidden">
            <div className="flex items-baseline gap-4 mb-8">
              <span className="stat-num text-8xl text-crit">{thisWeek.length}</span>
              <span className="font-mono text-xl text-muted">vulnerabilities added to CISA KEV in the last 7 days</span>
            </div>
            <ul className="grid grid-cols-2 gap-x-12">
              {thisWeek.slice(0, 14).map(k => (
                <li key={k.cveID} className="flex items-center gap-4 py-3 border-b border-line min-w-0">
                  <span className="font-mono text-lg text-accent shrink-0">{k.cveID}</span>
                  <span className="text-lg text-ink truncate">{k.vendorProject} {k.product}</span>
                  {k.knownRansomwareCampaignUse === 'Known' && <span className="ml-auto font-mono text-xs text-crit border border-crit/50 rounded px-1.5 shrink-0">RANSOMWARE</span>}
                </li>
              ))}
              {!thisWeek.length && <li className="font-mono text-lg text-dim">Nothing new this week.</li>}
            </ul>
          </div>
        )}

        {current.key === 'pulse' && (
          <div className="h-full flex items-center justify-center px-16">
            <div className="w-full max-w-6xl scale-[1.35] origin-center"><KevPulse kevAll={kevAll} /></div>
          </div>
        )}

        {current.key === 'c2' && (
          <div className="h-full px-16 py-10 grid grid-cols-[auto_1fr] gap-16 items-center">
            <div>
              <div className="stat-num text-9xl text-accent">{iocs.filter(i => i.type !== 'phishing-url').length}</div>
              <div className="font-mono text-xl text-muted mt-3">malicious IPs tracked now</div>
              <div className="stat-num text-6xl text-ink mt-10">{iocs.filter(i => i.type === 'phishing-url').length}</div>
              <div className="font-mono text-lg text-muted mt-2">live phishing URLs</div>
            </div>
            <ul className="space-y-4">
              {families.map(([name, n]) => (
                <li key={name}>
                  <div className="flex justify-between font-mono text-lg mb-1.5"><span className="text-ink">{name}</span><span className="text-muted">{n}</span></div>
                  <div className="h-2.5 bg-surface2 rounded-sm overflow-hidden"><div className="h-full bg-crit" style={{ width: `${(n / (families[0]?.[1] ?? 1)) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="h-11 border-t border-line flex items-center overflow-hidden shrink-0 bg-surface">
        <span className="px-4 h-full flex items-center font-mono text-xs uppercase tracking-widest text-bg bg-accent shrink-0">Live</span>
        <div className="flex-1 overflow-hidden">
          <div className="tv-ticker inline-flex gap-12 whitespace-nowrap font-mono text-sm text-muted" style={{ animationDuration: `${Math.max(40, ticker.length * 5)}s` }}>
            {[...ticker, ...ticker].map((t, i) => <span key={i}>{t}</span>)}
          </div>
        </div>
      </div>
    </div>
  );
};
