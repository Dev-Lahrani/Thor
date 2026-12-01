// ============================================================
// Thor — Threat state provider
// Shared state for the multi-page dashboard: threat events, CVE/KEV/IOC/breach
// feeds, filters, notifications, settings, and the auto-refresh loop.
// Notification logic ported from the GeoAlert App.tsx (D10).
// ============================================================

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
  type ReactNode,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchEpss, fetchThreatFeeds } from '../services/api';
import type { EpssScore } from '../utils/ssvc';
import { EPSS_HISTORY_KEY, parseEpssHistory, rollEpssHistory } from '../utils/epssHistory';
import { NOTIFICATION_SOUND } from '../utils/audio';
import { severityIndex } from '../utils/helpers';
import type {
  ThreatEvent,
  CveRecord,
  KevEntry,
  IocIndicator,
  BreachRecord,
  FilterState,
  ThreatCategory,
  SeverityLevel,
  FeedStatusMap,
} from '../types';

export interface UserSettings {
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  autoRefresh: boolean;
  refreshInterval: number; // seconds
  minSeverityNotification: SeverityLevel;
  /** Allow the public CORS relay for feeds without CORS headers (KEV, Feodo) */
  allowRelay: boolean;
}

const SETTINGS_STORAGE_KEY = 'thor_settings_v1';
const MIN_REFRESH_INTERVAL = 30; // seconds

// eslint-disable-next-line react-refresh/only-export-components
export const DEFAULT_SETTINGS: UserSettings = {
  notificationsEnabled: true,
  soundEnabled: false,
  autoRefresh: true,
  refreshInterval: 300,
  minSeverityNotification: 'high',
  allowRelay: true,
};

function loadSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return DEFAULT_SETTINGS;
    // Only known keys with the right types survive (storage is user-editable and
    // restorable from a backup file); everything else falls back to defaults.
    // A bad interval would otherwise hammer the feeds.
    const bool = (k: keyof UserSettings) => (typeof parsed[k] === 'boolean' ? (parsed[k] as boolean) : (DEFAULT_SETTINGS[k] as boolean));
    const merged: UserSettings = {
      notificationsEnabled: bool('notificationsEnabled'),
      soundEnabled: bool('soundEnabled'),
      autoRefresh: bool('autoRefresh'),
      allowRelay: bool('allowRelay'),
      refreshInterval: Number(parsed.refreshInterval),
      minSeverityNotification: parsed.minSeverityNotification as SeverityLevel,
    };
    const interval = Number(merged.refreshInterval);
    merged.refreshInterval = Number.isFinite(interval)
      ? Math.min(Math.max(interval, MIN_REFRESH_INTERVAL), 86400)
      : DEFAULT_SETTINGS.refreshInterval;
    if (!['low', 'medium', 'high', 'critical'].includes(merged.minSeverityNotification)) {
      merged.minSeverityNotification = DEFAULT_SETTINGS.minSeverityNotification;
    }
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface ThreatNotification {
  id: string;
  event: ThreatEvent;
  timestamp: Date;
  read: boolean;
}

export type SidebarView = 'list' | 'timeline';

interface ThreatContextValue {
  // Feed data
  events: ThreatEvent[];
  cves: CveRecord[];
  kev: KevEntry[];
  /** Full KEV catalog (all years) for matching */
  kevAll: KevEntry[];
  /** FIRST EPSS scores for recent KEV + NVD CVEs (loaded after the feeds) */
  epss: Record<string, EpssScore>;
  iocs: IocIndicator[];
  breaches: BreachRecord[];
  loading: boolean;
  error: string | null;
  lastUpdated: Date | null;
  feedStatus: FeedStatusMap;

  // Selection & filtering
  selectedEvent: ThreatEvent | null;
  filters: FilterState;
  filteredEvents: ThreatEvent[];

  // Notifications & settings
  notifications: ThreatNotification[];
  settings: UserSettings;

  // UI state
  isSettingsOpen: boolean;
  isExportOpen: boolean;
  showStats: boolean;
  sidebarView: SidebarView;
  showTrends: boolean;
  showGlobe: boolean;
  mapFocusCoords: [number, number] | null;

  // Actions
  selectEvent: (event: ThreatEvent | null) => void;
  toggleFilter: (category: ThreatCategory) => void;
  refresh: () => Promise<void>;
  dismissNotification: (id: string) => void;
  dismissAllNotifications: () => void;
  /** Push an out-of-band alert (e.g. a stack hit) into the notification tray */
  pushAlert: (event: ThreatEvent) => void;
  updateSettings: (patch: Partial<UserSettings>) => void;
  setIsSettingsOpen: (open: boolean) => void;
  setIsExportOpen: (open: boolean) => void;
  setShowStats: (show: boolean) => void;
  setSidebarView: (view: SidebarView) => void;
  setShowTrends: (show: boolean) => void;
  setShowGlobe: (show: boolean) => void;
  focusMapLocation: (coords: [number, number]) => void;
}

// eslint-disable-next-line react-refresh/only-export-components
export const DEFAULT_FILTERS: FilterState = {
  kev: true,
  maliciousIp: true,
  phishing: true,
  breach: true,
};

const ThreatContext = createContext<ThreatContextValue | null>(null);

export const ThreatProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [events, setEvents] = useState<ThreatEvent[]>([]);
  const [cves, setCves] = useState<CveRecord[]>([]);
  const [kev, setKev] = useState<KevEntry[]>([]);
  const [kevAll, setKevAll] = useState<KevEntry[]>([]);
  const [epss, setEpss] = useState<Record<string, EpssScore>>({});
  const [iocs, setIocs] = useState<IocIndicator[]>([]);
  const [breaches, setBreaches] = useState<BreachRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [feedStatus, setFeedStatus] = useState<FeedStatusMap>({});

  const [searchParams, setSearchParams] = useSearchParams();

  const [selectedEvent, setSelectedEvent] = useState<ThreatEvent | null>(null);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);

  const [notifications, setNotifications] = useState<ThreatNotification[]>([]);
  const [settings, setSettings] = useState<UserSettings>(loadSettings);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [sidebarView, setSidebarView] = useState<SidebarView>('list');
  const [showTrends, setShowTrends] = useState(false);
  const [showGlobe, setShowGlobe] = useState(false);
  const [mapFocusCoords, setMapFocusCoords] = useState<[number, number] | null>(null);

  const previousEventIds = useRef<Set<string>>(new Set());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Notification audio
  useEffect(() => {
    const audio = new Audio(NOTIFICATION_SOUND);
    audio.preload = 'auto';
    audioRef.current = audio;
    return () => {
      audio.pause();
      audioRef.current = null;
    };
  }, []);

  // Single in-flight refresh: overlapping calls (interval + manual click)
  // share one request so stale results can't overwrite newer ones.
  const inflightRef = useRef<Promise<void> | null>(null);

  const doRefresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchThreatFeeds();
      const anyFeedFailed = Object.values(result.feedStatus).some(st => st === 'error');

      // New-event detection for notifications
      const s = settingsRef.current;
      if (s.notificationsEnabled && previousEventIds.current.size > 0) {
        const minIdx = severityIndex(s.minSeverityNotification);
        const significantNew = result.events.filter(
          e => !previousEventIds.current.has(e.id) && severityIndex(e.severity) >= minIdx
        );

        if (significantNew.length > 0) {
          const fresh: ThreatNotification[] = significantNew.map(event => ({
            id: `notif-${event.id}-${Date.now()}`,
            event,
            timestamp: new Date(),
            read: false,
          }));
          setNotifications(prev => [...fresh, ...prev].slice(0, 50));

          if (s.soundEnabled && audioRef.current) {
            audioRef.current.play().catch(() => {});
          }
        }
      }
      // If a feed failed, its events are missing from this snapshot. Keep the
      // previously-seen IDs so they aren't announced as "new" on recovery.
      const currentIds = result.events.map(e => e.id);
      previousEventIds.current = anyFeedFailed
        ? new Set([...previousEventIds.current, ...currentIds])
        : new Set(currentIds);

      setEvents(result.events);
      setCves(result.cves);
      setKev(result.kev);
      setKevAll(result.kevAll);
      setIocs(result.iocs);
      setBreaches(result.breaches);
      setFeedStatus(result.feedStatus);
      setLastUpdated(new Date());

      // EPSS is enrichment, not a feed: load it after the dashboard is up and
      // never let it fail the refresh.
      void fetchEpss([...result.kev.map(k => k.cveID), ...result.cves.map(c => c.id)])
        .then(scores => {
          setEpss(prev => ({ ...prev, ...scores }));
          // Keep a day of history so the Priority page can show EPSS movers
          try {
            const h = rollEpssHistory(parseEpssHistory(localStorage.getItem(EPSS_HISTORY_KEY)), scores);
            localStorage.setItem(EPSS_HISTORY_KEY, JSON.stringify(h));
          } catch {
            /* storage unavailable */
          }
        })
        .catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch threat feeds');
    } finally {
      setLoading(false);
    }
  }, []);

  const refresh = useCallback((): Promise<void> => {
    if (inflightRef.current) return inflightRef.current;
    const p = doRefresh().finally(() => {
      inflightRef.current = null;
    });
    inflightRef.current = p;
    return p;
  }, [doRefresh]);

  // Initial fetch — runs once, independent of refresh settings so changing
  // the interval doesn't trigger a redundant immediate refetch.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Auto-refresh loop
  useEffect(() => {
    if (!settings.autoRefresh) return;
    const interval = setInterval(() => void refresh(), settings.refreshInterval * 1000);
    return () => clearInterval(interval);
  }, [refresh, settings.autoRefresh, settings.refreshInterval]);

  // Persist settings across reloads
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* storage unavailable */
    }
  }, [settings]);

  // Deep link: ?event=<id> selects that event once events have loaded.
  // Resolved during render (React's "adjust state on change" pattern) rather
  // than in an effect, so selection doesn't cost an extra cascading render.
  const [pendingDeepLink, setPendingDeepLink] = useState<string | null>(() => searchParams.get('event'));
  const [deepLinkResolved, setDeepLinkResolved] = useState(false);
  if (pendingDeepLink && events.length > 0) {
    const match = events.find(e => e.id === pendingDeepLink);
    if (match) {
      setSelectedEvent(match);
      setPendingDeepLink(null);
      setDeepLinkResolved(true);
    }
  }
  // Strip the param so a manual refresh doesn't re-trigger
  useEffect(() => {
    if (!deepLinkResolved || !searchParams.has('event')) return;
    const next = new URLSearchParams(searchParams);
    next.delete('event');
    setSearchParams(next, { replace: true });
  }, [deepLinkResolved, searchParams, setSearchParams]);

  const toggleFilter = useCallback((category: ThreatCategory) => {
    setFilters(prev => ({ ...prev, [category]: !prev[category] }));
  }, []);

  const selectEvent = useCallback((event: ThreatEvent | null) => {
    setSelectedEvent(event);
    if (event) {
      setNotifications(prev =>
        prev.map(n => (n.event.id === event.id ? { ...n, read: true } : n))
      );
    }
  }, []);

  const dismissNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);

  const dismissAllNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const pushAlert = useCallback((event: ThreatEvent) => {
    setNotifications(prev => {
      if (prev.some(n => n.event.id === event.id)) return prev;
      return [{ id: `alert-${event.id}-${Date.now()}`, event, timestamp: new Date(), read: false }, ...prev].slice(0, 50);
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<UserSettings>) => {
    setSettings(prev => ({ ...prev, ...patch }));
  }, []);

  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
  }, []);

  const focusMapLocation = useCallback((coords: [number, number]) => {
    setMapFocusCoords(coords);
    if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    focusTimerRef.current = setTimeout(() => setMapFocusCoords(null), 100);
  }, []);

  const filteredEvents = useMemo(
    () => events.filter(e => filters[e.category]),
    [events, filters]
  );

  const value: ThreatContextValue = {
    events,
    cves,
    kev,
    kevAll,
    epss,
    iocs,
    breaches,
    loading,
    error,
    lastUpdated,
    feedStatus,
    selectedEvent,
    filters,
    filteredEvents,
    notifications,
    settings,
    isSettingsOpen,
    isExportOpen,
    showStats,
    sidebarView,
    showTrends,
    showGlobe,
    mapFocusCoords,
    selectEvent,
    toggleFilter,
    refresh,
    dismissNotification,
    dismissAllNotifications,
    pushAlert,
    updateSettings,
    setIsSettingsOpen,
    setIsExportOpen,
    setShowStats,
    setSidebarView,
    setShowTrends,
    setShowGlobe,
    focusMapLocation,
  };

  return <ThreatContext.Provider value={value}>{children}</ThreatContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export function useThreat(): ThreatContextValue {
  const ctx = useContext(ThreatContext);
  if (!ctx) {
    throw new Error('useThreat must be used inside <ThreatProvider>');
  }
  return ctx;
}
