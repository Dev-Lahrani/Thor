import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { Header, Footer, NotificationToast, SettingsModal, ExportModal, LoadingScreen, ShortcutsHelp, CommandPalette } from '../components';

// Heavy, rarely-opened panels: loaded on first open
const Globe3D = lazy(() => import('../components/Globe3D').then(m => ({ default: m.Globe3D })));
const ThreatTrends = lazy(() => import('../components/ThreatTrends').then(m => ({ default: m.ThreatTrends })));
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import type { ShortcutAction } from '../utils/shortcuts';
import { saveSnapshot } from '../utils/snapshot';
import { useStackAlerts } from '../hooks/useStackAlerts';
import { computePressure } from '../utils/pressure';
import { useThreat } from '../context/ThreatContext';

export const Layout: React.FC = () => {
  const {
    events,
    cves,
    kev,
    iocs,
    breaches,
    loading,
    error,
    lastUpdated,
    feedStatus,
    selectedEvent,
    filteredEvents,
    notifications,
    settings,
    isSettingsOpen,
    isExportOpen,
    showTrends,
    showGlobe,
    refresh,
    selectEvent,
    dismissNotification,
    dismissAllNotifications,
    updateSettings,
    setIsSettingsOpen,
    setIsExportOpen,
    setShowTrends,
    setShowGlobe,
  } = useThreat();

  const navigate = useNavigate();
  useStackAlerts();

  // Remember what this visit saw, for the Brief's "since your last visit".
  // Skipped when a feed failed: its ids would be missing and reappear as "new".
  useEffect(() => {
    if (!lastUpdated || Object.values(feedStatus).some(s => s === 'error')) return;
    saveSnapshot({
      at: lastUpdated.toISOString(),
      kev: kev.map(k => k.cveID),
      cves: cves.map(c => c.id),
      c2: iocs.filter(i => i.type === 'c2-ip').map(i => i.value),
      score: computePressure({ kev, cves, iocs, now: lastUpdated }).score,
    });
  }, [lastUpdated, feedStatus, kev, cves, iocs]);
  const [showHelp, setShowHelp] = useState(false);
  const [showPalette, setShowPalette] = useState(false);

  const paletteActions = useMemo(
    () => [
      { id: 'refresh', label: 'Refresh feeds', hint: 'R', run: () => void refresh() },
      { id: 'export', label: 'Export data', hint: 'CSV · JSON · STIX · Suricata · Sigma', keywords: 'download', run: () => setIsExportOpen(true) },
      { id: 'settings', label: 'Settings', hint: ',', keywords: 'preferences notifications', run: () => setIsSettingsOpen(true) },
      { id: 'globe', label: 'Open 3D globe', keywords: 'three', run: () => setShowGlobe(true) },
      { id: 'trends', label: 'Open threat trends', keywords: 'charts', run: () => setShowTrends(true) },
      { id: 'help', label: 'Keyboard shortcuts', hint: '?', run: () => setShowHelp(true) },
    ],
    [refresh, setIsExportOpen, setIsSettingsOpen, setShowGlobe, setShowTrends],
  );

  useKeyboardShortcuts((action: ShortcutAction) => {
    switch (action.type) {
      case 'navigate':
        navigate(action.to);
        break;
      case 'refresh':
        void refresh();
        break;
      case 'focus-search':
        document.querySelector<HTMLInputElement>('[data-hotkey-search]')?.focus();
        break;
      case 'export':
        setIsExportOpen(true);
        break;
      case 'settings':
        setIsSettingsOpen(true);
        break;
      case 'help':
        setShowHelp(h => !h);
        break;
      case 'palette':
        setShowPalette(p => !p);
        break;
      case 'close':
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        // Close the top-most overlay first; with none open, clear the selection
        if (showPalette) setShowPalette(false);
        else if (showHelp) setShowHelp(false);
        else if (isExportOpen) setIsExportOpen(false);
        else if (isSettingsOpen) setIsSettingsOpen(false);
        else if (showGlobe) setShowGlobe(false);
        else if (showTrends) setShowTrends(false);
        else selectEvent(null);
        break;
    }
  });

  if (loading && events.length === 0) {
    return <LoadingScreen message="Connecting to global threat feeds..." />;
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-bg overflow-hidden">
      <Header
        onRefresh={() => void refresh()}
        lastUpdated={lastUpdated}
        loading={loading}
        events={filteredEvents}
        kevCount={kev.length}
      />

      <div className="app-main flex-1 overflow-hidden">
        <Suspense
          fallback={
            <div className="h-full flex items-center justify-center font-mono text-[11px] text-dim uppercase tracking-wide">
              <span className="status-dot bg-med animate-pulse mr-2" />
              Loading view…
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </div>

      <Footer feedStatus={feedStatus} />

      <NotificationToast
        notifications={notifications}
        onDismiss={dismissNotification}
        onDismissAll={dismissAllNotifications}
        onSelectEvent={selectEvent}
        soundEnabled={settings.soundEnabled}
        onToggleSound={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={updateSettings}
      />

      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        events={filteredEvents}
        cves={cves}
        kev={kev}
        iocs={iocs}
        breaches={breaches}
        selectedEvent={selectedEvent}
      />

      <ShortcutsHelp isOpen={showHelp} onClose={() => setShowHelp(false)} />
      <CommandPalette isOpen={showPalette} onClose={() => setShowPalette(false)} actions={paletteActions} />

      <Suspense fallback={null}>
        {showTrends && (
          <ThreatTrends
            events={filteredEvents}
            isOpen={showTrends}
            onClose={() => setShowTrends(false)}
          />
        )}
        {showGlobe && (
          <Globe3D
            events={filteredEvents}
            isOpen={showGlobe}
            onClose={() => setShowGlobe(false)}
            onSelectEvent={selectEvent}
          />
        )}
      </Suspense>

      {error && (
        <div className="fixed bottom-12 left-1/2 -translate-x-1/2 z-50 glass rounded-lg p-3 border border-crit/30 animate-fade-in">
          <p className="text-xs text-crit">Feed error: {error}</p>
        </div>
      )}

      {/* Degraded-mode indicator: feeds that failed but didn't hard-error */}
      {!loading && Object.entries(feedStatus).some(([, s]) => s === 'error') && !error && (
        <div className="fixed bottom-12 left-1/2 -translate-x-1/2 z-50 glass rounded-lg px-3 py-2 border border-high/30 animate-fade-in">
          <p className="text-xs text-high">
            Some feeds unavailable:{' '}
            {Object.entries(feedStatus)
              .filter(([, s]) => s === 'error')
              .map(([id]) => id)
              .join(', ')}{' '}
            — showing cached/partial data
          </p>
        </div>
      )}
    </div>
  );
};
