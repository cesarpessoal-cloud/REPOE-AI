import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

interface SharedPWAState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
}

const listeners = new Set<() => void>();

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

const sharedState: SharedPWAState = {
  deferredPrompt: null,
  isInstalled: detectStandalone(),
};

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedState.deferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    sharedState.isInstalled = true;
    sharedState.deferredPrompt = null;
    notifyListeners();
  });

  const mediaQuery = window.matchMedia('(display-mode: standalone)');
  const handleDisplayModeChange = (e: MediaQueryListEvent) => {
    sharedState.isInstalled = e.matches || detectStandalone();
    if (sharedState.isInstalled) {
      sharedState.deferredPrompt = null;
    }
    notifyListeners();
  };
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', handleDisplayModeChange);
  }
}

export function usePWAInstall() {
  const [, setTick] = useState(0);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);

  useEffect(() => {
    const sync = () => setTick((t) => t + 1);
    listeners.add(sync);

    sharedState.isInstalled = detectStandalone();

    const ua = window.navigator.userAgent.toLowerCase();
    const isTouchMac =
      /macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
    setIsIOS(/iphone|ipad|ipod/.test(ua) || isTouchMac);
    setIsAndroid(/android/.test(ua));

    return () => {
      listeners.delete(sync);
    };
  }, []);

  const install = useCallback(async (): Promise<InstallOutcome> => {
    const promptEvent = sharedState.deferredPrompt;
    if (!promptEvent) {
      return 'unavailable';
    }

    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      sharedState.deferredPrompt = null;

      if (outcome === 'accepted') {
        sharedState.isInstalled = true;
        notifyListeners();
        return 'accepted';
      }

      notifyListeners();
      return 'dismissed';
    } catch {
      sharedState.deferredPrompt = null;
      notifyListeners();
      return 'unavailable';
    }
  }, []);

  return {
    isInstallable: Boolean(sharedState.deferredPrompt),
    isInstalled: sharedState.isInstalled,
    isIOS,
    isAndroid,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
