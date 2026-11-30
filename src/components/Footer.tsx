import React from 'react';
import { Globe, Github, ExternalLink } from 'lucide-react';
import type { FeedStatusMap } from '../types';

// feed ids match the keys fetchThreatFeeds() reports in feedStatus
const SOURCES = [
  { href: 'https://nvd.nist.gov/', label: 'NVD', feed: 'nvd' },
  { href: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog', label: 'CISA KEV', feed: 'kev' },
  { href: 'https://feodotracker.abuse.ch/', label: 'abuse.ch', feed: 'feodo' },
  { href: 'https://isc.sans.edu/', label: 'DShield', feed: 'dshield' },
  { href: 'https://openphish.com/', label: 'OpenPhish', feed: 'openphish' },
  { href: 'https://haveibeenpwned.com/', label: 'HIBP', feed: 'hibp' },
];

const STATUS_DOT: Record<'ok' | 'error' | 'pending', string> = {
  ok: 'bg-ok',
  error: 'bg-crit',
  pending: 'bg-dim',
};

interface FooterProps {
  feedStatus?: FeedStatusMap;
}

export const Footer: React.FC<FooterProps> = ({ feedStatus = {} }) => {
  const okCount = SOURCES.filter(src => feedStatus[src.feed] === 'ok').length;
  return (
    <footer className="bg-bg px-5 py-2 flex items-center justify-between text-[11px] border-t border-white/5">
      <div className="flex items-center gap-5 flex-wrap">
        <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wide text-dim" title="Feeds returning data on the last refresh">
          <Globe className="w-3 h-3" />
          Feeds {okCount}/{SOURCES.length}
        </span>
        <div className="hidden md:block h-3 w-px bg-line" />
        {SOURCES.map(({ href, label, feed }) => {
          const status = feedStatus[feed] ?? 'pending';
          return (
            <a
              key={label}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              title={`${label}: ${status === 'ok' ? 'ok' : status === 'error' ? 'unavailable — showing cached/partial data' : 'not loaded yet'}`}
              // Per-feed links only from md up: on phones they wrapped to 4 lines; "Feeds N/6" still shows health
              className="hidden md:flex items-center gap-1.5 font-mono text-[10.5px] text-muted hover:text-ink transition-colors group"
            >
              <span className={`status-dot ${STATUS_DOT[status]}`} />
              <span className={status === 'error' ? 'text-crit' : undefined}>{label}</span>
              <ExternalLink className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </a>
          );
        })}
      </div>

      <div className="flex items-center gap-4">
        <span className="hidden md:flex items-center gap-1.5 font-mono text-[10px] text-dim uppercase tracking-wide">
          <kbd>?</kbd> shortcuts
        </span>
        <a
          href="https://github.com/Dev-Lahrani/Thor"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 text-gray-500 hover:text-white transition-colors group"
        >
          <Github className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">GitHub</span>
        </a>
        <div className="h-3 w-px bg-white/10" />
        <div className="flex items-center gap-2 text-gray-500">
          <span className="font-mono font-medium text-gray-400">Thor</span>
          <span className="font-mono text-[10px] text-dim">v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'}</span>
        </div>
      </div>
    </footer>
  );
};
