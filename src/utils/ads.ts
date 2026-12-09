export type AdPlanType = 'free' | 'premium';

export interface InterstitialTriggerContext {
  plan_type: AdPlanType;
  placement: 'receipt_scan_completed' | 'manual_receipt_completed';
  receiptSource?: 'camera' | 'url' | 'photo' | 'manual';
}

interface CapacitorAdMobPlugin {
  prepareInterstitial?: (options: { adId: string; isTesting?: boolean }) => Promise<void>;
  showInterstitial?: () => Promise<void>;
  prepareRewardVideoAd?: (options: { adId: string; isTesting?: boolean }) => Promise<void>;
  showRewardVideoAd?: () => Promise<{ type?: string; amount?: number } | void>;
}

interface RepoeWindowBridge {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      AdMob?: CapacitorAdMobPlugin;
    };
  };
  RepoeAds?: {
    prepareInterstitial?: (placement: string) => Promise<void> | void;
    showInterstitial?: (placement: string) => Promise<boolean> | boolean;
    showRewardedAd?: () => Promise<boolean> | boolean;
  };
}

const DEFAULT_ANDROID_INTERSTITIAL_TEST_ID =
  'ca-app-pub-3940256099942544/1033173712';
const DEFAULT_ANDROID_REWARDED_TEST_ID =
  'ca-app-pub-3940256099942544/5224354917';

let lastInterstitialTriggeredAt = 0;
const INTERSTITIAL_COOLDOWN_MS = 45_000;

function getWindowBridge(): RepoeWindowBridge | null {
  if (typeof window === 'undefined') return null;
  return window as unknown as RepoeWindowBridge;
}

export function getNativeAdMobPlugin(): CapacitorAdMobPlugin | null {
  const win = getWindowBridge();
  if (!win?.Capacitor?.Plugins?.AdMob) return null;
  const isNative =
    typeof win.Capacitor.isNativePlatform === 'function'
      ? win.Capacitor.isNativePlatform()
      : true;
  return isNative ? win.Capacitor.Plugins.AdMob : null;
}

/**
 * Prepares an interstitial ad ahead of time (e.g., when opening the receipt scanner).
 * Strictly no-op when plan_type !== 'free'.
 */
export async function prepareInterstitialAd(
  planType: AdPlanType
): Promise<boolean> {
  if (planType !== 'free') {
    return false;
  }

  const win = getWindowBridge();
  try {
    if (win?.RepoeAds?.prepareInterstitial) {
      await win.RepoeAds.prepareInterstitial('receipt_scan_completed');
    }

    const admob = getNativeAdMobPlugin();
    if (admob?.prepareInterstitial) {
      const adId =
        (import.meta.env.VITE_ADMOB_INTERSTITIAL_ID as string | undefined) ||
        DEFAULT_ANDROID_INTERSTITIAL_TEST_ID;
      await admob.prepareInterstitial({
        adId,
        isTesting: !import.meta.env.VITE_ADMOB_INTERSTITIAL_ID,
      });
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('repoe:interstitial-prepared', {
          detail: { plan_type: planType, timestamp: Date.now() },
        })
      );
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Trigger point fired after a receipt scan/confirmation completes.
 * Strictly blocked when plan_type === 'premium'.
 */
export async function triggerInterstitialAfterScan(
  ctx: InterstitialTriggerContext
): Promise<{ triggered: boolean; reason: string }> {
  if (ctx.plan_type !== 'free') {
    return { triggered: false, reason: 'premium_no_ads' };
  }

  const now = Date.now();
  if (now - lastInterstitialTriggeredAt < INTERSTITIAL_COOLDOWN_MS) {
    return { triggered: false, reason: 'cooldown_active' };
  }

  const win = getWindowBridge();

  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('repoe:interstitial-trigger', {
          detail: {
            plan_type: ctx.plan_type,
            placement: ctx.placement,
            receiptSource: ctx.receiptSource ?? 'unknown',
            timestamp: now,
          },
        })
      );
    }

    if (win?.RepoeAds?.showInterstitial) {
      const shown = await win.RepoeAds.showInterstitial(ctx.placement);
      if (shown) {
        lastInterstitialTriggeredAt = now;
        return { triggered: true, reason: 'custom_bridge' };
      }
    }

    const admob = getNativeAdMobPlugin();
    if (admob?.showInterstitial) {
      await admob.showInterstitial();
      lastInterstitialTriggeredAt = now;
      return { triggered: true, reason: 'capacitor_admob' };
    }

    lastInterstitialTriggeredAt = now;
    return { triggered: true, reason: 'event_dispatched' };
  } catch {
    return { triggered: false, reason: 'ad_not_ready' };
  }
}

/**
 * Attempts native rewarded ad playback if a Capacitor/bridge plugin is installed.
 * Returns 'rewarded' if native handled and granted, 'fallback_web' if web UI player should run,
 * or 'skipped_premium' when plan_type === 'premium'.
 */
export async function tryNativeRewardedAd(
  planType: AdPlanType
): Promise<'rewarded' | 'fallback_web' | 'skipped_premium' | 'cancelled'> {
  if (planType !== 'free') {
    return 'skipped_premium';
  }

  const win = getWindowBridge();
  try {
    if (win?.RepoeAds?.showRewardedAd) {
      const ok = await win.RepoeAds.showRewardedAd();
      return ok ? 'rewarded' : 'cancelled';
    }

    const admob = getNativeAdMobPlugin();
    if (admob?.prepareRewardVideoAd && admob?.showRewardVideoAd) {
      const adId =
        (import.meta.env.VITE_ADMOB_REWARDED_ID as string | undefined) ||
        DEFAULT_ANDROID_REWARDED_TEST_ID;
      await admob.prepareRewardVideoAd({
        adId,
        isTesting: !import.meta.env.VITE_ADMOB_REWARDED_ID,
      });
      await admob.showRewardVideoAd();
      return 'rewarded';
    }
  } catch {
    return 'fallback_web';
  }

  return 'fallback_web';
}
