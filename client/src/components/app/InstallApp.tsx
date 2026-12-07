import { useEffect, useState } from 'react';
import { Download, Share, SquarePlus, X } from 'lucide-react';

// "Install the app" card for the visitor website (a PWA): Android / desktop
// Chrome get the browser's own install prompt; iPhone shows the two taps
// (Share → Add to Home Screen). Hidden once the app is installed / opened
// as the app, and for a while after "Not now".

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // show our own button instead of the mini bar
    deferred = e as InstallPromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

const DISMISS_KEY = 'dfy-install-dismissed';
const DISMISS_DAYS = 3;

const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

function dismissedRecently() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    return Date.now() - at < DISMISS_DAYS * 86400_000;
  } catch {
    return false;
  }
}

/** Registers the service worker (production builds only). */
export function registerAppServiceWorker() {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* not https — still works as a website */ });
  });
}

export function InstallAppCard() {
  const [, rerender] = useState(0);
  const [hidden, setHidden] = useState(() => isStandalone() || dismissedRecently());
  const [iosHelp, setIosHelp] = useState(false);

  useEffect(() => {
    const l = () => rerender((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);

  const ios = typeof navigator !== 'undefined' && isIos();
  if (hidden || isStandalone() || (!deferred && !ios)) return null;

  const install = async () => {
    if (deferred) {
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      deferred = null;
      if (outcome === 'accepted') setHidden(true);
      rerender((n) => n + 1);
    } else {
      setIosHelp((v) => !v);
    }
  };
  const notNow = () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* private mode */ }
    setHidden(true);
  };

  return (
    <div className="dfy-pop relative mt-3 rounded-3xl p-[1.5px]" style={{ animationDelay: '0.5s', background: 'linear-gradient(135deg, #14b8a6, rgba(255,255,255,0.08) 50%, #0ea5e9)' }}>
      <div className="flex flex-col gap-3 rounded-[22px] p-4" style={{ background: 'rgba(6,18,36,0.86)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' }}>
        <button type="button" onClick={notNow} aria-label="Not now" className="absolute right-3 top-3 rounded-full p-1" style={{ color: '#94a3b8' }}>
          <X className="h-4 w-4" />
        </button>
        <div className="flex items-center gap-3 pr-6">
          <img src="/app/icon-192.png" alt="Destinofy AI" className="h-12 w-12 rounded-2xl shadow-lg" />
          <div className="min-w-0">
            <p className="text-[15px] font-black leading-tight">Get the VSF Destinofy app</p>
            <p className="mt-0.5 text-[12px] leading-snug" style={{ color: '#94a3b8' }}>Opens full screen from your home screen — directions with live tracking, awards and photos.</p>
          </div>
        </div>
        <button type="button" onClick={() => void install()} className="flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-extrabold" style={{ background: 'linear-gradient(90deg, #14b8a6, #0ea5e9)', color: '#04101f' }}>
          <Download className="h-4 w-4" /> Install app
        </button>
        {iosHelp && (
          <ol className="flex flex-col gap-2 rounded-2xl p-3 text-[13px]" style={{ background: 'rgba(15,23,42,0.7)', color: '#e2e8f0' }}>
            <li className="flex items-center gap-2"><span className="font-black" style={{ color: '#14b8a6' }}>1</span> Tap <Share className="h-4 w-4" style={{ color: '#60a5fa' }} /> <b>Share</b> at the bottom of Safari</li>
            <li className="flex items-center gap-2"><span className="font-black" style={{ color: '#14b8a6' }}>2</span> Choose <SquarePlus className="h-4 w-4" /> <b>Add to Home Screen</b>, then <b>Add</b></li>
          </ol>
        )}
      </div>
    </div>
  );
}
