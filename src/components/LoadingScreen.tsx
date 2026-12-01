import React from 'react';
import { Hammer } from 'lucide-react';

interface LoadingScreenProps {
  message?: string;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  message = 'Initializing global monitoring...',
}) => {
  return (
    <div className="fixed inset-0 bg-bg flex items-center justify-center z-50">
      <div className="w-72 border border-line bg-surface border-l-2 border-l-accent">
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-line">
          <Hammer className="w-4 h-4 text-accent" />
          <span className="font-mono font-bold text-sm text-ink tracking-wide">THOR</span>
          <span className="font-mono text-[10px] text-dim uppercase tracking-[1.6px] pl-2.5 border-l border-line2">
            Threat Intel
          </span>
        </div>
        <div className="px-4 py-4">
          <div className="h-1 bg-surface2 overflow-hidden mb-3">
            <div
              className="h-full bg-accent"
              style={{ width: '40%', animation: 'loading-bar 1.4s ease-in-out infinite' }}
            />
          </div>
          <p className="font-mono text-[11px] text-muted flex items-center gap-2">
            <span className="status-dot bg-med animate-pulse" />
            {message}
          </p>
        </div>
      </div>
      <style>{`
        @keyframes loading-bar {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(250%); }
        }
      `}</style>
    </div>
  );
};
