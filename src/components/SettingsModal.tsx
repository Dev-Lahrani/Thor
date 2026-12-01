import React, { useRef, useState } from 'react';
import {
  X,
  Bell,
  Volume2,
  VolumeX,
  RefreshCw,
  ShieldAlert,
  HardDriveDownload,
  HardDriveUpload,
} from 'lucide-react';
import { buildWorkspace, parseWorkspace } from '../utils/workspace';
import { clearFeedCache } from '../services/api';
import type { SeverityLevel } from '../types';
import type { UserSettings } from '../context/ThreatContext';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: UserSettings;
  onUpdateSettings: (settings: Partial<UserSettings>) => void;
}

const severityOptions: Array<{ value: SeverityLevel; label: string }> = [
  { value: 'low', label: 'All Signals' },
  { value: 'medium', label: 'Medium+' },
  { value: 'high', label: 'High+' },
  { value: 'critical', label: 'Critical Only' },
];

const refreshOptions = [
  { value: 60, label: '1 minute' },
  { value: 300, label: '5 minutes' },
  { value: 900, label: '15 minutes' },
  { value: 1800, label: '30 minutes' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
}) => {
  if (!isOpen) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/75 z-50"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md z-50 animate-scale-in">
        <div className="glass-card rounded border border-white/[0.08] shadow-2xl">
          {/* Header */}
          <div className="flex items-center justify-between p-5 border-b border-white/[0.06]">
            <h2 className="text-lg font-bold text-white">Settings</h2>
            <button
              onClick={onClose}
              className="p-2.5 hover:bg-white/[0.06] rounded transition-all duration-300 border border-transparent hover:border-white/10"
            >
              <X className="w-5 h-5 text-gray-400" />
            </button>
          </div>

          {/* Content */}
          <div className="p-5 space-y-6 max-h-[60vh] overflow-y-auto">
            {/* Notifications */}
            <div>
              <label className="text-[10px] font-medium text-gray-500 uppercase tracking-widest mb-3 flex items-center gap-2">
                <Bell className="w-3.5 h-3.5" />
                Notifications
              </label>
              <div className="space-y-2">
                <div className="flex items-center justify-between p-3.5 bg-white/[0.03] rounded border border-white/[0.04]">
                  <span className="text-sm text-white">Enable Notifications</span>
                  <button
                    onClick={() => onUpdateSettings({ notificationsEnabled: !settings.notificationsEnabled })}
                    className={`w-12 h-6 rounded-full transition-all duration-300 relative ${
                      settings.notificationsEnabled ? 'bg-accent' : 'bg-gray-700'
                    }`}
                  >
                    <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-transform shadow-md ${
                      settings.notificationsEnabled ? 'left-7' : 'left-1'
                    }`} />
                  </button>
                </div>

                <div className="flex items-center justify-between p-3.5 bg-white/[0.03] rounded border border-white/[0.04]">
                  <span className="text-sm text-white flex items-center gap-2">
                    {settings.soundEnabled ? <Volume2 className="w-4 h-4 text-accent" /> : <VolumeX className="w-4 h-4 text-gray-500" />}
                    Sound
                  </span>
                  <button
                    onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
                    className={`w-12 h-6 rounded-full transition-all duration-300 relative ${
                      settings.soundEnabled ? 'bg-accent' : 'bg-gray-700'
                    }`}
                  >
                    <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-transform shadow-md ${
                      settings.soundEnabled ? 'left-7' : 'left-1'
                    }`} />
                  </button>
                </div>

                <div className="p-3.5 bg-white/[0.03] rounded border border-white/[0.04]">
                  <span className="text-sm text-white mb-2 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-crit" />
                    Minimum Severity
                  </span>
                  <select
                    value={settings.minSeverityNotification}
                    onChange={(e) => onUpdateSettings({ minSeverityNotification: e.target.value as SeverityLevel })}
                    className="w-full bg-white/[0.06] border border-white/[0.08] rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-accent/30 transition-all duration-300"
                  >
                    {severityOptions.map(({ value, label }) => (
                      <option key={value} value={value} className="bg-gray-900">
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Auto Refresh */}
            <div>
              <label className="text-[10px] font-medium text-gray-500 uppercase tracking-widest mb-3 flex items-center gap-2">
                <RefreshCw className="w-3.5 h-3.5" />
                Auto Refresh
              </label>
              <div className="space-y-2">
                <div className="flex items-center justify-between p-3.5 bg-white/[0.03] rounded border border-white/[0.04]">
                  <span className="text-sm text-white">Enable Auto Refresh</span>
                  <button
                    onClick={() => onUpdateSettings({ autoRefresh: !settings.autoRefresh })}
                    className={`w-12 h-6 rounded-full transition-all duration-300 relative ${
                      settings.autoRefresh ? 'bg-accent' : 'bg-gray-700'
                    }`}
                  >
                    <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-transform shadow-md ${
                      settings.autoRefresh ? 'left-7' : 'left-1'
                    }`} />
                  </button>
                </div>

                {settings.autoRefresh && (
                  <div className="p-3.5 bg-white/[0.03] rounded border border-white/[0.04]">
                    <span className="text-sm text-white mb-2 block">Refresh Interval</span>
                    <select
                      value={settings.refreshInterval}
                      onChange={(e) => onUpdateSettings({ refreshInterval: Number(e.target.value) })}
                      className="w-full bg-white/[0.06] border border-white/[0.08] rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:border-accent/30 transition-all duration-300"
                    >
                      {refreshOptions.map(({ value, label }) => (
                        <option key={value} value={value} className="bg-gray-900">
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Privacy: third-party relay */}
          <div className="px-5 pb-5">
            <label className="stat-label mb-2 block">Privacy</label>
            <div className="flex items-start justify-between gap-4 p-3.5 bg-surface2 rounded border border-line">
              <div className="min-w-0">
                <div className="text-sm text-ink">Use public CORS relay</div>
                <p className="text-[11px] text-dim mt-0.5 leading-snug">
                  CISA KEV and Feodo send no CORS headers. Without a same-origin proxy, Thor fetches them via r.jina.ai, which sees
                  those requests and could alter the data (it is validated, but not authenticated). Off = never use the relay; those
                  feeds then load only via a same-origin proxy or a direct fetch, and show as unavailable otherwise.
                </p>
              </div>
              <button
                role="switch"
                aria-checked={settings.allowRelay}
                aria-label="Use public CORS relay"
                onClick={() => { onUpdateSettings({ allowRelay: !settings.allowRelay }); clearFeedCache(); }}
                className={`w-12 h-6 shrink-0 rounded-full transition-colors relative ${settings.allowRelay ? 'bg-accent' : 'bg-line2'}`}
              >
                <div className={`absolute top-1 w-4 h-4 rounded-full bg-ink transition-transform ${settings.allowRelay ? 'left-7' : 'left-1'}`} />
              </button>
            </div>
          </div>

          <WorkspaceSection />

          {/* Footer */}
          <div className="p-5 border-t border-white/[0.06] flex justify-end">
            <button
              onClick={onClose}
              className="px-5 py-2.5 bg-accent-soft/40 text-accent rounded border border-accent/40 hover:border-accent/50 transition-all duration-300 text-sm font-medium shadow-lg"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </>
  );
};

/**
 * Backup / restore of the analyst's own state (stack, remediation notes,
 * settings). Restoring writes the validated keys and reloads, so every store
 * re-reads from storage.
 */
const WorkspaceSection: React.FC = () => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const exportBackup = () => {
    const file = buildWorkspace(k => {
      try { return localStorage.getItem(k); } catch { return null; }
    });
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `thor-workspace-${file.exportedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage({ ok: true, text: `Exported ${Object.keys(file.data).length} item(s)` });
  };

  const importBackup = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 4 * 1024 * 1024) return setMessage({ ok: false, text: 'File too large for a Thor backup' });
    const parsed = parseWorkspace(await f.text());
    if (!parsed.ok) return setMessage({ ok: false, text: parsed.error });
    const keys = Object.keys(parsed.file.data);
    if (!window.confirm(`Restore ${keys.length} item(s) from ${parsed.file.exportedAt.slice(0, 10) || 'backup'}? This replaces your current stack, remediation notes and settings.`)) return;
    try {
      for (const [k, v] of Object.entries(parsed.file.data)) localStorage.setItem(k, v);
    } catch {
      return setMessage({ ok: false, text: 'Browser storage is unavailable' });
    }
    window.location.reload();
  };

  return (
    <div className="px-5 pb-5">
      <label className="stat-label mb-2 block">Workspace</label>
      <p className="text-[11px] text-dim mb-3">
        Your stack, remediation notes and settings live only in this browser. Back them up or move them to another machine.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={exportBackup} className="p-3 bg-surface2 hover:bg-surface rounded border border-line border-l-2 hover:border-l-accent transition-colors text-left">
          <span className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wide text-ink"><HardDriveDownload className="w-3.5 h-3.5" /> Export backup</span>
          <span className="block text-[10.5px] text-dim mt-0.5">one .json file</span>
        </button>
        <button onClick={() => fileRef.current?.click()} className="p-3 bg-surface2 hover:bg-surface rounded border border-line border-l-2 hover:border-l-accent transition-colors text-left">
          <span className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wide text-ink"><HardDriveUpload className="w-3.5 h-3.5" /> Restore</span>
          <span className="block text-[10.5px] text-dim mt-0.5">validated before anything is written</span>
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={e => { void importBackup(e.target.files?.[0]); e.target.value = ''; }}
      />
      {message && <p className={`mt-2 font-mono text-[10.5px] ${message.ok ? 'text-ok' : 'text-crit'}`}>{message.text}</p>}
    </div>
  );
};
