import { PantryItem } from '../types';
import { getTodayISO } from './dates';
import { sortItemsByPriority } from './forecast';

const ALERT_STORAGE_KEY = 'repoe-ai:pantry-alerts:v1';

export type NotificationStatus =
  | 'unsupported'
  | 'default'
  | 'granted'
  | 'denied';

interface AlertDigestStorage {
  date: string;
  notifiedKeys: string[];
}

export function getNotificationStatus(): NotificationStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as NotificationStatus;
}

export async function requestPantryNotificationPermission(): Promise<NotificationStatus> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result as NotificationStatus;
  } catch {
    return getNotificationStatus();
  }
}

function readDailyAlertStorage(todayISO: string): AlertDigestStorage {
  try {
    const raw = localStorage.getItem(ALERT_STORAGE_KEY);
    if (!raw) return { date: todayISO, notifiedKeys: [] };
    const parsed = JSON.parse(raw) as Partial<AlertDigestStorage>;
    if (parsed.date === todayISO && Array.isArray(parsed.notifiedKeys)) {
      return {
        date: todayISO,
        notifiedKeys: parsed.notifiedKeys.filter(
          (k): k is string => typeof k === 'string'
        ),
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return { date: todayISO, notifiedKeys: [] };
}

function writeDailyAlertStorage(data: AlertDigestStorage): void {
  try {
    localStorage.setItem(ALERT_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage write errors
  }
}

export async function showLocalNotification(
  title: string,
  body: string,
  tag = 'repoe-ai-despensa-alerta'
): Promise<boolean> {
  if (getNotificationStatus() !== 'granted') return false;

  const options: NotificationOptions & { renotify?: boolean } = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    lang: 'pt-BR',
  };

  if ('serviceWorker' in navigator) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    } catch {
      // Fallback to window.Notification below
    }
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

export interface PantryAlertResult {
  notified: boolean;
  criticalCount: number;
  warningCount: number;
  message?: string;
}

export async function notifyUrgentPantryItems(
  items: PantryItem[],
  options?: { force?: boolean; todayISO?: string }
): Promise<PantryAlertResult> {
  const status = getNotificationStatus();
  if (status !== 'granted') {
    return { notified: false, criticalCount: 0, warningCount: 0 };
  }

  const todayISO = options?.todayISO || getTodayISO();
  const prioritized = sortItemsByPriority(items, todayISO);
  const critical = prioritized.filter((e) => e.forecast.status === 'critical');
  const warning = prioritized.filter((e) => e.forecast.status === 'warning');
  const urgent = [...critical, ...warning];

  if (urgent.length === 0) {
    if (options?.force) {
      const sent = await showLocalNotification(
        'Alertas da Despensa ativados',
        'Tudo em dia no momento. Você será avisado assim que algum item estiver acabando ou em falta.'
      );
      return {
        notified: sent,
        criticalCount: 0,
        warningCount: 0,
      };
    }
    return { notified: false, criticalCount: 0, warningCount: 0 };
  }

  const stored = readDailyAlertStorage(todayISO);
  const alreadySet = new Set(stored.notifiedKeys);
  const urgentKeys = urgent.map(
    (entry) => `${entry.item.id}:${entry.forecast.status}`
  );
  const hasNewUrgentToday = urgentKeys.some((key) => !alreadySet.has(key));

  if (!options?.force && !hasNewUrgentToday) {
    return {
      notified: false,
      criticalCount: critical.length,
      warningCount: warning.length,
    };
  }

  const formatNames = (list: typeof urgent, max = 3) => {
    const names = list.slice(0, max).map((e) => e.item.name);
    const extra = list.length - names.length;
    return extra > 0 ? `${names.join(', ')} (+${extra})` : names.join(', ');
  };

  let title = 'Repõe Aí · Alerta da Despensa';
  if (critical.length > 0 && warning.length === 0) {
    title = `Repõe Aí · ${critical.length} ${
      critical.length === 1 ? 'item em falta' : 'itens em falta'
    }`;
  } else if (warning.length > 0 && critical.length === 0) {
    title = `Repõe Aí · ${warning.length} ${
      warning.length === 1 ? 'item acabando' : 'itens acabando'
    }`;
  } else {
    title = `Repõe Aí · ${urgent.length} itens para repor`;
  }

  const bodyParts: string[] = [];
  if (critical.length > 0) {
    bodyParts.push(`Em falta: ${formatNames(critical)}`);
  }
  if (warning.length > 0) {
    bodyParts.push(`Acabando: ${formatNames(warning)}`);
  }
  const body = bodyParts.join(' · ');

  const sent = await showLocalNotification(title, body);
  if (sent) {
    const mergedKeys = Array.from(new Set([...stored.notifiedKeys, ...urgentKeys]));
    writeDailyAlertStorage({
      date: todayISO,
      notifiedKeys: mergedKeys,
    });
  }

  return {
    notified: sent,
    criticalCount: critical.length,
    warningCount: warning.length,
    message: body,
  };
}
