import { PantryItem, PriceRecord } from '../types';

export function formatCurrencyBR(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export interface MarketPricePoint {
  marketName: string;
  unitPrice: number;
  date: string;
}

/**
 * Returns the latest recorded unit price per market for a given item.
 */
export function getLatestPricesByMarket(
  itemId: string,
  priceRecords: PriceRecord[]
): MarketPricePoint[] {
  const byMarket = new Map<string, MarketPricePoint>();
  const sorted = [...priceRecords]
    .filter((r) => r.itemId === itemId && r.unitPrice > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  for (const rec of sorted) {
    const cleanMarket = rec.marketName.trim();
    if (!cleanMarket) continue;
    byMarket.set(cleanMarket, {
      marketName: cleanMarket,
      unitPrice: rec.unitPrice,
      date: rec.date,
    });
  }

  return Array.from(byMarket.values()).sort(
    (a, b) => a.unitPrice - b.unitPrice
  );
}

export interface ItemSavingsDetail {
  item: PantryItem;
  quantity: number;
  cheapestMarket: string;
  cheapestUnitPrice: number;
  highestMarket: string;
  highestUnitPrice: number;
  totalSaving: number;
  markets: MarketPricePoint[];
}

export interface MarketComparisonSummary {
  bestMarket: string;
  comparedMarket: string;
  estimatedSavings: number;
  coveredItemsCount: number;
  bestMarketTotal: number;
  comparedMarketTotal: number;
  itemDetails: ItemSavingsDetail[];
  allMarkets: Array<{
    marketName: string;
    coveredItems: number;
    estimatedTotal: number;
  }>;
}

/**
 * Analyzes current shopping list items against recorded market prices
 * to suggest the most economical market and show item-by-item breakdown.
 */
export function analyzeShoppingListSavings(
  targetItems: Array<{ item: PantryItem; quantity: number }>,
  priceRecords: PriceRecord[]
): MarketComparisonSummary | null {
  if (targetItems.length === 0 || priceRecords.length === 0) return null;

  const itemDetails: ItemSavingsDetail[] = [];
  const marketNames = new Set<string>();

  for (const { item, quantity } of targetItems) {
    const markets = getLatestPricesByMarket(item.id, priceRecords);
    markets.forEach((m) => marketNames.add(m.marketName));

    if (markets.length >= 2) {
      const cheapest = markets[0];
      const highest = markets[markets.length - 1];
      const totalSaving =
        Math.round((highest.unitPrice - cheapest.unitPrice) * quantity * 100) /
        100;

      if (totalSaving > 0) {
        itemDetails.push({
          item,
          quantity,
          cheapestMarket: cheapest.marketName,
          cheapestUnitPrice: cheapest.unitPrice,
          highestMarket: highest.marketName,
          highestUnitPrice: highest.unitPrice,
          totalSaving,
          markets,
        });
      }
    }
  }

  if (marketNames.size < 2) return null;

  // Compare total basket across markets that share overlapping priced items
  const marketCandidates = Array.from(marketNames);
  let bestPair: {
    bestMarket: string;
    comparedMarket: string;
    bestTotal: number;
    comparedTotal: number;
    overlapCount: number;
  } | null = null;

  for (let i = 0; i < marketCandidates.length; i++) {
    for (let j = i + 1; j < marketCandidates.length; j++) {
      const mA = marketCandidates[i];
      const mB = marketCandidates[j];
      let totalA = 0;
      let totalB = 0;
      let overlap = 0;

      for (const { item, quantity } of targetItems) {
        const prices = getLatestPricesByMarket(item.id, priceRecords);
        const pA = prices.find((p) => p.marketName === mA);
        const pB = prices.find((p) => p.marketName === mB);
        if (pA && pB) {
          totalA += pA.unitPrice * quantity;
          totalB += pB.unitPrice * quantity;
          overlap++;
        }
      }

      if (overlap >= 2) {
        const bestIsA = totalA <= totalB;
        const savings = Math.abs(totalA - totalB);
        if (
          !bestPair ||
          overlap > bestPair.overlapCount ||
          (overlap === bestPair.overlapCount &&
            savings > Math.abs(bestPair.comparedTotal - bestPair.bestTotal))
        ) {
          bestPair = {
            bestMarket: bestIsA ? mA : mB,
            comparedMarket: bestIsA ? mB : mA,
            bestTotal: Math.round((bestIsA ? totalA : totalB) * 100) / 100,
            comparedTotal: Math.round((bestIsA ? totalB : totalA) * 100) / 100,
            overlapCount: overlap,
          };
        }
      }
    }
  }

  const allMarkets = marketCandidates
    .map((marketName) => {
      let coveredItems = 0;
      let estimatedTotal = 0;
      for (const { item, quantity } of targetItems) {
        const prices = getLatestPricesByMarket(item.id, priceRecords);
        const match = prices.find((p) => p.marketName === marketName);
        if (match) {
          coveredItems++;
          estimatedTotal += match.unitPrice * quantity;
        }
      }
      return {
        marketName,
        coveredItems,
        estimatedTotal: Math.round(estimatedTotal * 100) / 100,
      };
    })
    .filter((m) => m.coveredItems > 0)
    .sort((a, b) => b.coveredItems - a.coveredItems || a.estimatedTotal - b.estimatedTotal);

  if (!bestPair && itemDetails.length === 0) return null;

  const fallbackBest = itemDetails[0]?.cheapestMarket ?? allMarkets[0]?.marketName ?? '';
  const fallbackCompared = itemDetails[0]?.highestMarket ?? allMarkets[1]?.marketName ?? '';

  return {
    bestMarket: bestPair?.bestMarket ?? fallbackBest,
    comparedMarket: bestPair?.comparedMarket ?? fallbackCompared,
    estimatedSavings: bestPair
      ? Math.round((bestPair.comparedTotal - bestPair.bestTotal) * 100) / 100
      : Math.round(
          itemDetails.reduce((acc, d) => acc + d.totalSaving, 0) * 100
        ) / 100,
    coveredItemsCount: bestPair?.overlapCount ?? itemDetails.length,
    bestMarketTotal: bestPair?.bestTotal ?? 0,
    comparedMarketTotal: bestPair?.comparedTotal ?? 0,
    itemDetails: itemDetails.sort((a, b) => b.totalSaving - a.totalSaving),
    allMarkets,
  };
}
