import React from 'react';
import { X } from 'lucide-react';
import { SHORTCUTS } from '../utils/shortcuts';

interface ShortcutsHelpProps {
  isOpen: boolean;
  onClose: () => void;
}

const keyLabel = (k: string) => (k === 'Escape' ? 'Esc' : k);

export const ShortcutsHelp: React.FC<ShortcutsHelpProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;
  return (
    <>
      <div className="fixed inset-0 bg-black/75 z-50" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-sm z-50 panel border-l-2 border-l-accent animate-scale-up"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <h2 className="label-mono text-[11.5px] font-semibold text-muted">Keyboard shortcuts</h2>
          <button onClick={onClose} className="text-dim hover:text-ink" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        <ul className="px-4 py-2">
          {SHORTCUTS.map(s => (
            <li key={s.label} className="flex items-center justify-between py-1.5 text-[12.5px] text-muted border-b border-line last:border-b-0">
              <span>{s.label}</span>
              <span className="flex gap-1">
                {s.keys.map(k => <kbd key={k}>{keyLabel(k)}</kbd>)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
};
