import {
  Category,
  IgnoredItem,
  NfceDraftItem,
  NfceReceiptDraft,
  PantryItem,
  Unit,
} from '../types';
import { getTodayISO } from './dates';

export function normalizeProductName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOPWORDS = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'em',
  'para',
  'com',
  'tipo',
  'tradicional',
  'pct',
  'un',
  'kg',
  'ml',
  'lt',
]);

/**
 * Checks whether a receipt product matches any permanently ignored item.
 */
export function matchReceiptItemToIgnored(
  rawName: string,
  ignoredItems: IgnoredItem[]
): IgnoredItem | null {
  const normRaw = normalizeProductName(rawName);
  if (!normRaw) return null;

  const rawTokens = normRaw
    .split(' ')
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));

  for (const ignored of ignoredItems) {
    const normIgn = ignored.normalizedName || normalizeProductName(ignored.name);
    if (!normIgn) continue;
    if (normRaw === normIgn || normRaw.includes(normIgn) || normIgn.includes(normRaw)) {
      return ignored;
    }

    const ignTokens = normIgn
      .split(' ')
      .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
    if (ignTokens.length === 0) continue;

    let hits = 0;
    for (const token of ignTokens) {
      if (rawTokens.some((rt) => rt.includes(token) || token.includes(rt))) {
        hits++;
      }
    }
    if (hits / ignTokens.length >= 0.6) {
      return ignored;
    }
  }

  return null;
}

/**
 * Matches a receipt line description against existing pantry items using token overlap.
 */
export function matchReceiptItemToPantry(
  rawName: string,
  pantryItems: PantryItem[]
): PantryItem | null {
  const normRaw = normalizeProductName(rawName);
  if (!normRaw) return null;

  const rawTokens = normRaw
    .split(' ')
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));

  let bestItem: PantryItem | null = null;
  let bestScore = 0;

  for (const item of pantryItems) {
    const normItem = normalizeProductName(item.name);
    if (normRaw === normItem || normRaw.includes(normItem) || normItem.includes(normRaw)) {
      return item;
    }

    const itemTokens = normItem
      .split(' ')
      .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
    if (itemTokens.length === 0) continue;

    let hits = 0;
    for (const token of itemTokens) {
      if (rawTokens.some((rt) => rt.includes(token) || token.includes(rt))) {
        hits++;
      }
    }

    const score = hits / itemTokens.length;
    if (hits >= 1 && score > bestScore && score >= 0.4) {
      bestScore = score;
      bestItem = item;
    }
  }

  return bestItem;
}

export function inferCategoryFromName(rawName: string): Category {
  const norm = normalizeProductName(rawName);
  if (/(leite|suco|agua|refrigerante|cerveja|cafe)/.test(norm)) {
    return norm.includes('cafe') ? 'Mercearia' : 'Bebidas';
  }
  if (/(detergente|sabao|amaciante|agua sanitaria|desinfetante|esponja)/.test(norm)) {
    return 'Limpeza';
  }
  if (/(papel higienico|shampoo|sabonete|pasta|creme dental|escova)/.test(norm)) {
    return 'Higiene';
  }
  if (/(banana|maca|tomate|cebola|batata|alface|laranja|limao)/.test(norm)) {
    return 'Hortifrúti';
  }
  if (/(arroz|feijao|acucar|oleo|macarrao|sal|farinha|cafe|chocolate)/.test(norm)) {
    return 'Mercearia';
  }
  return 'Outros';
}

function classifyReceiptLine(
  rawName: string,
  fallbackCategory: Category,
  quantity: number,
  unit: Unit,
  unitPrice: number,
  pantryItems: PantryItem[],
  ignoredItems: IgnoredItem[],
  id: string
): NfceDraftItem {
  const matchedPantry = matchReceiptItemToPantry(rawName, pantryItems);
  if (matchedPantry) {
    return {
      id,
      rawName,
      matchedItemId: matchedPantry.id,
      autoIgnored: false,
      triageAction: 'restock',
      category: matchedPantry.category,
      quantity,
      unit: matchedPantry.unit,
      unitPrice,
    };
  }

  const matchedIgnored = matchReceiptItemToIgnored(rawName, ignoredItems);
  if (matchedIgnored) {
    return {
      id,
      rawName,
      matchedItemId: null,
      autoIgnored: true,
      triageAction: 'ignore',
      category: matchedIgnored.category,
      quantity,
      unit: matchedIgnored.unit,
      unitPrice,
    };
  }

  return {
    id,
    rawName,
    matchedItemId: null,
    autoIgnored: false,
    triageAction: 'casual',
    category: fallbackCategory,
    quantity,
    unit,
    unitPrice,
  };
}

interface RawParsedNfceResponse {
  success: boolean;
  marketName?: string;
  date?: string;
  accessKey?: string | null;
  message?: string;
  partial?: {
    marketName?: string | null;
    date?: string | null;
    accessKey?: string | null;
  };
  items?: Array<{
    name: string;
    quantity: number;
    unit: Unit;
    unitPrice: number;
    totalPrice: number;
  }>;
}

export async function parseNfceUrlWithFallback(
  url: string,
  pantryItems: PantryItem[],
  ignoredItems: IgnoredItem[]
): Promise<NfceReceiptDraft> {
  const todayISO = getTodayISO();

  try {
    const resp = await fetch('/api/nfce/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });

    const data = (await resp.json()) as RawParsedNfceResponse;

    if (data.success && Array.isArray(data.items) && data.items.length > 0) {
      const mappedItems: NfceDraftItem[] = data.items.map((it, idx) =>
        classifyReceiptLine(
          it.name,
          inferCategoryFromName(it.name),
          it.quantity || 1,
          it.unit || 'un',
          it.unitPrice || 0,
          pantryItems,
          ignoredItems,
          `nfce-line-${idx}-${Date.now()}`
        )
      );

      return {
        marketName: data.marketName || 'Supermercado (NFC-e)',
        date: data.date || todayISO,
        accessKey: data.accessKey || null,
        sourceNote: 'Itens extraídos e classificados automaticamente. Confira antes de confirmar.',
        items: mappedItems,
      };
    }

    return {
      marketName: data.partial?.marketName || 'Supermercado',
      date: data.partial?.date || todayISO,
      accessKey: data.partial?.accessKey || null,
      sourceNote:
        data.message ||
        'Não foi possível ler os itens automaticamente do portal estadual. Adicione os itens ou use a simulação.',
      items: [],
    };
  } catch {
    return {
      marketName: 'Supermercado',
      date: todayISO,
      accessKey: null,
      sourceNote:
        'Não foi possível consultar a URL da nota agora. Você pode conferir os itens manualmente ou simular um cupom realista.',
      items: [],
    };
  }
}

/**
 * Generates a realistic Brazilian NFC-e draft containing both recognized
 * pantry items and out-of-routine items to demonstrate triage immediately.
 */
export function buildSimulatedReceiptDraft(
  pantryItems: PantryItem[],
  ignoredItems: IgnoredItem[]
): NfceReceiptDraft {
  const todayISO = getTodayISO();

  const sampleLines: Array<{
    rawName: string;
    quantity: number;
    unit: Unit;
    unitPrice: number;
    category: Category;
  }> = [
    {
      rawName: 'LEITE INTEGRAL UHT 1L',
      quantity: 6,
      unit: 'L',
      unitPrice: 4.59,
      category: 'Bebidas',
    },
    {
      rawName: 'CAFE TORRADO MOIDO 500G',
      quantity: 1,
      unit: 'pct',
      unitPrice: 17.9,
      category: 'Mercearia',
    },
    {
      rawName: 'PAPEL HIGIENICO FOLHA DUPLA 12UN',
      quantity: 1,
      unit: 'pct',
      unitPrice: 18.5,
      category: 'Higiene',
    },
    {
      rawName: 'DETERGENTE LIQUIDO NEUTRO 500ML',
      quantity: 2,
      unit: 'un',
      unitPrice: 2.39,
      category: 'Limpeza',
    },
    {
      rawName: 'FEIJAO CARIOCA TIPO 1 1KG',
      quantity: 2,
      unit: 'kg',
      unitPrice: 6.79,
      category: 'Mercearia',
    },
    {
      rawName: 'CHOCOLATE AO LEITE BARRA 90G',
      quantity: 2,
      unit: 'un',
      unitPrice: 6.49,
      category: 'Mercearia',
    },
    {
      rawName: 'PILHA ALCALINA AA CARTELA 4UN',
      quantity: 1,
      unit: 'pct',
      unitPrice: 19.9,
      category: 'Outros',
    },
  ];

  const items: NfceDraftItem[] = sampleLines.map((line, index) =>
    classifyReceiptLine(
      line.rawName,
      line.category,
      line.quantity,
      line.unit,
      line.unitPrice,
      pantryItems,
      ignoredItems,
      `sim-nfce-${index}-${Date.now()}`
    )
  );

  return {
    marketName: 'Atacadão Central',
    date: todayISO,
    accessKey: '35261112345678000190650010000482911482910001',
    sourceNote:
      'Cupom simulado com itens da despensa + itens novos fora da rotina para triagem.',
    items,
  };
}
