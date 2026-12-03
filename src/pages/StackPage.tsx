import React, { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Layers, Skull, ChevronRight, ExternalLink, ShieldCheck, BellRing, BellOff, CalendarPlus, Link2, Check, Download, Rss } from 'lucide-react';
import { useThreat } from '../context/ThreatContext';
import { useStackText } from '../hooks/useStack';
import { matchStack, parseStack, MAX_STACK_ITEMS, STACK_ALERTS_KEY, type StackMatch } from '../utils/stack';
import { desktopAlertsEnabled } from '../hooks/useStackAlerts';
import { kevDueStatus } from '../utils/kev';
import { formatRelativeTime } from '../utils/helpers';
import { buildIcs, downloadIcs } from '../utils/ics';
import { decodeStackFragment, encodeStackFragment, mergeStacks } from '../utils/workspace';
import { feedUrl } from '../utils/feedUrl';

const PRESETS: Array<{ label: string; lines: string[] }> = [
  { label: 'Edge / VPN', lines: ['fortinet fortios', 'ivanti connect secure', 'citrix netscaler', 'palo alto networks pan-os', 'cisco adaptive security appliance', 'sonicwall'] },
  { label: 'Microsoft shop', lines: ['microsoft exchange', 'microsoft windows', 'microsoft sharepoint', 'microsoft office'] },
  { label: 'Web & DevOps', lines: ['apache', 'atlassian confluence', 'jenkins', 'gitlab', 'wordpress', 'vmware'] },
  { label: 'Browsers', lines: ['google chromium', 'mozilla firefox', 'apple webkit'] },
];

const URGENCY: Record<StackMatch['urgency'], { border: string; label: string; text: string }> = {
  3: { border: 'var(--color-crit)', label: 'Act now', text: 'text-crit' },
  2: { border: 'var(--color-high)', label: 'Exposed', text: 'text-high' },
  1: { border: 'var(--color-line2)', label: 'History', text: 'text-muted' },
  0: { border: 'transparent', label: 'Quiet', text: 'text-dim' },
};

export const StackPage: React.FC = () => {
  const { kevAll, cves } = useThreat();
  const [text, setText] = useStackText();
  const [open, setOpen] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  // A teammate's shared stack arrives in the URL fragment (never sent to a server)
  const incoming = decodeStackFragment(location.hash);
  const incomingCount = incoming ? incoming.split('\n').filter(Boolean).length : 0;
  const clearIncoming = () => navigate('/stack', { replace: true });

  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/stack#${encodeStackFragment(text)}`);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  };
  const [desktop, setDesktop] = useState<boolean>(
    () => desktopAlertsEnabled() && typeof Notification !== 'undefined' && Notification.permission === 'granted',
  );
  const notificationsSupported = typeof Notification !== 'undefined';

  const toggleDesktop = async () => {
    const persist = (on: boolean) => {
      try { localStorage.setItem(STACK_ALERTS_KEY, on ? '1' : '0'); } catch { /* storage unavailable */ }
      setDesktop(on);
    };
    if (desktop) return persist(false);
    if (!notificationsSupported) return;
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    persist(perm === 'granted');
  };

  const items = useMemo(() => parseStack(text), [text]);
  const matches = useMemo(() => matchStack(items, kevAll, cves), [items, kevAll, cves]);
  const actNow = matches.filter(m => m.urgency === 3).length;
  const exposed = matches.filter(m => m.urgency >= 2).length;
  const recentKev = new Set(matches.flatMap(m => m.kevRecent.map(k => k.cveID))).size;

  // Open (not yet overdue) recent KEV deadlines across the stack, for the calendar
  const upcoming = useMemo(() => {
    const now = new Date();
    return matches.flatMap(m =>
      m.kevRecent
        .filter(k => kevDueStatus(k.dueDate, now).state !== 'overdue')
        .map(k => ({ kev: k, note: `In your stack: ${m.item.raw}` })),
    );
  }, [matches]);

  // Subscription URLs served by the /watch Pages Function
  const [feedCopied, setFeedCopied] = useState<'ics' | 'rss' | null>(null);
  const copyFeed = async (kind: 'ics' | 'rss') => {
    const url = feedUrl(window.location.origin, kind, items.map(i => i.raw));
    try {
      await navigator.clipboard.writeText(url);
      setFeedCopied(kind);
      setTimeout(() => setFeedCopied(null), 2000);
    } catch {
      window.prompt('Copy this URL', url);
    }
  };

  const addPreset = (lines: string[]) => {
    const existing = new Set(items.map(i => i.raw.toLowerCase()));
    const add = lines.filter(l => !existing.has(l));
    if (add.length) setText((text.trimEnd() ? text.trimEnd() + '\n' : '') + add.join('\n') + '\n');
  };

  return (
    <div className="h-full overflow-y-auto p-6 space-y-5">
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h2 className="text-xl font-bold text-ink flex items-center gap-3">
            <span className="w-9 h-9 rounded bg-surface flex items-center justify-center border border-line">
              <Layers className="w-4 h-4 text-accent" />
            </span>
            Stack Watch
          </h2>
          <p className="text-xs text-dim mt-1 font-mono">
            Declare what you run — Thor matches it against every CISA KEV entry and the latest NVD CVEs
          </p>
        </div>
        <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wide text-dim border border-line rounded px-2 py-1">
          <ShieldCheck className="w-3 h-3 text-ok" />
          Stored only in this browser
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-5">
        <section className="space-y-3">
          {incoming && (
            <div className="panel border-l-2 border-l-accent px-4 py-3 space-y-2" role="alert">
              <div className="flex items-center gap-2 text-xs text-ink">
                <Download className="w-4 h-4 text-accent" />
                Someone shared a stack with you · {incomingCount} item{incomingCount === 1 ? '' : 's'}
              </div>
              <pre className="font-mono text-[11px] text-muted max-h-28 overflow-y-auto whitespace-pre-wrap">{incoming}</pre>
              <div className="flex gap-2">
                <button onClick={() => { setText(mergeStacks(text, incoming)); clearIncoming(); }} className="btn-primary !py-1 !px-2.5 text-xs">Merge into mine</button>
                <button onClick={() => { setText(incoming + '\n'); clearIncoming(); }} className="btn-secondary !py-1 !px-2.5 text-xs">Replace mine</button>
                <button onClick={clearIncoming} className="font-mono text-[10.5px] uppercase tracking-wide text-dim hover:text-ink px-2">Dismiss</button>
              </div>
            </div>
          )}
          <div className="panel flex flex-col">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-line">
              <span className="stat-label">Your stack · one per line</span>
              <span className="flex items-center gap-3">
                <button
                  onClick={() => void copyShareLink()}
                  disabled={!items.length}
                  title="Copy a link that carries this stack in the URL fragment — the fragment is never sent to a server"
                  className="font-mono text-[10.5px] uppercase tracking-wide text-muted hover:text-accent disabled:opacity-40 flex items-center gap-1"
                >
                  {linkCopied ? <Check className="w-3 h-3 text-ok" /> : <Link2 className="w-3 h-3" />}
                  {linkCopied ? 'Link copied' : 'Share link'}
                </button>
                <span className={`font-mono text-[10px] ${items.length >= MAX_STACK_ITEMS ? 'text-high' : 'text-dim'}`} title={items.length >= MAX_STACK_ITEMS ? `Only the first ${MAX_STACK_ITEMS} items are matched` : undefined}>
                  {items.length}{items.length >= MAX_STACK_ITEMS ? ` (max ${MAX_STACK_ITEMS})` : ''} items
                </span>
              </span>
            </div>
            <textarea
              data-hotkey-search
              value={text}
              onChange={e => setText(e.target.value)}
              spellCheck={false}
              rows={14}
              placeholder={'fortinet fortios\nmicrosoft exchange\ncitrix\natlassian confluence\n# comments are fine'}
              className="w-full resize-y bg-transparent px-4 py-3 font-mono text-[12px] leading-relaxed text-ink placeholder:text-dim focus:outline-none"
            />
          </div>
          <div className="panel px-4 py-3 flex items-center gap-3">
            {desktop ? <BellRing className="w-4 h-4 text-accent shrink-0" /> : <BellOff className="w-4 h-4 text-dim shrink-0" />}
            <div className="flex-1 min-w-0">
              <div className="text-xs text-ink">Alert me when my stack is hit</div>
              <div className="text-[11px] text-dim">
                In-app alerts are always on. {notificationsSupported ? 'Desktop notifications fire while Thor is open.' : 'Desktop notifications are not supported in this browser.'}
              </div>
            </div>
            <button
              onClick={() => void toggleDesktop()}
              disabled={!notificationsSupported}
              aria-pressed={desktop}
              className={`font-mono text-[10.5px] uppercase tracking-wide px-2.5 py-1 rounded border shrink-0 disabled:opacity-40 ${
                desktop ? 'border-accent-soft text-accent bg-accent-soft/30' : 'border-line text-muted hover:text-ink'
              }`}
            >
              Desktop {desktop ? 'on' : 'off'}
            </button>
          </div>
          <div className="panel px-4 py-3 flex items-center gap-3">
            <CalendarPlus className={`w-4 h-4 shrink-0 ${upcoming.length ? 'text-accent' : 'text-dim'}`} />
            <div className="flex-1 min-w-0">
              <div className="text-xs text-ink">Deadlines to calendar</div>
              <div className="text-[11px] text-dim">
                {upcoming.length
                  ? `${upcoming.length} upcoming BOD 22-01 due date${upcoming.length === 1 ? '' : 's'} as an .ics file, with a reminder the day before`
                  : 'No upcoming KEV due dates for your stack'}
              </div>
            </div>
            <button
              onClick={() => downloadIcs(buildIcs(upcoming), 'thor-stack-deadlines.ics')}
              disabled={upcoming.length === 0}
              className="font-mono text-[10.5px] uppercase tracking-wide px-2.5 py-1 rounded border border-line text-muted hover:text-ink shrink-0 disabled:opacity-40"
            >
              .ics
            </button>
          </div>
          <div className="panel px-4 py-3 flex items-center gap-3">
            <Rss className={`w-4 h-4 shrink-0 ${items.length ? 'text-accent' : 'text-dim'}`} />
            <div className="flex-1 min-w-0">
              <div className="text-xs text-ink">Subscribe: always up to date</div>
              <div className="text-[11px] text-dim">
                {items.length
                  ? 'A live calendar of patch deadlines, or an RSS feed of new exploited CVEs for your stack. Works with Google Calendar, Outlook, Slack /feed and Feedly. Your stack list is in the URL and nothing is stored.'
                  : 'Add your stack to get a live calendar and RSS feed'}
              </div>
            </div>
            <div className="flex flex-col gap-1 shrink-0">
              {(['ics', 'rss'] as const).map(kind => (
                <button
                  key={kind}
                  onClick={() => void copyFeed(kind)}
                  disabled={items.length === 0}
                  className="font-mono text-[10.5px] uppercase tracking-wide px-2.5 py-1 rounded border border-line text-muted hover:text-ink disabled:opacity-40 inline-flex items-center gap-1"
                >
                  {feedCopied === kind ? <Check className="w-3 h-3 text-ok" /> : null}
                  {kind === 'ics' ? 'Calendar' : 'RSS'}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="stat-label block mb-2">Quick add</span>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map(p => (
                <button
                  key={p.label}
                  onClick={() => addPreset(p.lines)}
                  className="font-mono text-[10.5px] uppercase tracking-wide px-2.5 py-1 rounded border border-line text-muted hover:text-accent hover:border-accent-soft"
                >
                  + {p.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-dim mt-3 leading-relaxed">
              Use <span className="font-mono text-muted">vendor</span> or{' '}
              <span className="font-mono text-muted">vendor product</span>. Matching ignores case, spaces and punctuation,
              so <span className="font-mono text-muted">palo alto networks pan-os</span> works.
            </p>
          </div>
        </section>

        <section className="space-y-3 min-w-0">
          <div className="gridlines grid-cols-2 md:grid-cols-4">
            {[
              { label: 'Act now', value: actNow, cls: 'text-crit' },
              { label: 'Exposed items', value: exposed, cls: 'text-high' },
              { label: 'KEV hits · 90d', value: recentKev, cls: 'text-accent' },
              { label: 'Items watched', value: items.length, cls: 'text-accent' },
            ].map(t => (
              <div key={t.label} className="px-4 py-3">
                <div className={`stat-num text-2xl ${t.value ? t.cls : '!text-dim'}`}>{t.value}</div>
                <div className="stat-label mt-1.5">{t.label}</div>
              </div>
            ))}
          </div>

          {matches.length === 0 ? (
            <div className="panel px-4 py-14 text-center font-mono text-xs text-dim">
              Add a few products on the left (or a quick-add preset) to see your exposure
            </div>
          ) : (
            <div className="space-y-1.5">
              {matches.map(m => {
                const u = URGENCY[m.urgency];
                const isOpen = open === m.item.raw;
                return (
                  <div key={m.item.raw} className="bg-surface border border-line border-l-2 rounded-sm" style={{ borderLeftColor: u.border }}>
                    <button
                      onClick={() => setOpen(isOpen ? null : m.item.raw)}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-surface2"
                      aria-expanded={isOpen}
                    >
                      <ChevronRight className={`w-3.5 h-3.5 text-dim transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                      <span className="font-mono text-[13px] text-ink flex-1 truncate">{m.item.raw}</span>
                      <span className={`font-mono text-[10px] uppercase tracking-wide w-16 ${u.text}`}>{u.label}</span>
                      <span className="font-mono text-[11px] text-muted w-24 text-right" title="KEV entries added in the last 90 days / all time">
                        <span className={m.kevRecent.length ? 'text-crit' : ''}>{m.kevRecent.length}</span> / {m.kev.length} KEV
                      </span>
                      <span className="font-mono text-[11px] w-16 text-right">
                        {m.overdue ? <span className="text-crit">{m.overdue} late</span> : <span className="text-dim">—</span>}
                      </span>
                      <span className="font-mono text-[11px] w-12 text-right" title="KEV entries tied to ransomware campaigns">
                        {m.ransomware ? <span className="text-crit flex items-center justify-end gap-1"><Skull className="w-3 h-3" />{m.ransomware}</span> : <span className="text-dim">—</span>}
                      </span>
                      <span className="font-mono text-[11px] text-muted w-16 text-right">{m.cves.length} CVE</span>
                    </button>
                    {isOpen && (
                      <div className="border-t border-line px-4 py-3 grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div>
                          <span className="stat-label block mb-2">Known exploited · newest first</span>
                          {m.kev.length === 0 ? (
                            <p className="text-xs text-dim">No KEV entries match.</p>
                          ) : (
                            <ul className="space-y-1.5">
                              {m.kev.slice(0, 8).map(k => {
                                const due = kevDueStatus(k.dueDate);
                                return (
                                  <li key={k.cveID} className="text-xs flex items-baseline gap-2">
                                    <a href={`https://nvd.nist.gov/vuln/detail/${k.cveID}`} target="_blank" rel="noopener noreferrer" className="font-mono text-crit hover:underline shrink-0">
                                      {k.cveID}
                                    </a>
                                    <span className="text-muted truncate" title={k.vulnerabilityName}>{k.vulnerabilityName}</span>
                                    <span className={`ml-auto font-mono text-[10px] shrink-0 ${due.state === 'overdue' && m.kevRecent.includes(k) ? 'text-crit' : 'text-dim'}`}>
                                      {formatRelativeTime(k.dateAdded)}
                                    </span>
                                  </li>
                                );
                              })}
                              {m.kev.length > 8 && <li className="font-mono text-[10px] text-dim">+{m.kev.length - 8} older</li>}
                            </ul>
                          )}
                        </div>
                        <div>
                          <span className="stat-label block mb-2">New CVEs · last 3 days</span>
                          {m.cves.length === 0 ? (
                            <p className="text-xs text-dim">None in the current NVD window.</p>
                          ) : (
                            <ul className="space-y-1.5">
                              {m.cves.slice(0, 8).map(c => (
                                <li key={c.id} className="text-xs flex items-baseline gap-2">
                                  <a href={`https://nvd.nist.gov/vuln/detail/${c.id}`} target="_blank" rel="noopener noreferrer" className="font-mono text-accent hover:underline shrink-0 flex items-center gap-1">
                                    {c.id}
                                    <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                  <span className="text-muted truncate">{c.description}</span>
                                  <span className="ml-auto font-mono text-[10px] text-ink shrink-0">{c.cvssScore.toFixed(1)}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
