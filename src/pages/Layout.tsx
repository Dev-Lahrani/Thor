import React, { useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { Header, Footer, NotificationToast, SettingsModal, ExportModal, ThreatTrends, Globe3D, LoadingScreen, ShortcutsHelp } from '../components';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import type { ShortcutAction } from '../utils/shortcuts';
import { saveSnapshot } from '../utils/snapshot';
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
    filters,
    filteredEvents,
    notifications,
    settings,
    isSettingsOpen,
    isExportOpen,
    showTrends,
    showGlobe,
    toggleFilter,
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
      case 'close':
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        // Close the top-most overlay first; with none open, clear the selection
        if (showHelp) setShowHelp(false);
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
        filters={filters}
        onFilterChange={toggleFilter}
        onRefresh={() => void refresh()}
        lastUpdated={lastUpdated}
        loading={loading}
        events={filteredEvents}
        kevCount={kev.length}
      />

      <div className="flex-1 overflow-hidden">
        <Outlet />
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

      <ThreatTrends
        events={filteredEvents}
        isOpen={showTrends}
        onClose={() => setShowTrends(false)}
      />

      <Globe3D
        events={filteredEvents}
        isOpen={showGlobe}
        onClose={() => setShowGlobe(false)}
        onSelectEvent={selectEvent}
      />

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
