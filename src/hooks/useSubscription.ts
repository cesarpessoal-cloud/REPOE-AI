import { useCallback, useEffect, useState } from 'react';
import {
  AdPlanType,
  InterstitialTriggerContext,
  prepareInterstitialAd,
  triggerInterstitialAfterScan,
  tryNativeRewardedAd,
} from '../utils/ads';

export type PlanType = AdPlanType;
export type PremiumBillingCycle = 'monthly' | 'annual';
export type PremiumTriggerReason =
  | 'general'
  | 'multi_house'
  | 'shared_sync'
  | 'ai_scan_limit'
  | 'remove_ads';

export const FREE_HOUSEHOLD_LIMIT = 1;
export const FREE_MONTHLY_AI_SCAN_LIMIT = 5;

export const PREMIUM_PRICING = {
  monthly: {
    price: 9.9,
    label: 'R$ 9,90/mês',
    title: 'Mensal',
  },
  annual: {
    price: 89.9,
    label: 'R$ 89,90/ano',
    monthlyEquivalentLabel: 'R$ 7,49/mês',
    discountPercent: 24,
    title: 'Anual',
  },
} as const;

const SUBSCRIPTION_STORAGE_KEY = 'repoe_subscription_v1';
const LEGACY_PREMIUM_STORAGE_KEY = 'repoe_premium_selection_v1';
const AI_SCAN_USAGE_STORAGE_KEY = 'repoe_ai_scan_usage_v1';

interface StoredSubscription {
  plan_type: PlanType;
  billingCycle: PremiumBillingCycle | null;
  activatedAt: string | null;
}

interface StoredAiScanUsage {
  monthKey: string;
  usedCount: number;
  bonusCount: number;
}

function getCurrentMonthKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function readStoredSubscription(): StoredSubscription {
  try {
    const raw = localStorage.getItem(SUBSCRIPTION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredSubscription>;
      if (parsed.plan_type === 'premium') {
        return {
          plan_type: 'premium',
          billingCycle:
            parsed.billingCycle === 'monthly' || parsed.billingCycle === 'annual'
              ? parsed.billingCycle
              : 'annual',
          activatedAt:
            typeof parsed.activatedAt === 'string'
              ? parsed.activatedAt
              : new Date().toISOString(),
        };
      }
      return {
        plan_type: 'free',
        billingCycle: null,
        activatedAt: null,
      };
    }

    // Backwards compatibility with earlier PremiumPlanModal storage key
    const legacyRaw = localStorage.getItem(LEGACY_PREMIUM_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as {
        cycle?: PremiumBillingCycle;
        activatedAt?: string;
      };
      if (
        (legacy.cycle === 'monthly' || legacy.cycle === 'annual') &&
        typeof legacy.activatedAt === 'string'
      ) {
        return {
          plan_type: 'premium',
          billingCycle: legacy.cycle,
          activatedAt: legacy.activatedAt,
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return {
    plan_type: 'free',
    billingCycle: null,
    activatedAt: null,
  };
}

function writeStoredSubscription(sub: StoredSubscription): void {
  try {
    localStorage.setItem(SUBSCRIPTION_STORAGE_KEY, JSON.stringify(sub));
    if (sub.plan_type === 'premium' && sub.billingCycle) {
      localStorage.setItem(
        LEGACY_PREMIUM_STORAGE_KEY,
        JSON.stringify({
          cycle: sub.billingCycle,
          activatedAt: sub.activatedAt || new Date().toISOString(),
        })
      );
    } else {
      localStorage.removeItem(LEGACY_PREMIUM_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function readStoredAiUsage(): StoredAiScanUsage {
  const currentMonth = getCurrentMonthKey();
  try {
    const raw = localStorage.getItem(AI_SCAN_USAGE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredAiScanUsage>;
      if (parsed.monthKey === currentMonth) {
        return {
          monthKey: currentMonth,
          usedCount:
            typeof parsed.usedCount === 'number' && parsed.usedCount >= 0
              ? Math.floor(parsed.usedCount)
              : 0,
          bonusCount:
            typeof parsed.bonusCount === 'number' && parsed.bonusCount >= 0
              ? Math.floor(parsed.bonusCount)
              : 0,
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return {
    monthKey: currentMonth,
    usedCount: 0,
    bonusCount: 0,
  };
}

function writeStoredAiUsage(usage: StoredAiScanUsage): void {
  try {
    localStorage.setItem(AI_SCAN_USAGE_STORAGE_KEY, JSON.stringify(usage));
  } catch {
    // Ignore storage quota errors
  }
}

interface SubscriptionSnapshot {
  subscription: StoredSubscription;
  aiUsage: StoredAiScanUsage;
}

let currentSnapshot: SubscriptionSnapshot = {
  subscription: readStoredSubscription(),
  aiUsage: readStoredAiUsage(),
};

const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function setSnapshot(next: SubscriptionSnapshot): void {
  currentSnapshot = next;
  writeStoredSubscription(next.subscription);
  writeStoredAiUsage(next.aiUsage);
  notifyListeners();
}

function ensureCurrentMonthUsage(usage: StoredAiScanUsage): StoredAiScanUsage {
  const currentMonth = getCurrentMonthKey();
  if (usage.monthKey !== currentMonth) {
    return {
      monthKey: currentMonth,
      usedCount: 0,
      bonusCount: 0,
    };
  }
  return usage;
}

export function useSubscription() {
  const [snapshot, setLocalSnapshot] = useState<SubscriptionSnapshot>(() => {
    const freshUsage = ensureCurrentMonthUsage(currentSnapshot.aiUsage);
    if (freshUsage !== currentSnapshot.aiUsage) {
      currentSnapshot = { ...currentSnapshot, aiUsage: freshUsage };
      writeStoredAiUsage(freshUsage);
    }
    return currentSnapshot;
  });

  useEffect(() => {
    const handleChange = () => {
      setLocalSnapshot(currentSnapshot);
    };
    listeners.add(handleChange);

    const handleStorage = (e: StorageEvent) => {
      if (
        e.key === SUBSCRIPTION_STORAGE_KEY ||
        e.key === LEGACY_PREMIUM_STORAGE_KEY ||
        e.key === AI_SCAN_USAGE_STORAGE_KEY
      ) {
        currentSnapshot = {
          subscription: readStoredSubscription(),
          aiUsage: readStoredAiUsage(),
        };
        setLocalSnapshot(currentSnapshot);
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      listeners.delete(handleChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const plan_type: PlanType = snapshot.subscription.plan_type;
  const isPremium = plan_type === 'premium';
  const billingCycle = snapshot.subscription.billingCycle;
  const activatedAt = snapshot.subscription.activatedAt;

  const usage = ensureCurrentMonthUsage(snapshot.aiUsage);
  const aiScansUsedThisMonth = usage.usedCount;
  const aiBonusScansThisMonth = usage.bonusCount;
  const totalFreeAllowance = FREE_MONTHLY_AI_SCAN_LIMIT + aiBonusScansThisMonth;
  const aiScansRemaining = isPremium
    ? Number.POSITIVE_INFINITY
    : Math.max(0, totalFreeAllowance - aiScansUsedThisMonth);

  const maxHouseholds = isPremium
    ? Number.POSITIVE_INFINITY
    : FREE_HOUSEHOLD_LIMIT;
  const canUseAiPhotoScan = isPremium || aiScansRemaining > 0;
  const shouldShowAds = plan_type === 'free';

  const canCreateOrJoinAnotherHousehold = useCallback(
    (currentHouseholdCount: number) => {
      if (isPremium) return true;
      return currentHouseholdCount < FREE_HOUSEHOLD_LIMIT;
    },
    [isPremium]
  );

  const activatePremium = useCallback((cycle: PremiumBillingCycle) => {
    const nextSub: StoredSubscription = {
      plan_type: 'premium',
      billingCycle: cycle,
      activatedAt: new Date().toISOString(),
    };
    setSnapshot({
      subscription: nextSub,
      aiUsage: ensureCurrentMonthUsage(currentSnapshot.aiUsage),
    });
  }, []);

  const downgradeToFree = useCallback(() => {
    const nextSub: StoredSubscription = {
      plan_type: 'free',
      billingCycle: null,
      activatedAt: null,
    };
    setSnapshot({
      subscription: nextSub,
      aiUsage: ensureCurrentMonthUsage(currentSnapshot.aiUsage),
    });
  }, []);

  const consumeAiPhotoScan = useCallback((): boolean => {
    const activeSub = currentSnapshot.subscription;
    if (activeSub.plan_type === 'premium') {
      return true;
    }

    const activeUsage = ensureCurrentMonthUsage(currentSnapshot.aiUsage);
    const remaining =
      FREE_MONTHLY_AI_SCAN_LIMIT + activeUsage.bonusCount - activeUsage.usedCount;
    if (remaining <= 0) {
      return false;
    }

    setSnapshot({
      subscription: activeSub,
      aiUsage: {
        ...activeUsage,
        usedCount: activeUsage.usedCount + 1,
      },
    });
    return true;
  }, []);

  const grantRewardedAiScan = useCallback(() => {
    if (currentSnapshot.subscription.plan_type === 'premium') return;
    const activeUsage = ensureCurrentMonthUsage(currentSnapshot.aiUsage);
    setSnapshot({
      subscription: currentSnapshot.subscription,
      aiUsage: {
        ...activeUsage,
        bonusCount: activeUsage.bonusCount + 1,
      },
    });
  }, []);

  const prepareScannerInterstitial = useCallback(async () => {
    return prepareInterstitialAd(currentSnapshot.subscription.plan_type);
  }, []);

  const triggerPostScanInterstitial = useCallback(
    async (
      placement: InterstitialTriggerContext['placement'],
      receiptSource?: InterstitialTriggerContext['receiptSource']
    ) => {
      return triggerInterstitialAfterScan({
        plan_type: currentSnapshot.subscription.plan_type,
        placement,
        receiptSource,
      });
    },
    []
  );

  const tryStartNativeRewardedAd = useCallback(async () => {
    return tryNativeRewardedAd(currentSnapshot.subscription.plan_type);
  }, []);

  return {
    plan_type,
    isPremium,
    billingCycle,
    activatedAt,
    maxHouseholds,
    freeHouseholdLimit: FREE_HOUSEHOLD_LIMIT,
    freeMonthlyAiScanLimit: FREE_MONTHLY_AI_SCAN_LIMIT,
    aiScansUsedThisMonth,
    aiBonusScansThisMonth,
    aiScansRemaining,
    canUseAiPhotoScan,
    shouldShowAds,
    canCreateOrJoinAnotherHousehold,
    activatePremium,
    downgradeToFree,
    consumeAiPhotoScan,
    grantRewardedAiScan,
    prepareScannerInterstitial,
    triggerPostScanInterstitial,
    tryStartNativeRewardedAd,
  };
}
