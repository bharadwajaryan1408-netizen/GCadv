import React, { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Install GoConnect App"
        className={`inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--blue-tint)] text-[var(--blue-text)] hover:opacity-90 font-semibold transition-opacity whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        <span>{compact ? 'Install' : 'Install App'}</span>
      </button>
    );
  }

  if (!isIOS && !isAndroid) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        title={isIOS ? 'Install GoConnect on iPhone' : 'Install GoConnect App'}
        className={`inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--blue-tint)] text-[var(--blue-text)] hover:opacity-90 font-semibold transition-opacity whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Smartphone className="w-3.5 h-3.5" />
        <span>{compact ? 'Install' : isIOS ? 'Install on iPhone' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div className="w-full max-w-sm rounded-t-2xl sm:rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:p-6 max-h-[92dvh] overflow-y-auto shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="pwa-install-guide-title"
                  className="font-display text-base font-bold text-[var(--text)]"
                >
                  {isIOS ? 'Install GoConnect on iPhone / iPad' : 'Install GoConnect on Android'}
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Launch full-screen from your home screen with no browser bar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text)] p-1 rounded-lg"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-[var(--text)]">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-[var(--blue-text)] bg-[var(--blue-tint)] rounded-md px-2 py-0.5 shrink-0">
                    1
                  </span>
                  <span>
                    Open this page in <strong>Safari</strong> and tap the{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-[var(--text)]">
                      <Share className="w-3.5 h-3.5 text-[var(--blue-text)]" /> Share
                    </span>{' '}
                    button in the toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-[var(--blue-text)] bg-[var(--blue-tint)] rounded-md px-2 py-0.5 shrink-0">
                    2
                  </span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-[var(--blue-text)] bg-[var(--blue-tint)] rounded-md px-2 py-0.5 shrink-0">
                    3
                  </span>
                  <span>
                    Tap <strong>Add</strong> to install GoConnect as a standalone iOS app.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-sm text-[var(--text)]">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-[var(--blue-text)] bg-[var(--blue-tint)] rounded-md px-2 py-0.5 shrink-0">
                    1
                  </span>
                  <span>
                    Open this page in <strong>Chrome</strong> and tap the <strong>⋮</strong> menu
                    in the top-right corner.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-bold text-[var(--blue-text)] bg-[var(--blue-tint)] rounded-md px-2 py-0.5 shrink-0">
                    2
                  </span>
                  <span>
                    Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-[var(--on-blue)] bg-[var(--blue-fill)] hover:opacity-90 rounded-lg transition-opacity"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-4 left-4 z-50 flex items-center gap-2 max-w-[calc(100vw-2rem)] rounded-lg bg-[var(--amber-tint)] border border-[var(--amber)] px-3 py-2 text-xs font-semibold text-[var(--amber)] shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Cached interface active</span>
    </div>
  );
};
