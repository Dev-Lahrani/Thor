import React from 'react';
import { Download, Share2, X, FileJson, FileSpreadsheet, Link2, Copy, Check } from 'lucide-react';
import type { ThreatEvent, CveRecord, KevEntry, IocIndicator, BreachRecord } from '../types';
import { buildCsv } from '../utils/csv';
import { buildSuricataRules, buildStixBundle, buildSigmaRules } from '../utils/ioc';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  events: ThreatEvent[];
  cves: CveRecord[];
  kev: KevEntry[];
  iocs: IocIndicator[];
  breaches: BreachRecord[];
  selectedEvent: ThreatEvent | null;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  events,
  cves,
  kev,
  iocs,
  breaches,
  selectedEvent,
}) => {
  const [copied, setCopied] = React.useState(false);

  if (!isOpen) return null;

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportToJSON = (data: unknown, filename: string) => {
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), filename);
  };

  const exportToCSV = (rows: (string | number)[][], headers: string[], filename: string) => {
    downloadBlob(new Blob([buildCsv(headers, rows)], { type: 'text/csv' }), filename);
  };

  const exportEventsCsv = () => {
    exportToCSV(
      events.map(e => [e.id, e.title, e.category, e.severity, e.alertLevel, e.coordinates[1], e.coordinates[0], e.date, e.source, e.countryName || '', e.description]),
      ['ID', 'Title', 'Category', 'Severity', 'Alert Level', 'Latitude', 'Longitude', 'Date', 'Source', 'Country', 'Description'],
      'thor-threat-events.csv'
    );
  };

  const exportKevCsv = () => {
    exportToCSV(
      kev.map(k => [k.cveID, k.vendorProject, k.product, k.vulnerabilityName, k.dateAdded, k.dueDate, k.requiredAction, k.knownRansomwareCampaignUse]),
      ['CVE', 'Vendor', 'Product', 'Vulnerability', 'Date Added', 'Due Date', 'Required Action', 'Ransomware'],
      'thor-kev.csv'
    );
  };

  const exportIocsCsv = () => {
    exportToCSV(
      iocs.map(i => [i.type, i.value, i.threat, i.source, i.countryName || '', i.firstSeen || '', i.lastSeen || '', i.confidence]),
      ['Type', 'Value', 'Threat', 'Source', 'Country', 'First Seen', 'Last Seen', 'Confidence'],
      'thor-iocs.csv'
    );
  };

  const exportBlocklist = () => {
    const lines = iocs
      .filter(i => i.type === 'c2-ip' || i.type === 'attacker-ip')
      .map(i => `# ${i.threat} (${i.source})${i.countryName ? ` - ${i.countryName}` : ''}\n${i.value}`)
      .join('\n');
    downloadBlob(new Blob([lines], { type: 'text/plain' }), 'thor-ip-blocklist.txt');
  };

  const exportSuricata = () => {
    downloadBlob(new Blob([buildSuricataRules(iocs)], { type: 'text/plain' }), 'thor-suricata.rules');
  };

  const exportSigma = () => {
    downloadBlob(new Blob([buildSigmaRules(iocs)], { type: 'application/yaml' }), 'thor.sigma.yml');
  };

  const exportStix = () => {
    exportToJSON(buildStixBundle(iocs), 'thor-iocs.stix.json');
  };

  const shareLink = selectedEvent
    ? `${window.location.origin}/?event=${encodeURIComponent(selectedEvent.id)}`
    : '';

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/75 z-50"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md z-50 animate-scale-in">
        <div className="glass-card rounded border border-white/[0.08] shadow-2xl max-h-[85vh] overflow-y-auto">
          {/* Header */}
          <div className="flex items-center justify-between p-5 border-b border-white/[0.06]">
            <h2 className="text-lg font-bold text-white flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-surface flex items-center justify-center border border-accent/20">
                <Download className="w-4 h-4 text-accent" />
              </div>
              Export Threat Data
            </h2>
            <button
              onClick={onClose}
              className="p-2.5 hover:bg-white/[0.06] rounded transition-all duration-300 border border-transparent hover:border-white/10"
            >
              <X className="w-5 h-5 text-gray-400" />
            </button>
          </div>

          {/* Content */}
          <div className="p-5 space-y-6">
            {/* Export Options */}
            <div>
              <label className="text-[10px] font-medium text-gray-500 uppercase tracking-widest mb-3 block">Export All Data</label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => exportToJSON({ events, cves, kev, iocs, breaches, exportedAt: new Date().toISOString() }, 'thor-data.json')}
                  className="flex items-center justify-center gap-2 p-4 bg-white/[0.03] hover:bg-white/[0.06] rounded transition-all duration-300 text-white border border-white/[0.04] hover:border-accent/20 group"
                >
                  <FileJson className="w-5 h-5 text-accent group-hover:scale-110 transition-transform" />
                  <span className="text-sm font-medium">Export JSON</span>
                </button>
                <button
                  onClick={exportEventsCsv}
                  className="flex items-center justify-center gap-2 p-4 bg-white/[0.03] hover:bg-white/[0.06] rounded transition-all duration-300 text-white border border-white/[0.04] hover:border-green-500/20 group"
                >
                  <FileSpreadsheet className="w-5 h-5 text-green-400 group-hover:scale-110 transition-transform" />
                  <span className="text-sm font-medium">Export CSV</span>
                </button>
              </div>
            </div>

            {/* Export Stats */}
            <div className="p-4 bg-white/[0.02] rounded border border-white/[0.04]">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-[10px] text-gray-500 uppercase tracking-widest">Threat Events</span>
                  <div className="text-white font-mono text-lg mt-1">{events.length}</div>
                </div>
                <div>
                  <span className="text-[10px] text-gray-500 uppercase tracking-widest">IOCs</span>
                  <div className="text-white font-mono text-lg mt-1">{iocs.length}</div>
                </div>
                <div>
                  <span className="text-[10px] text-gray-500 uppercase tracking-widest">CVEs</span>
                  <div className="text-white font-mono text-lg mt-1">{cves.length}</div>
                </div>
                <div>
                  <span className="text-[10px] text-gray-500 uppercase tracking-widest">Breaches</span>
                  <div className="text-white font-mono text-lg mt-1">{breaches.length}</div>
                </div>
              </div>
            </div>

            {/* Share Selected Event */}
            {selectedEvent && (
              <div>
                <label className="text-[10px] font-medium text-gray-500 uppercase tracking-widest mb-3 flex items-center gap-2">
                  <Share2 className="w-3.5 h-3.5" />
                  Share Selected Signal
                </label>
                <div className="p-3.5 bg-white/[0.03] rounded mb-3 border border-white/[0.04]">
                  <p className="text-sm text-white truncate font-medium">
                    {selectedEvent.title}
                  </p>
                </div>
                <div className="flex gap-2">
                  <div className="flex-1 flex items-center gap-2 px-3.5 py-2.5 bg-white/[0.03] rounded border border-white/[0.06]">
                    <Link2 className="w-4 h-4 text-gray-500 flex-shrink-0" />
                    <input
                      type="text"
                      value={shareLink}
                      readOnly
                      className="flex-1 bg-transparent text-sm text-gray-300 focus:outline-none font-mono"
                    />
                  </div>
                  <button
                    onClick={() => copyToClipboard(shareLink)}
                    className="px-4 py-2.5 bg-accent-soft/40 text-accent rounded border border-accent/40 hover:border-accent/50 transition-all duration-300"
                  >
                    {copied ? <Check className="w-5 h-5" /> : <Copy className="w-5 h-5" />}
                  </button>
                </div>
              </div>
            )}

            {/* Quick Actions */}
            <div>
              <label className="stat-label mb-2 block">Catalogs & indicators</label>
              <div className="grid grid-cols-2 gap-2">
              <button onClick={() => exportToJSON(kev, 'thor-kev.json')} className="p-3 bg-surface2 hover:bg-surface rounded border border-line border-l-2 hover:border-l-accent transition-colors text-left">
                <span className="block font-mono text-[11px] uppercase tracking-wide text-ink">KEV catalog</span>
                <span className="block text-[10.5px] text-dim mt-0.5">JSON</span>
              </button>
              <button onClick={exportKevCsv} className="p-3 bg-surface2 hover:bg-surface rounded border border-line border-l-2 hover:border-l-accent transition-colors text-left">
                <span className="block font-mono text-[11px] uppercase tracking-wide text-ink">KEV catalog</span>
                <span className="block text-[10.5px] text-dim mt-0.5">CSV</span>
              </button>
              <button onClick={exportIocsCsv} className="p-3 bg-surface2 hover:bg-surface rounded border border-line border-l-2 hover:border-l-accent transition-colors text-left">
                <span className="block font-mono text-[11px] uppercase tracking-wide text-ink">IOCs</span>
                <span className="block text-[10.5px] text-dim mt-0.5">CSV</span>
              </button>
              <button onClick={exportBlocklist} className="p-3 bg-surface2 hover:bg-surface rounded border border-line border-l-2 hover:border-l-accent transition-colors text-left">
                <span className="block font-mono text-[11px] uppercase tracking-wide text-ink">IP blocklist</span>
                <span className="block text-[10.5px] text-dim mt-0.5">plain text, one per line</span>
              </button>
              </div>
            </div>

            {/* Detection-engineering formats */}
            <div>
              <label className="stat-label mb-2 block">Detection formats</label>
              <div className="grid grid-cols-2 gap-2">
              <button onClick={exportSuricata} className="p-3 bg-surface2 hover:bg-surface rounded border border-line border-l-2 hover:border-l-accent transition-colors text-left">
                <span className="block font-mono text-[11px] uppercase tracking-wide text-ink">Suricata rules</span>
                <span className="block text-[10.5px] text-dim mt-0.5">alert rules for C2 + attacker IPs</span>
              </button>
              <button onClick={exportStix} className="p-3 bg-surface2 hover:bg-surface rounded border border-line border-l-2 hover:border-l-accent transition-colors text-left">
                <span className="block font-mono text-[11px] uppercase tracking-wide text-ink">STIX 2.1 bundle</span>
                <span className="block text-[10.5px] text-dim mt-0.5">indicator objects for TIPs / MISP</span>
              </button>
              <button onClick={exportSigma} className="col-span-2 p-3 bg-surface2 hover:bg-surface rounded border border-line border-l-2 hover:border-l-accent transition-colors text-left">
                <span className="block font-mono text-[11px] uppercase tracking-wide text-ink">Sigma rules</span>
                <span className="block text-[10.5px] text-dim mt-0.5">C2 connections, attacker traffic, phishing hosts — convert to Splunk / Elastic / Sentinel with sigma-cli</span>
              </button>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="p-5 border-t border-white/[0.06] flex justify-end">
            <button
              onClick={onClose}
              className="px-5 py-2.5 bg-white/[0.03] text-gray-300 rounded hover:bg-white/[0.06] transition-all duration-300 text-sm font-medium border border-white/[0.06] hover:border-white/10"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
