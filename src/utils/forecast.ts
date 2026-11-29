import { ItemForecast, PantryItem, StockStatus } from '../types';
import { addDaysISO, diffDaysISO, getTodayISO } from './dates';

/**
 * Calculates replenishment forecast for a pantry item.
 *
 * - With 2+ purchase records (or purchase + finished records):
 *   Calculates the average interval between cycles and estimated daily consumption
 *   (sum of quantities across completed cycles / total elapsed days).
 *   Projects expected cycle duration from the latest purchased quantity.
 * - With only 1 purchase record:
 *   Uses initialEstimatedDays (default 15) as initial projection.
 */
export function calculateForecast(
  item: PantryItem,
  referenceDateISO: string = getTodayISO()
): ItemForecast {
  const sortedHistory = [...item.history].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  const purchases = sortedHistory.filter((r) => r.type === 'purchase');
  const purchaseCount = purchases.length;

  let averageIntervalDays: number | null = null;
  let dailyConsumption = 0;
  let expectedCycleDays = Math.max(1, item.initialEstimatedDays || 15);
  let isEstimatedFromSingleRecord = true;

  if (purchases.length >= 2) {
    const cycleIntervals: number[] = [];
    let totalConsumedQty = 0;
    let totalConsumedDays = 0;

    for (let i = 0; i < purchases.length - 1; i++) {
      const currentPurchase = purchases[i];
      const nextPurchase = purchases[i + 1];

      // Check if user marked "Acabou" between these two purchases
      const finishedInBetween = sortedHistory.find(
        (r) =>
          r.type === 'finished' &&
          r.date >= currentPurchase.date &&
          r.date <= nextPurchase.date
      );

      const cycleEnd = finishedInBetween
        ? finishedInBetween.date
        : nextPurchase.date;
      const elapsedForConsumption = Math.max(
        1,
        diffDaysISO(cycleEnd, currentPurchase.date)
      );
      const restockSpan = Math.max(
        1,
        diffDaysISO(nextPurchase.date, currentPurchase.date)
      );

      cycleIntervals.push(restockSpan);
      totalConsumedQty += currentPurchase.quantity;
      totalConsumedDays += elapsedForConsumption;
    }

    // Also include a trailing "finished" record after the latest purchase if present
    const latestPurchase = purchases[purchases.length - 1];
    const trailingFinished = sortedHistory.find(
      (r) => r.type === 'finished' && r.date > latestPurchase.date
    );
    if (trailingFinished) {
      const trailingDays = Math.max(
        1,
        diffDaysISO(trailingFinished.date, latestPurchase.date)
      );
      cycleIntervals.push(trailingDays);
      totalConsumedQty += latestPurchase.quantity;
      totalConsumedDays += trailingDays;
    }

    const avgInterval =
      cycleIntervals.reduce((acc, val) => acc + val, 0) / cycleIntervals.length;
    averageIntervalDays = Math.max(1, Math.round(avgInterval));
    dailyConsumption =
      totalConsumedDays > 0 ? totalConsumedQty / totalConsumedDays : 0;

    const baseQty =
      item.lastPurchaseQuantity > 0
        ? item.lastPurchaseQuantity
        : item.currentQuantity;

    if (dailyConsumption > 0 && baseQty > 0) {
      expectedCycleDays = Math.max(1, Math.round(baseQty / dailyConsumption));
    } else {
      expectedCycleDays = averageIntervalDays;
    }
    isEstimatedFromSingleRecord = false;
  } else if (purchases.length === 1) {
    const singlePurchase = purchases[0];
    const trailingFinished = sortedHistory.find(
      (r) => r.type === 'finished' && r.date > singlePurchase.date
    );

    if (trailingFinished) {
      const actualDays = Math.max(
        1,
        diffDaysISO(trailingFinished.date, singlePurchase.date)
      );
      averageIntervalDays = actualDays;
      dailyConsumption = singlePurchase.quantity / actualDays;
      expectedCycleDays = actualDays;
      isEstimatedFromSingleRecord = false;
    } else {
      expectedCycleDays = Math.max(1, item.initialEstimatedDays || 15);
      const baseQty =
        item.lastPurchaseQuantity > 0
          ? item.lastPurchaseQuantity
          : singlePurchase.quantity;
      dailyConsumption = baseQty > 0 ? baseQty / expectedCycleDays : 0;
      isEstimatedFromSingleRecord = true;
    }
  } else {
    const baseQty = item.lastPurchaseQuantity || item.currentQuantity || 1;
    dailyConsumption = baseQty / expectedCycleDays;
  }

  const daysSinceLastPurchase = Math.max(
    0,
    diffDaysISO(referenceDateISO, item.lastPurchaseDate)
  );

  const estimatedEndDate = addDaysISO(item.lastPurchaseDate, expectedCycleDays);

  let daysRemaining: number;
  let progressPercent: number;
  let status: StockStatus;

  if (item.manuallyOutOfStock || item.currentQuantity <= 0) {
    daysRemaining = 0;
    progressPercent = 0;
    status = 'critical';
  } else {
    daysRemaining = Math.max(0, expectedCycleDays - daysSinceLastPurchase);
    progressPercent = Math.min(
      100,
      Math.max(0, Math.round((daysRemaining / expectedCycleDays) * 100))
    );

    if (daysRemaining === 0) {
      status = 'critical';
    } else if (daysRemaining <= item.warningMarginDays) {
      status = 'warning';
    } else {
      status = 'ok';
    }
  }

  return {
    status,
    daysRemaining,
    expectedCycleDays,
    averageIntervalDays,
    dailyConsumption,
    estimatedEndDate,
    progressPercent,
    daysSinceLastPurchase,
    purchaseCount,
    isEstimatedFromSingleRecord,
  };
}

export function getStatusLabel(
  status: StockStatus,
  daysRemaining: number,
  manuallyOutOfStock: boolean
): string {
  if (manuallyOutOfStock) return 'Em falta';
  if (status === 'critical') return 'Acabou';
  if (status === 'warning') return 'Acabando';
  return daysRemaining > 0 ? 'Em dia' : 'Em dia';
}

export function getForecastPhrase(
  item: PantryItem,
  forecast: ItemForecast
): string {
  if (item.manuallyOutOfStock || item.currentQuantity <= 0) {
    return 'Em falta · precisa repor';
  }
  if (forecast.daysRemaining === 0) {
    return 'Previsto para acabar hoje';
  }
  if (forecast.daysRemaining === 1) {
    return 'Acaba em ~1 dia';
  }
  return `Acaba em ~${forecast.daysRemaining} dias`;
}

export function sortItemsByPriority(
  items: PantryItem[],
  referenceDateISO: string = getTodayISO()
): Array<{ item: PantryItem; forecast: ItemForecast }> {
  const statusWeight: Record<StockStatus, number> = {
    critical: 0,
    warning: 1,
    ok: 2,
  };

  return items
    .map((item) => ({
      item,
      forecast: calculateForecast(item, referenceDateISO),
    }))
    .sort((a, b) => {
      const weightDiff =
        statusWeight[a.forecast.status] - statusWeight[b.forecast.status];
      if (weightDiff !== 0) return weightDiff;

      // Manually out of stock items appear at the very top of critical
      if (a.item.manuallyOutOfStock !== b.item.manuallyOutOfStock) {
        return a.item.manuallyOutOfStock ? -1 : 1;
      }

      if (a.forecast.daysRemaining !== b.forecast.daysRemaining) {
        return a.forecast.daysRemaining - b.forecast.daysRemaining;
      }

      return a.item.name.localeCompare(b.item.name, 'pt-BR');
    });
}
