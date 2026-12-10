import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  Category,
  IgnoredItem,
  ImportedReceiptEntry,
  NfceDraftItem,
  NfceReceiptDraft,
  PantryItem,
  Unit,
} from '../types';
import { canonicalizeCategory, inferCategoryFromName } from './categories';
import { getTodayISO } from './dates';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export { inferCategoryFromName };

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

function classifyReceiptLine(
  rawName: string,
  fallbackCategory: Category,
  quantity: number,
  unit: Unit,
  unitPrice: number,
  pantryItems: PantryItem[],
  ignoredItems: IgnoredItem[],
  id: string,
  code?: string | null
): NfceDraftItem {
  const matchedPantry = matchReceiptItemToPantry(rawName, pantryItems);
  if (matchedPantry) {
    return {
      id,
      rawName,
      code: code ?? null,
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
      code: code ?? null,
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
    code: code ?? null,
    matchedItemId: null,
    autoIgnored: false,
    triageAction: 'casual',
    category: fallbackCategory,
    quantity,
    unit,
    unitPrice,
    lineKind: 'product',
  };
}

function roundMoney(val: number): number {
  return Math.round(val * 100) / 100;
}

function formatMoneySimpleBR(val: number): string {
  return val.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function reconcileReceiptWithFeesAndTotal(params: {
  items: NfceDraftItem[];
  existingCategories?: string[];
  subtotalAmount?: number | null;
  deliveryFee?: number | null;
  serviceFee?: number | null;
  otherFees?: number | null;
  discountAmount?: number | null;
  totalAmount?: number | null;
}): {
  items: NfceDraftItem[];
  reconciliationNote: string | null;
} {
  const {
    items,
    existingCategories = [],
    deliveryFee,
    serviceFee,
    otherFees,
    discountAmount,
    totalAmount,
  } = params;

  const feeCat = canonicalizeCategory('Taxas e Frete', existingCategories);
  const discountCat = canonicalizeCategory('Descontos', existingCategories);
  const ts = Date.now();

  const normalizedItems: NfceDraftItem[] = items.map((item) => {
    const norm = normalizeProductName(item.rawName);
    if (
      /\b(frete|taxa de entrega|taxa entrega|delivery|taxa de conveniencia|taxa conveniencia|taxa de servico|taxa operacional|taxa administrativa|embalagem|gorjeta)\b/.test(
        norm
      )
    ) {
      return {
        ...item,
        matchedItemId: null,
        autoIgnored: false,
        triageAction: item.triageAction === 'ignore' ? 'ignore' : 'casual',
        category:
          item.category && item.category !== 'Outros' ? item.category : feeCat,
        lineKind: item.lineKind ?? 'fee',
      };
    }
    if (/\b(desconto|cupom|abatimento)\b/.test(norm)) {
      return {
        ...item,
        matchedItemId: null,
        autoIgnored: false,
        triageAction: item.triageAction === 'ignore' ? 'ignore' : 'casual',
        category:
          item.category && item.category !== 'Outros'
            ? item.category
            : discountCat,
        unitPrice:
          item.unitPrice > 0 ? -Math.abs(item.unitPrice) : item.unitPrice,
        lineKind: item.lineKind ?? 'discount',
      };
    }
    return {
      ...item,
      lineKind: item.lineKind ?? 'product',
    };
  });

  const hasMatchingLine = (regex: RegExp) =>
    normalizedItems.some(
      (it) =>
        it.triageAction !== 'ignore' && regex.test(normalizeProductName(it.rawName))
    );

  let extraFeeCount = 0;

  if (
    deliveryFee != null &&
    deliveryFee > 0 &&
    !hasMatchingLine(/\b(frete|entrega|delivery)\b/)
  ) {
    extraFeeCount++;
    normalizedItems.push({
      id: `fee-delivery-${ts}`,
      rawName: 'Frete / Taxa de entrega',
      matchedItemId: null,
      autoIgnored: false,
      triageAction: 'casual',
      category: feeCat,
      quantity: 1,
      unit: 'un',
      unitPrice: roundMoney(deliveryFee),
      lineKind: 'fee',
    });
  }

  if (
    serviceFee != null &&
    serviceFee > 0 &&
    !hasMatchingLine(
      /\b(conveniencia|taxa de servico|taxa operacional|embalagem|gorjeta)\b/
    )
  ) {
    extraFeeCount++;
    normalizedItems.push({
      id: `fee-service-${ts}`,
      rawName: 'Taxa de conveniência / serviço',
      matchedItemId: null,
      autoIgnored: false,
      triageAction: 'casual',
      category: feeCat,
      quantity: 1,
      unit: 'un',
      unitPrice: roundMoney(serviceFee),
      lineKind: 'fee',
    });
  }

  if (
    otherFees != null &&
    otherFees > 0 &&
    !hasMatchingLine(/\b(outras taxas|acrescimo|taxa administrativa|sacola)\b/)
  ) {
    extraFeeCount++;
    normalizedItems.push({
      id: `fee-other-${ts}`,
      rawName: 'Outras taxas do recibo',
      matchedItemId: null,
      autoIgnored: false,
      triageAction: 'casual',
      category: feeCat,
      quantity: 1,
      unit: 'un',
      unitPrice: roundMoney(otherFees),
      lineKind: 'fee',
    });
  }

  if (
    discountAmount != null &&
    discountAmount > 0 &&
    !hasMatchingLine(/\b(desconto|cupom|abatimento)\b/)
  ) {
    extraFeeCount++;
    normalizedItems.push({
      id: `fee-discount-${ts}`,
      rawName: 'Desconto aplicado no recibo',
      matchedItemId: null,
      autoIgnored: false,
      triageAction: 'casual',
      category: discountCat,
      quantity: 1,
      unit: 'un',
      unitPrice: -Math.abs(roundMoney(discountAmount)),
      lineKind: 'discount',
    });
  }

  let reconciliationNote: string | null = null;
  const activeSum = roundMoney(
    normalizedItems
      .filter((it) => it.triageAction !== 'ignore')
      .reduce((acc, it) => acc + it.quantity * it.unitPrice, 0)
  );

  if (totalAmount != null && totalAmount > 0) {
    const diff = roundMoney(totalAmount - activeSum);
    if (diff >= 0.05) {
      normalizedItems.push({
        id: `fee-diff-${ts}`,
        rawName: 'Taxas / Frete adicional do recibo',
        matchedItemId: null,
        autoIgnored: false,
        triageAction: 'casual',
        category: feeCat,
        quantity: 1,
        unit: 'un',
        unitPrice: diff,
        lineKind: 'adjustment',
      });
      reconciliationNote = `Diferença de +${formatMoneySimpleBR(
        diff
      )} em relação ao total pago (${formatMoneySimpleBR(
        totalAmount
      )}) adicionada automaticamente como taxa/frete adicional.`;
    } else if (diff <= -0.05) {
      normalizedItems.push({
        id: `discount-diff-${ts}`,
        rawName: 'Desconto / Ajuste do recibo',
        matchedItemId: null,
        autoIgnored: false,
        triageAction: 'casual',
        category: discountCat,
        quantity: 1,
        unit: 'un',
        unitPrice: diff,
        lineKind: 'discount',
      });
      reconciliationNote = `Desconto/ajuste de ${formatMoneySimpleBR(
        diff
      )} aplicado automaticamente para fechar com o total pago no recibo (${formatMoneySimpleBR(
        totalAmount
      )}).`;
    } else if (extraFeeCount > 0) {
      reconciliationNote = `Frete, taxas extras e/ou descontos do recibo incluídos automaticamente para fechar com o total pago (${formatMoneySimpleBR(
        totalAmount
      )}).`;
    }
  } else if (extraFeeCount > 0) {
    reconciliationNote =
      'Frete, taxas extras e/ou descontos do recibo foram incluídos automaticamente como linhas da despesa.';
  }

  return {
    items: normalizedItems,
    reconciliationNote,
  };
}

export function getReceiptTotalsComparison(draft: NfceReceiptDraft | null): {
  itemsAndFeesTotal: number;
  receiptTotal: number | null;
  difference: number;
  hasSignificantDifference: boolean;
} {
  if (!draft) {
    return {
      itemsAndFeesTotal: 0,
      receiptTotal: null,
      difference: 0,
      hasSignificantDifference: false,
    };
  }
  const itemsAndFeesTotal = roundMoney(
    draft.items
      .filter((i) => i.triageAction !== 'ignore')
      .reduce((acc, i) => acc + i.quantity * i.unitPrice, 0)
  );
  const receiptTotal =
    draft.totalAmount != null && draft.totalAmount > 0
      ? roundMoney(draft.totalAmount)
      : null;
  const difference =
    receiptTotal != null ? roundMoney(receiptTotal - itemsAndFeesTotal) : 0;

  return {
    itemsAndFeesTotal,
    receiptTotal,
    difference,
    hasSignificantDifference:
      receiptTotal != null && Math.abs(difference) >= 0.05,
  };
}

interface RawParsedNfceResponse {
  success: boolean;
  marketName?: string;
  date?: string;
  accessKey?: string | null;
  subtotalAmount?: number | null;
  deliveryFee?: number | null;
  serviceFee?: number | null;
  otherFees?: number | null;
  discountAmount?: number | null;
  totalAmount?: number | null;
  isFuelReceipt?: boolean;
  isVehicleService?: boolean;
  vehiclePlate?: string | null;
  vehicleModel?: string | null;
  odometerKm?: number | null;
  message?: string;
  code?: string;
  retryable?: boolean;
  technicalError?: string;
  httpStatus?: number;
  partial?: {
    marketName?: string | null;
    date?: string | null;
    accessKey?: string | null;
    subtotalAmount?: number | null;
    deliveryFee?: number | null;
    serviceFee?: number | null;
    otherFees?: number | null;
    discountAmount?: number | null;
    totalAmount?: number | null;
  };
  items?: Array<{
    name: string;
    code?: string | null;
    ean?: string | null;
    quantity: number;
    unit: Unit;
    unitPrice: number;
    totalPrice: number;
    suggestedCategory?: string;
  }>;
}

export function extractNfceAccessKey(
  rawInput: string | null | undefined
): string | null {
  if (!rawInput) return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    const pParam = parsed.searchParams.get('p') || parsed.searchParams.get('P');
    if (pParam) {
      const firstPart = pParam.split('|')[0]?.replace(/\D/g, '') || '';
      if (firstPart.length === 44) return firstPart;
      const matchInP = pParam.match(/\d{44}/);
      if (matchInP?.[0]) return matchInP[0];
    }
  } catch {
    // Not a full URL; fall back to direct pattern extraction below
  }

  const embeddedMatch = trimmed.match(/\d{44}/);
  if (embeddedMatch?.[0]) return embeddedMatch[0];

  const spacedMatch = trimmed.match(/(?:\d[\s.-]*){44}/);
  if (spacedMatch?.[0]) {
    const cleaned = spacedMatch[0].replace(/\D/g, '');
    if (cleaned.length === 44) return cleaned;
  }

  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length === 44) return digitsOnly;

  return null;
}

export function normalizeNfceUrl(
  rawInput: string | null | undefined
): string | null {
  if (!rawInput) return null;
  const trimmed = rawInput.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;

  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const params = new URLSearchParams(url.search);
    const entries = Array.from(params.entries())
      .map(([k, v]) => [k.trim(), v.trim()] as [string, string])
      .sort(([a], [b]) => a.localeCompare(b));
    const normalizedSearch =
      entries.length > 0
        ? `?${entries
            .map(([k, v]) => `${k}=${v}`)
            .join('&')}`
        : '';
    return `${url.protocol.toLowerCase()}//${host}${pathname}${normalizedSearch}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

export function resolveReceiptIdentity(params: {
  rawInput?: string | null;
  accessKey?: string | null;
  sourceUrl?: string | null;
}): {
  canonicalKey: string | null;
  accessKey: string | null;
  normalizedUrl: string | null;
} {
  const accessKey =
    extractNfceAccessKey(params.accessKey) ||
    extractNfceAccessKey(params.rawInput) ||
    extractNfceAccessKey(params.sourceUrl) ||
    null;

  const normalizedUrl =
    normalizeNfceUrl(params.sourceUrl) ||
    normalizeNfceUrl(params.rawInput) ||
    null;

  const canonicalKey = accessKey || normalizedUrl || null;

  return {
    canonicalKey,
    accessKey,
    normalizedUrl,
  };
}

export function findDuplicateReceipt(
  params: {
    rawInput?: string | null;
    accessKey?: string | null;
    sourceUrl?: string | null;
  },
  importedReceiptKeys: ImportedReceiptEntry[] = []
): ImportedReceiptEntry | null {
  if (!importedReceiptKeys.length) return null;
  const { canonicalKey, accessKey, normalizedUrl } =
    resolveReceiptIdentity(params);
  if (!canonicalKey && !accessKey && !normalizedUrl) return null;

  for (const entry of importedReceiptKeys) {
    if (accessKey) {
      if (entry.key === accessKey || entry.accessKey === accessKey) {
        return entry;
      }
    }
    if (normalizedUrl) {
      if (
        entry.key === normalizedUrl ||
        entry.normalizedUrl === normalizedUrl
      ) {
        return entry;
      }
    }
    if (canonicalKey && entry.key === canonicalKey) {
      return entry;
    }
  }
  return null;
}

export function isNativeCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  if (typeof w.Capacitor?.isNativePlatform === 'function') {
    return Boolean(w.Capacitor.isNativePlatform());
  }
  return (
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:'
  );
}

export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const envBase = (import.meta.env.VITE_API_BASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (envBase && /^https?:\/\//i.test(envBase)) {
    return `${envBase}${normalizedPath}`;
  }
  return normalizedPath;
}

function looksLikeHtmlOrRawPayload(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('{') ||
    trimmed.startsWith('[') ||
    /^\s*(?:<!doctype|<html|<head|<body|<\?xml)/i.test(trimmed) ||
    /"error"\s*:/i.test(trimmed) ||
    /"code"\s*:\s*\d+/i.test(trimmed) ||
    /"status"\s*:\s*"[A-Z_]+"/.test(trimmed) ||
    /\bat\s+[A-Za-z0-9_.$]+\s*\(/.test(trimmed)
  );
}

function sanitizeSefazErrorMessage(
  raw: string | null | undefined,
  status?: number | null
): string {
  const msg = (raw || '').trim();
  const lower = msg.toLowerCase();

  if (looksLikeHtmlOrRawPayload(msg)) {
    if (isNativeCapacitorRuntime() && !import.meta.env.VITE_API_BASE_URL) {
      return 'O app não conseguiu acessar o servidor de consulta de notas. Envie foto/PDF ou preencha os dados manualmente.';
    }
    return 'O portal da SEFAZ não respondeu corretamente agora. Tente novamente, envie foto/PDF ou preencha os dados manualmente.';
  }

  if (
    status === 408 ||
    status === 504 ||
    lower.includes('timeout') ||
    lower.includes('tempo limite') ||
    lower.includes('abort')
  ) {
    return 'A consulta à SEFAZ demorou mais do que o esperado. Tente novamente ou use Foto / PDF (IA).';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('load failed') ||
    lower.includes('econnreset')
  ) {
    return 'Falha de conexão ao consultar a nota. Verifique sua internet e tente novamente, ou use Foto / PDF (IA).';
  }

  if (status === 404) {
    return 'Serviço de consulta indisponível no momento. Envie Foto / PDF (IA) ou preencha manualmente.';
  }

  if (status && status >= 500) {
    return 'O portal da SEFAZ está instável no momento. Tente novamente em instantes ou envie Foto / PDF (IA).';
  }

  if (!msg) {
    return 'Não foi possível ler os itens automaticamente pelo link. Tente novamente, envie Foto / PDF (IA) ou preencha manualmente.';
  }

  return msg;
}

export async function parseNfceUrlWithFallback(
  urlOrKey: string,
  pantryItems: PantryItem[],
  ignoredItems: IgnoredItem[],
  existingCategories: string[] = [],
  options?: { signal?: AbortSignal }
): Promise<NfceReceiptDraft & { aborted?: boolean }> {
  const todayISO = getTodayISO();
  const cleanedInput = urlOrKey.replace(/[\r\n\t]+/g, ' ').trim();
  const inputAccessKey = extractNfceAccessKey(cleanedInput);
  const normalizedUrl = normalizeNfceUrl(cleanedInput);
  const outerSignal = options?.signal;

  const makeEmptyUrlDraft = (
    note: string,
    extra?: Partial<NfceReceiptDraft> & { aborted?: boolean }
  ): NfceReceiptDraft & { aborted?: boolean } => ({
    marketName: 'Estabelecimento',
    date: todayISO,
    accessKey: inputAccessKey,
    sourceUrl: normalizedUrl,
    totalAmount: null,
    sourceNote: note,
    technicalError: null,
    items: [],
    ...extra,
  });

  if (outerSignal?.aborted) {
    return makeEmptyUrlDraft('', { aborted: true });
  }

  const maxAttempts = 2;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (outerSignal?.aborted) {
      return makeEmptyUrlDraft('', { aborted: true });
    }

    const attemptController = new AbortController();
    let timedOut = false;
    const onOuterAbort = () => attemptController.abort();
    outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, 22_000);

    try {
      const resp = await fetch(resolveApiUrl('/api/consultar-nota'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: cleanedInput }),
        signal: attemptController.signal,
      });

      window.clearTimeout(timeoutId);
      outerSignal?.removeEventListener('abort', onOuterAbort);

      if (outerSignal?.aborted) {
        return makeEmptyUrlDraft('', { aborted: true });
      }

      const rawText = await resp.text();
      let data: RawParsedNfceResponse | null = null;
      try {
        data = JSON.parse(rawText) as RawParsedNfceResponse;
      } catch {
        data = null;
      }

      if (!data) {
        const isTransient =
          attempt + 1 < maxAttempts &&
          (resp.status === 502 || resp.status === 503 || resp.status === 504);
        if (isTransient) {
          const okWait = await waitWithAbort(900, outerSignal);
          if (!okWait) return makeEmptyUrlDraft('', { aborted: true });
          continue;
        }

        return makeEmptyUrlDraft(
          sanitizeSefazErrorMessage(rawText, resp.status)
        );
      }

      if (data.success && Array.isArray(data.items) && data.items.length > 0) {
        const marketLabel = data.marketName || 'Estabelecimento (NFC-e)';
        const mappedItems: NfceDraftItem[] = data.items.map((it, idx) =>
          classifyReceiptLine(
            it.name,
            inferCategoryFromName(it.name, marketLabel, existingCategories),
            it.quantity || 1,
            it.unit || 'un',
            it.unitPrice || 0,
            pantryItems,
            ignoredItems,
            `nfce-line-${idx}-${Date.now()}`,
            it.ean || it.code || null
          )
        );

        const reconciled = reconcileReceiptWithFeesAndTotal({
          items: mappedItems,
          existingCategories,
          subtotalAmount: data.subtotalAmount ?? null,
          deliveryFee: data.deliveryFee ?? null,
          serviceFee: data.serviceFee ?? null,
          otherFees: data.otherFees ?? null,
          discountAmount: data.discountAmount ?? null,
          totalAmount: data.totalAmount ?? null,
        });

        return {
          marketName: marketLabel,
          date: data.date || todayISO,
          accessKey: data.accessKey || inputAccessKey || null,
          sourceUrl: normalizedUrl,
          subtotalAmount: data.subtotalAmount ?? null,
          deliveryFee: data.deliveryFee ?? null,
          serviceFee: data.serviceFee ?? null,
          otherFees: data.otherFees ?? null,
          discountAmount: data.discountAmount ?? null,
          totalAmount: data.totalAmount ?? null,
          reconciliationNote: reconciled.reconciliationNote,
          sourceNote:
            'Itens extraídos diretamente do portal da SEFAZ. Confira antes de confirmar.',
          technicalError: null,
          items: reconciled.items,
        };
      }

      const isTransientError =
        attempt + 1 < maxAttempts &&
        (resp.status === 502 || resp.status === 503 || resp.status === 504);
      if (isTransientError) {
        const okWait = await waitWithAbort(900, outerSignal);
        if (!okWait) return makeEmptyUrlDraft('', { aborted: true });
        continue;
      }

      return {
        marketName: data.partial?.marketName || 'Estabelecimento',
        date: data.partial?.date || todayISO,
        accessKey: data.partial?.accessKey || inputAccessKey || null,
        sourceUrl: normalizedUrl,
        subtotalAmount: data.partial?.subtotalAmount ?? null,
        deliveryFee: data.partial?.deliveryFee ?? null,
        serviceFee: data.partial?.serviceFee ?? null,
        otherFees: data.partial?.otherFees ?? null,
        discountAmount: data.partial?.discountAmount ?? null,
        totalAmount: data.partial?.totalAmount ?? null,
        sourceNote: sanitizeSefazErrorMessage(data.message, resp.status),
        technicalError: null,
        items: [],
      };
    } catch (err) {
      window.clearTimeout(timeoutId);
      outerSignal?.removeEventListener('abort', onOuterAbort);

      if (outerSignal?.aborted) {
        return makeEmptyUrlDraft('', { aborted: true });
      }

      const rawErrMsg = err instanceof Error ? err.message : String(err);
      const isTimeoutAbort =
        timedOut || (err instanceof DOMException && err.name === 'AbortError');
      const isNetworkErr =
        err instanceof TypeError && /fetch|network|failed|load/i.test(rawErrMsg);

      if (attempt + 1 < maxAttempts && (isTimeoutAbort || isNetworkErr)) {
        const okWait = await waitWithAbort(900, outerSignal);
        if (!okWait) return makeEmptyUrlDraft('', { aborted: true });
        continue;
      }

      return makeEmptyUrlDraft(
        isTimeoutAbort
          ? 'A consulta à SEFAZ demorou mais do que o esperado. Tente novamente ou use Foto / PDF (IA).'
          : sanitizeSefazErrorMessage(rawErrMsg)
      );
    }
  }

  return makeEmptyUrlDraft(
    'Não foi possível consultar a nota na SEFAZ agora. Tente novamente ou use Foto / PDF (IA).'
  );
}

type PreparedReceiptPayload =
  | {
      mode: 'text';
      extractedText: string;
      isPdf: true;
    }
  | {
      mode: 'image';
      imageBase64: string;
      mimeType: string;
      isPdf: boolean;
      sourceType: 'photo_canvas' | 'pdf_canvas';
    };

const MAX_IMAGE_PAYLOAD_BYTES = 320 * 1024; // 320 KB target
const HARD_MAX_IMAGE_PAYLOAD_BYTES = 950 * 1024; // Hard safety cap well below serverless limits

function estimateBase64Bytes(dataUrlOrBase64: string): number {
  const clean = dataUrlOrBase64.replace(/^data:[^;]+;base64,/i, '');
  return Math.ceil((clean.length * 3) / 4);
}

function encodeCanvasToBoundedJpeg(
  canvas: HTMLCanvasElement,
  initialQuality = 0.78
): string {
  const qualities = [initialQuality, 0.66, 0.54, 0.44];
  let best = canvas.toDataURL('image/jpeg', initialQuality);
  let bestBytes = estimateBase64Bytes(best);
  if (bestBytes <= MAX_IMAGE_PAYLOAD_BYTES) {
    return best;
  }

  for (let i = 1; i < qualities.length; i++) {
    const attempt = canvas.toDataURL('image/jpeg', qualities[i]);
    const bytes = estimateBase64Bytes(attempt);
    if (bytes < bestBytes) {
      best = attempt;
      bestBytes = bytes;
    }
    if (bytes <= MAX_IMAGE_PAYLOAD_BYTES) {
      return attempt;
    }
  }

  // Progressive downscale for high-resolution / noisy mobile camera receipts
  const scaleSteps = [0.78, 0.6, 0.46];
  for (const scale of scaleSteps) {
    const scaledCanvas = document.createElement('canvas');
    scaledCanvas.width = Math.max(360, Math.round(canvas.width * scale));
    scaledCanvas.height = Math.max(360, Math.round(canvas.height * scale));
    const sCtx = scaledCanvas.getContext('2d');
    if (!sCtx) continue;

    sCtx.fillStyle = '#FFFFFF';
    sCtx.fillRect(0, 0, scaledCanvas.width, scaledCanvas.height);
    sCtx.drawImage(canvas, 0, 0, scaledCanvas.width, scaledCanvas.height);

    for (const q of [0.7, 0.58, 0.46]) {
      const attempt = scaledCanvas.toDataURL('image/jpeg', q);
      const bytes = estimateBase64Bytes(attempt);
      if (bytes < bestBytes) {
        best = attempt;
        bestBytes = bytes;
      }
      if (bytes <= MAX_IMAGE_PAYLOAD_BYTES) {
        return attempt;
      }
    }
  }

  return best;
}

function loadImageWithTimeout(src: string, timeoutMs = 15_000): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('IMAGE_DECODE_ERROR'));
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new Error('IMAGE_DECODE_ERROR'));
    };
    img.src = src;
  });
}

async function compressImageFileToJpeg(file: File): Promise<PreparedReceiptPayload> {
  if (!file || file.size === 0) {
    throw new Error('O arquivo de imagem selecionado está vazio.');
  }

  const maxDim = 1280;
  let bitmap: ImageBitmap | null = null;

  try {
    let sourceWidth = 0;
    let sourceHeight = 0;
    let drawable: CanvasImageSource | null = null;

    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file);
        sourceWidth = bitmap.width;
        sourceHeight = bitmap.height;
        drawable = bitmap;
      } catch {
        bitmap = null;
      }
    }

    if (!drawable) {
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await loadImageWithTimeout(objectUrl);
        sourceWidth = img.naturalWidth || img.width;
        sourceHeight = img.naturalHeight || img.height;
        drawable = img;
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    }

    if (!sourceWidth || !sourceHeight) {
      throw new Error('IMAGE_DECODE_ERROR');
    }

    let width = sourceWidth;
    let height = sourceHeight;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.max(1, Math.round((height * maxDim) / width));
        width = maxDim;
      } else {
        width = Math.max(1, Math.round((width * maxDim) / height));
        height = maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível preparar a imagem para leitura automática.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(drawable, 0, 0, canvas.width, canvas.height);

    const compressed = encodeCanvasToBoundedJpeg(canvas, 0.78);
    if (estimateBase64Bytes(compressed) > HARD_MAX_IMAGE_PAYLOAD_BYTES * 2) {
      throw new Error(
        'A imagem ficou grande demais mesmo após compressão. Tire uma foto mais próxima do cupom.'
      );
    }

    return {
      mode: 'image',
      imageBase64: compressed,
      mimeType: 'image/jpeg',
      isPdf: false,
      sourceType: 'photo_canvas',
    };
  } catch (err) {
    if (err instanceof Error && err.message === 'IMAGE_DECODE_ERROR') {
      const mimeLower = (file.type || '').toLowerCase();
      const allowedRawMime = new Set([
        'image/jpeg',
        'image/jpg',
        'image/png',
        'image/webp',
        'image/heic',
        'image/heif',
      ]);
      if (
        file.size <= HARD_MAX_IMAGE_PAYLOAD_BYTES &&
        (!mimeLower || allowedRawMime.has(mimeLower))
      ) {
        const rawDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () =>
            reject(new Error('Falha ao ler a imagem selecionada. Tente novamente.'));
          reader.onload = () =>
            resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.readAsDataURL(file);
        });
        if (rawDataUrl) {
          return {
            mode: 'image',
            imageBase64: rawDataUrl,
            mimeType: allowedRawMime.has(mimeLower) ? mimeLower : 'image/jpeg',
            isPdf: false,
            sourceType: 'photo_canvas',
          };
        }
      }
      throw new Error(
        'Não foi possível processar esta foto no aparelho. Tente tirar a foto novamente ou enviar em JPG/PNG.'
      );
    }
    throw err;
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}

async function extractPdfForGemini(file: File): Promise<PreparedReceiptPayload> {
  const arrayBuffer = await file.arrayBuffer();
  if (!arrayBuffer || arrayBuffer.byteLength === 0) {
    throw new Error('O arquivo PDF selecionado está vazio.');
  }

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
  });

  const pdf = await loadingTask.promise;
  try {
    const pagesToScan = Math.min(pdf.numPages, 5);
    const pageTexts: string[] = [];

    for (let pageNum = 1; pageNum <= pagesToScan; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      const lines: Array<{ y: number; chunks: Array<{ x: number; str: string }> }> =
        [];

      for (const item of textContent.items) {
        if (!('str' in item) || typeof item.str !== 'string') continue;
        const text = item.str.trim();
        if (!text) continue;
        const transform = Array.isArray(item.transform) ? item.transform : [];
        const x = typeof transform[4] === 'number' ? transform[4] : 0;
        const y = typeof transform[5] === 'number' ? transform[5] : 0;

        let targetLine = lines.find((line) => Math.abs(line.y - y) <= 4);
        if (!targetLine) {
          targetLine = { y, chunks: [] };
          lines.push(targetLine);
        }
        targetLine.chunks.push({ x, str: text });
      }

      lines.sort((a, b) => b.y - a.y);
      const formattedLines = lines.map((line) =>
        line.chunks
          .sort((a, b) => a.x - b.x)
          .map((c) => c.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      );

      const pageText = formattedLines.filter(Boolean).join('\n');
      if (pageText) {
        pageTexts.push(pageText);
      }
    }

    const combinedText = pageTexts.join('\n--- PÁGINA ---\n').trim();
    const meaningfulChars = combinedText.replace(/[^a-zA-Z0-9]/g, '').length;

    // 1. Digital PDF with selectable text layer -> send lightweight JSON text only
    if (meaningfulChars >= 50) {
      return {
        mode: 'text',
        extractedText: combinedText.slice(0, 50_000),
        isPdf: true,
      };
    }

    // 2. Scanned image PDF without text layer -> render only page 1 (<= 1200px, JPEG 0.75)
    const firstPage = await pdf.getPage(1);
    const baseViewport = firstPage.getViewport({ scale: 1 });
    const maxWidth = 1200;
    const scale = Math.min(2, maxWidth / Math.max(1, baseViewport.width));
    const viewport = firstPage.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.min(maxWidth, Math.round(viewport.width)));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error(
        'Não foi possível renderizar a primeira página do PDF digitalizado.'
      );
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await firstPage.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;

    const compressedPdfImage = encodeCanvasToBoundedJpeg(canvas, 0.75);
    return {
      mode: 'image',
      imageBase64: compressedPdfImage,
      mimeType: 'image/jpeg',
      isPdf: true,
      sourceType: 'pdf_canvas',
    };
  } finally {
    await pdf.cleanup().catch(() => {});
    await loadingTask.destroy().catch(() => {});
  }
}

async function prepareReceiptFileForGemini(
  file: File
): Promise<PreparedReceiptPayload> {
  const isPdf =
    file.type.toLowerCase() === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf');

  if (isPdf) {
    return extractPdfForGemini(file);
  }
  return compressImageFileToJpeg(file);
}

const AI_RETRY_DELAYS_MS = [1500, 3000, 5000] as const;

export interface AiRetryStatus {
  attempt: number;
  maxRetries: number;
  delayMs: number;
  message: string;
}

export interface ParseNfcePhotoOptions {
  signal?: AbortSignal;
  onRetryStatus?: (status: AiRetryStatus) => void;
}

function looksLikeRawJson(text: string): boolean {
  return looksLikeHtmlOrRawPayload(text);
}

export function sanitizeAiErrorMessage(
  raw: string | null | undefined,
  status?: number | null,
  code?: string | null
): string {
  const msg = (raw || '').trim();
  const lower = msg.toLowerCase();

  if (/^\s*(?:<!doctype|<html|<head|<body)/i.test(msg)) {
    if (isNativeCapacitorRuntime() && !import.meta.env.VITE_API_BASE_URL) {
      return 'O leitor por IA não conseguiu alcançar o servidor neste aplicativo. Use URL / Chave ou preencha os dados manualmente.';
    }
    return 'O serviço de leitura por IA está temporariamente indisponível. Tente novamente em instantes ou preencha os dados manualmente.';
  }

  if (
    code === 'MISSING_API_KEY' ||
    lower.includes('gemini_api_key') ||
    lower.includes('settings > secrets') ||
    lower.includes('não configurada no servidor')
  ) {
    return 'O leitor por IA não está disponível nesta configuração no momento. Use a aba URL / Chave ou preencha os dados manualmente.';
  }

  if (
    code === 'INVALID_API_KEY' ||
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied')
  ) {
    return 'O serviço de leitura por IA está sem permissão no momento. Use a aba URL / Chave ou preencha os dados manualmente.';
  }

  if (
    code === 'AI_HIGH_DEMAND' ||
    status === 503 ||
    lower.includes('high demand') ||
    lower.includes('alta procura') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('spikes in demand') ||
    lower.includes('try again later')
  ) {
    return 'A IA está com alta procura neste momento e não conseguiu concluir a leitura. Tente novamente em instantes ou preencha os dados manualmente.';
  }

  if (
    code === 'AI_RATE_LIMIT' ||
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('too many requests')
  ) {
    return 'O serviço de IA atingiu o limite temporário de solicitações. Aguarde alguns segundos e tente novamente, ou preencha manualmente.';
  }

  if (
    code === 'AI_TIMEOUT' ||
    status === 504 ||
    status === 408 ||
    lower.includes('timeout') ||
    lower.includes('tempo esgotado') ||
    lower.includes('deadline_exceeded')
  ) {
    return 'A leitura com IA demorou mais do que o esperado. Tente novamente ou preencha os dados manualmente.';
  }

  if (lower.includes('password') || lower.includes('encrypted')) {
    return 'Este arquivo PDF está protegido por senha. Remova a senha ou envie uma foto/print da nota.';
  }

  if (lower.includes('invalid pdf') || lower.includes('corrupt')) {
    return 'Não foi possível abrir este PDF. Verifique se o arquivo está completo ou envie uma foto da nota.';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed')
  ) {
    return 'Falha de conexão ao enviar a foto para análise. Verifique sua internet e tente novamente.';
  }

  if (status === 404) {
    return 'O leitor por IA está temporariamente indisponível. Use URL / Chave ou preencha os dados manualmente.';
  }

  if (status === 413) {
    return 'O arquivo enviado é muito grande para leitura automática. Tente uma foto mais próxima ou preencha manualmente.';
  }

  if (status === 502) {
    return 'O serviço de IA ficou temporariamente indisponível. Tente novamente ou preencha os dados manualmente.';
  }

  if (!msg || looksLikeRawJson(msg)) {
    return 'Não foi possível concluir a leitura automática com a IA no momento. Tente novamente ou preencha os dados manualmente.';
  }

  return msg;
}

function formatAiHttpDiagnostic(
  status: number,
  serverMessage?: string | null,
  rawBody?: string,
  serverCode?: string | null
): string {
  const combined = `${serverMessage || ''} ${rawBody || ''}`.trim();
  const lower = combined.toLowerCase();

  if (
    serverCode === 'MISSING_API_KEY' ||
    lower.includes('gemini_api_key') ||
    lower.includes('settings > secrets')
  ) {
    return sanitizeAiErrorMessage(combined, status, 'MISSING_API_KEY');
  }

  if (
    status === 503 ||
    lower.includes('high demand') ||
    lower.includes('alta procura') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded')
  ) {
    return sanitizeAiErrorMessage(combined, 503, 'AI_HIGH_DEMAND');
  }

  return sanitizeAiErrorMessage(serverMessage || combined, status, serverCode);
}

function isRetryableAiFailure(params: {
  status?: number | null;
  code?: string | null;
  retryable?: boolean;
  message?: string | null;
  rawBody?: string;
}): boolean {
  const { status, code, retryable, message, rawBody } = params;

  if (
    code === 'MISSING_API_KEY' ||
    code === 'INVALID_API_KEY' ||
    code === 'METHOD_NOT_ALLOWED' ||
    status === 400 ||
    status === 401 ||
    status === 403 ||
    status === 404 ||
    status === 413
  ) {
    return false;
  }

  if (retryable === true) return true;
  if (status === 503 || status === 502 || status === 429 || status === 504 || status === 408) {
    return true;
  }

  const lower = `${message || ''} ${rawBody || ''}`.toLowerCase();
  return (
    lower.includes('high demand') ||
    lower.includes('alta procura') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('spikes in demand') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('quota') ||
    lower.includes('temporarily') ||
    lower.includes('try again later') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('failed to fetch') ||
    lower.includes('network')
  );
}

function waitWithAbort(delayMs: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const onAbort = () => {
      window.clearTimeout(timerId);
      signal?.removeEventListener('abort', onAbort);
      resolve(false);
    };
    const timerId = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, delayMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function buildRetryStatusMessage(
  attempt: number,
  maxRetries: number,
  status?: number | null,
  rawText?: string
): string {
  const lower = (rawText || '').toLowerCase();
  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit')
  ) {
    return `IA ocupada no momento, a tentar novamente... (${attempt}/${maxRetries})`;
  }
  return `IA com alta procura, a tentar novamente... (${attempt}/${maxRetries})`;
}

export async function parseNfcePhotoWithGemini(
  file: File,
  pantryItems: PantryItem[],
  ignoredItems: IgnoredItem[],
  existingCategories: string[] = [],
  options?: ParseNfcePhotoOptions
): Promise<{
  draft: NfceReceiptDraft;
  error?: string;
  aborted?: boolean;
  partial?: RawParsedNfceResponse['partial'];
}> {
  const todayISO = getTodayISO();
  const isPdfFile =
    file.type.toLowerCase() === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf');
  const outerSignal = options?.signal;

  const makeEmptyDraft = (note?: string): NfceReceiptDraft => ({
    marketName: 'Estabelecimento',
    date: todayISO,
    accessKey: null,
    totalAmount: null,
    sourceNote: note,
    technicalError: null,
    items: [],
  });

  if (outerSignal?.aborted) {
    return { draft: makeEmptyDraft(), aborted: true };
  }

  let prepared: PreparedReceiptPayload;
  try {
    prepared = await prepareReceiptFileForGemini(file);
  } catch (prepErr) {
    const prepMsg = sanitizeAiErrorMessage(
      prepErr instanceof Error ? prepErr.message : String(prepErr)
    );
    return {
      draft: makeEmptyDraft(prepMsg),
      error: prepMsg,
    };
  }

  if (outerSignal?.aborted) {
    return { draft: makeEmptyDraft(), aborted: true };
  }

  const requestBody =
    prepared.mode === 'text'
      ? {
          extractedText: prepared.extractedText,
          sourceType: 'pdf_text',
        }
      : {
          imageBase64: prepared.imageBase64,
          mimeType: prepared.mimeType,
          sourceType: prepared.sourceType,
        };

  const maxRetries = AI_RETRY_DELAYS_MS.length;

  for (let retryIndex = 0; retryIndex <= maxRetries; retryIndex++) {
    if (outerSignal?.aborted) {
      return { draft: makeEmptyDraft(), aborted: true };
    }

    const attemptController = new AbortController();
    let timedOut = false;
    const onOuterAbort = () => attemptController.abort();
    outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, 35_000);

    try {
      const resp = await fetch(resolveApiUrl('/api/nfce/parse-photo'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: attemptController.signal,
      });

      window.clearTimeout(timeoutId);
      outerSignal?.removeEventListener('abort', onOuterAbort);

      if (outerSignal?.aborted) {
        return { draft: makeEmptyDraft(), aborted: true };
      }

      const rawText = await resp.text();
      let data: RawParsedNfceResponse | null = null;
      try {
        data = JSON.parse(rawText) as RawParsedNfceResponse;
      } catch {
        data = null;
      }

      if (!resp.ok || !data) {
        const isHtmlFallback = /^\s*(?:<!doctype|<html|<head|<body)/i.test(rawText);
        const shouldRetry =
          !isHtmlFallback &&
          retryIndex < maxRetries &&
          isRetryableAiFailure({
            status: resp.status,
            code: data?.code,
            retryable: data?.retryable,
            message: data?.message,
            rawBody: rawText,
          });

        if (shouldRetry) {
          const delayMs = AI_RETRY_DELAYS_MS[retryIndex];
          options?.onRetryStatus?.({
            attempt: retryIndex + 1,
            maxRetries,
            delayMs,
            message: buildRetryStatusMessage(
              retryIndex + 1,
              maxRetries,
              resp.status,
              `${data?.message || ''} ${rawText}`
            ),
          });
          const completedWait = await waitWithAbort(delayMs, outerSignal);
          if (!completedWait) {
            return { draft: makeEmptyDraft(), aborted: true };
          }
          continue;
        }

        const diagnostic = formatAiHttpDiagnostic(
          resp.status,
          data?.message,
          rawText,
          data?.code
        );
        return {
          draft: makeEmptyDraft(diagnostic),
          error: diagnostic,
        };
      }

      if (data.success && Array.isArray(data.items) && data.items.length > 0) {
        const marketLabel =
          data.marketName ||
          (prepared.isPdf ? 'Estabelecimento (PDF)' : 'Estabelecimento (Foto)');

        const mappedItems: NfceDraftItem[] = data.items.map((it, idx) => {
          const heuristicCategory = inferCategoryFromName(
            it.name,
            marketLabel,
            existingCategories
          );
          const aiCategory = it.suggestedCategory
            ? canonicalizeCategory(it.suggestedCategory, existingCategories)
            : '';
          const resolvedFallback =
            heuristicCategory !== 'Outros'
              ? heuristicCategory
              : aiCategory ||
                (data.isVehicleService
                  ? canonicalizeCategory(
                      'Veículos / Manutenção',
                      existingCategories
                    )
                  : 'Outros');

          return classifyReceiptLine(
            it.name,
            resolvedFallback,
            it.quantity || 1,
            it.unit || 'un',
            it.unitPrice || 0,
            pantryItems,
            ignoredItems,
            `photo-nfce-${idx}-${Date.now()}`
          );
        });

        const validKey = extractNfceAccessKey(data.accessKey);
        const reconciled = reconcileReceiptWithFeesAndTotal({
          items: mappedItems,
          existingCategories,
          subtotalAmount: data.subtotalAmount ?? null,
          deliveryFee: data.deliveryFee ?? null,
          serviceFee: data.serviceFee ?? null,
          otherFees: data.otherFees ?? null,
          discountAmount: data.discountAmount ?? null,
          totalAmount: data.totalAmount ?? null,
        });

        return {
          draft: {
            marketName: marketLabel,
            date: data.date || todayISO,
            accessKey: validKey,
            subtotalAmount: data.subtotalAmount ?? null,
            deliveryFee: data.deliveryFee ?? null,
            serviceFee: data.serviceFee ?? null,
            otherFees: data.otherFees ?? null,
            discountAmount: data.discountAmount ?? null,
            totalAmount: data.totalAmount ?? null,
            reconciliationNote: reconciled.reconciliationNote,
            isVehicleService: Boolean(data.isVehicleService),
            detectedVehiclePlate: data.vehiclePlate || null,
            detectedVehicleModel: data.vehicleModel || null,
            detectedOdometerKm:
              data.odometerKm != null && data.odometerKm > 0
                ? Math.round(data.odometerKm)
                : null,
            odometerKm:
              data.odometerKm != null && data.odometerKm > 0
                ? Math.round(data.odometerKm)
                : null,
            sourceNote: prepared.isPdf
              ? prepared.mode === 'text'
                ? 'Texto do PDF extraído localmente e estruturado com IA. Confira itens, taxas e valores.'
                : 'Página do PDF digitalizada, comprimida e lida com IA. Confira itens, taxas e valores.'
              : 'Nota extraída automaticamente da imagem comprimida com IA. Confira quantidades, taxas e valores antes de confirmar.',
            technicalError: null,
            items: reconciled.items,
          },
        };
      }

      const fallbackMsg = sanitizeAiErrorMessage(
        data.message ||
          (prepared.isPdf
            ? 'Não foi possível extrair os itens deste PDF. Tente outro arquivo ou preencha manualmente.'
            : 'Não foi possível extrair os itens da foto. Tente uma imagem mais nítida ou preencha manualmente.')
      );

      return {
        draft: {
          marketName: data.partial?.marketName || 'Estabelecimento',
          date: data.partial?.date || todayISO,
          accessKey: extractNfceAccessKey(data.partial?.accessKey),
          subtotalAmount: data.partial?.subtotalAmount ?? null,
          deliveryFee: data.partial?.deliveryFee ?? null,
          serviceFee: data.partial?.serviceFee ?? null,
          otherFees: data.partial?.otherFees ?? null,
          discountAmount: data.partial?.discountAmount ?? null,
          totalAmount: data.partial?.totalAmount ?? null,
          sourceNote: fallbackMsg,
          technicalError: null,
          items: [],
        },
        partial: data.partial,
        error: fallbackMsg,
      };
    } catch (err) {
      window.clearTimeout(timeoutId);
      outerSignal?.removeEventListener('abort', onOuterAbort);

      if (outerSignal?.aborted) {
        return { draft: makeEmptyDraft(), aborted: true };
      }

      const rawErrMsg = err instanceof Error ? err.message : String(err);
      const isTimeoutAbort =
        timedOut ||
        (err instanceof DOMException && err.name === 'AbortError');
      const isNetworkErr =
        err instanceof TypeError && /fetch|network|failed/i.test(rawErrMsg);

      const shouldRetry =
        retryIndex < maxRetries &&
        (isTimeoutAbort ||
          isNetworkErr ||
          isRetryableAiFailure({ message: rawErrMsg }));

      if (shouldRetry) {
        const delayMs = AI_RETRY_DELAYS_MS[retryIndex];
        options?.onRetryStatus?.({
          attempt: retryIndex + 1,
          maxRetries,
          delayMs,
          message: isTimeoutAbort
            ? `IA demorou para responder, a tentar novamente... (${retryIndex + 1}/${maxRetries})`
            : isNetworkErr
            ? `Oscilação na ligação, a tentar novamente... (${retryIndex + 1}/${maxRetries})`
            : buildRetryStatusMessage(retryIndex + 1, maxRetries, null, rawErrMsg),
        });
        const completedWait = await waitWithAbort(delayMs, outerSignal);
        if (!completedWait) {
          return { draft: makeEmptyDraft(), aborted: true };
        }
        continue;
      }

      let errMsg: string;
      if (isTimeoutAbort) {
        errMsg =
          'A leitura com IA demorou mais do que o esperado. Verifique a conexão e tente novamente, ou preencha os dados manualmente.';
      } else if (isNetworkErr) {
        errMsg =
          'Não foi possível ligar ao serviço de leitura por IA. Verifique a sua internet e tente novamente, ou preencha manualmente.';
      } else {
        errMsg = sanitizeAiErrorMessage(
          rawErrMsg ||
            (isPdfFile
              ? 'Não foi possível ler este PDF com a IA no momento.'
              : 'Não foi possível ler esta imagem com a IA no momento.')
        );
      }

      return {
        draft: makeEmptyDraft(errMsg),
        error: errMsg,
      };
    }
  }

  const finalFallback =
    'A IA está com alta procura neste momento. Tente novamente ou preencha os dados manualmente.';
  return {
    draft: makeEmptyDraft(finalFallback),
    error: finalFallback,
  };
}

export function inferFuelTypeFromName(
  rawName: string
): 'Gasolina Comum' | 'Gasolina Aditivada' | 'Etanol' | 'Diesel' {
  const norm = normalizeProductName(rawName);
  if (/(etanol|alcool|hidratad)/.test(norm)) return 'Etanol';
  if (/(diesel|s10|s500)/.test(norm)) return 'Diesel';
  if (/(aditiv|v power|grid|podium|dtclean|max)/.test(norm)) {
    return 'Gasolina Aditivada';
  }
  return 'Gasolina Comum';
}

const GAS_STATION_NAME_REGEX =
  /\b(posto|auto posto|autoposto|combustivel|combustiveis|abastecimento|shell|ipiranga|petrobras|br mania|raizen|texaco|vibra|sim rede|ale combustiveis|roda brasil)\b/;

const FUEL_PRODUCT_NAME_REGEX =
  /\b(gasolina|etanol|alcool|diesel|gnv|v power|podium|dtclean|gasolina c|gasolina comum|gasolina aditivada|etanol hidratado)\b/;

export function isFuelStationName(marketName: string): boolean {
  const norm = normalizeProductName(marketName);
  return norm.length > 0 && GAS_STATION_NAME_REGEX.test(norm);
}

export function isFuelProductLine(rawName: string, category?: string): boolean {
  const catNorm = normalizeProductName(category || '');
  if (catNorm === 'combustivel' || catNorm === 'combustiveis') {
    return true;
  }
  const norm = normalizeProductName(rawName);
  return norm.length > 0 && FUEL_PRODUCT_NAME_REGEX.test(norm);
}

export function isFuelReceiptDraft(draft: NfceReceiptDraft | null): boolean {
  if (!draft) return false;
  if (isFuelStationName(draft.marketName)) return true;
  return draft.items.some(
    (line) =>
      line.triageAction !== 'ignore' &&
      isFuelProductLine(line.rawName, line.category)
  );
}

const VEHICLE_SERVICE_KEYWORD_REGEX =
  /\b(oleo\s*(motor|5w|0w|10w|15w|cambio|sintet|mineral|lubrific)|filtro\s*(de\s*)?(oleo|ar|combust|cabine)|revisao|alinhamento|balanceamento|geometria|cambagem|pastilha|disco\s*de\s*freio|freio|bateria\s*(autom|moura|heliar|60|45|50|70)|correia\s*dentada|arrefecimento|amortecedor|velas?\s*de\s*ignicao|pneu|pneus|rodizio|oficina|mecanica|auto\s*center|autocenter|auto\s*pecas|autopecas|concessionaria|mao\s*de\s*obra)\b/;

export function isVehicleServiceReceiptDraft(
  draft: NfceReceiptDraft | null
): boolean {
  if (!draft) return false;
  if (isFuelReceiptDraft(draft)) return false;
  if (draft.isVehicleService) return true;
  if (
    draft.detectedVehiclePlate ||
    draft.detectedVehicleModel ||
    (draft.detectedOdometerKm != null && draft.detectedOdometerKm > 0)
  ) {
    return true;
  }
  const normMarket = normalizeProductName(draft.marketName);
  if (normMarket && VEHICLE_SERVICE_KEYWORD_REGEX.test(normMarket)) {
    return true;
  }
  return draft.items.some((line) => {
    if (line.triageAction === 'ignore') return false;
    const catNorm = normalizeProductName(line.category);
    if (
      catNorm.includes('veiculo') ||
      catNorm.includes('manutencao') ||
      catNorm.includes('oficina') ||
      catNorm.includes('peca') ||
      catNorm.includes('revisao')
    ) {
      return true;
    }
    const itemNorm = normalizeProductName(line.rawName);
    return itemNorm.length > 0 && VEHICLE_SERVICE_KEYWORD_REGEX.test(itemNorm);
  });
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
      unitPrice: 4.49,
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
      unitPrice: 22.9,
      category: 'Higiene',
    },
    {
      rawName: 'DETERGENTE LIQUIDO NEUTRO 500ML',
      quantity: 2,
      unit: 'un',
      unitPrice: 2.85,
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
