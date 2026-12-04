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
  };
}

interface RawParsedNfceResponse {
  success: boolean;
  marketName?: string;
  date?: string;
  accessKey?: string | null;
  totalAmount?: number | null;
  isFuelReceipt?: boolean;
  isVehicleService?: boolean;
  vehiclePlate?: string | null;
  vehicleModel?: string | null;
  odometerKm?: number | null;
  message?: string;
  technicalError?: string;
  httpStatus?: number;
  partial?: {
    marketName?: string | null;
    date?: string | null;
    accessKey?: string | null;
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

export async function parseNfceUrlWithFallback(
  urlOrKey: string,
  pantryItems: PantryItem[],
  ignoredItems: IgnoredItem[],
  existingCategories: string[] = []
): Promise<NfceReceiptDraft> {
  const todayISO = getTodayISO();
  const inputAccessKey = extractNfceAccessKey(urlOrKey);
  const normalizedUrl = normalizeNfceUrl(urlOrKey);

  try {
    const resp = await fetch('/api/consultar-nota', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: urlOrKey }),
    });

    const rawText = await resp.text();
    let data: RawParsedNfceResponse;
    try {
      data = JSON.parse(rawText) as RawParsedNfceResponse;
    } catch {
      return {
        marketName: 'Estabelecimento',
        date: todayISO,
        accessKey: inputAccessKey,
        sourceUrl: normalizedUrl,
        totalAmount: null,
        sourceNote: 'O servidor retornou uma resposta inesperada ao consultar a nota.',
        technicalError: `HTTP ${resp.status} ${resp.statusText || ''}: ${rawText.slice(0, 220)}`.trim(),
        items: [],
      };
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

      return {
        marketName: marketLabel,
        date: data.date || todayISO,
        accessKey: data.accessKey || inputAccessKey || null,
        sourceUrl: normalizedUrl,
        totalAmount: data.totalAmount ?? null,
        sourceNote:
          'Itens extraídos diretamente do portal da SEFAZ. Confira antes de confirmar.',
        technicalError: null,
        items: mappedItems,
      };
    }

    const technicalDetail =
      data.technicalError ||
      (!resp.ok
        ? `HTTP ${resp.status} ${resp.statusText || ''}: ${data.message || 'Erro no servidor'}`.trim()
        : data.message || null);

    return {
      marketName: data.partial?.marketName || 'Estabelecimento',
      date: data.partial?.date || todayISO,
      accessKey: data.partial?.accessKey || inputAccessKey || null,
      sourceUrl: normalizedUrl,
      totalAmount: data.partial?.totalAmount ?? null,
      sourceNote:
        data.message ||
        'Não foi possível ler os itens automaticamente do portal estadual.',
      technicalError: technicalDetail,
      items: [],
    };
  } catch (err) {
    const technicalMsg =
      err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return {
      marketName: 'Estabelecimento',
      date: todayISO,
      accessKey: inputAccessKey,
      sourceUrl: normalizedUrl,
      totalAmount: null,
      sourceNote: 'Falha de conexão ao consultar /api/consultar-nota.',
      technicalError: technicalMsg,
      items: [],
    };
  }
}

async function prepareReceiptFileForGemini(file: File): Promise<{
  imageBase64: string;
  mimeType: string;
  isPdf: boolean;
}> {
  const isPdf =
    file.type.toLowerCase() === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf');

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(
        new Error(
          isPdf
            ? 'Falha ao ler o arquivo PDF.'
            : 'Falha ao ler o arquivo da imagem.'
        )
      );
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error(isPdf ? 'Arquivo PDF vazio.' : 'Imagem vazia.'));
        return;
      }

      if (isPdf) {
        resolve({
          imageBase64: dataUrl,
          mimeType: 'application/pdf',
          isPdf: true,
        });
        return;
      }

      const img = new Image();
      img.onerror = () => {
        // Fallback: send original file as base64 if browser cannot decode (e.g. HEIC)
        resolve({
          imageBase64: dataUrl,
          mimeType: file.type || 'image/jpeg',
          isPdf: false,
        });
      };
      img.onload = () => {
        const maxDim = 1600;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            imageBase64: dataUrl,
            mimeType: file.type || 'image/jpeg',
            isPdf: false,
          });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.84);
        resolve({
          imageBase64: compressed,
          mimeType: 'image/jpeg',
          isPdf: false,
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export async function parseNfcePhotoWithGemini(
  file: File,
  pantryItems: PantryItem[],
  ignoredItems: IgnoredItem[],
  existingCategories: string[] = []
): Promise<{ draft: NfceReceiptDraft; error?: string }> {
  const todayISO = getTodayISO();

  try {
    const { imageBase64, mimeType, isPdf } =
      await prepareReceiptFileForGemini(file);
    const resp = await fetch('/api/nfce/parse-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64, mimeType }),
    });

    const data = (await resp.json()) as RawParsedNfceResponse;

    if (resp.ok && data.success && Array.isArray(data.items) && data.items.length > 0) {
      const marketLabel =
        data.marketName ||
        (isPdf ? 'Estabelecimento (PDF)' : 'Estabelecimento (Foto)');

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
                ? canonicalizeCategory('Veículos / Manutenção', existingCategories)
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

      return {
        draft: {
          marketName: marketLabel,
          date: data.date || todayISO,
          accessKey: validKey,
          totalAmount: data.totalAmount ?? null,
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
          sourceNote: isPdf
            ? 'Dados extraídos automaticamente do PDF com IA. Confira itens, categoria e valores antes de confirmar.'
            : 'Nota extraída automaticamente da imagem com IA. Confira quantidades e valores antes de confirmar.',
          items: mappedItems,
        },
      };
    }

    return {
      draft: {
        marketName: data.partial?.marketName || 'Estabelecimento',
        date: data.partial?.date || todayISO,
        accessKey: extractNfceAccessKey(data.partial?.accessKey),
        totalAmount: data.partial?.totalAmount ?? null,
        sourceNote:
          data.message ||
          (isPdf
            ? 'Não foi possível extrair os itens deste PDF. Tente outro arquivo ou preencha manualmente.'
            : 'Não foi possível extrair os itens da foto. Tente uma imagem mais nítida ou preencha manualmente.'),
        items: [],
      },
      error: data.message,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : 'Falha na comunicação ao enviar o arquivo.';
    return {
      draft: {
        marketName: 'Estabelecimento',
        date: todayISO,
        accessKey: null,
        totalAmount: null,
        sourceNote:
          'Falha na comunicação ao enviar o arquivo da nota. Tente novamente ou adicione os itens manualmente.',
        items: [],
      },
      error: errMsg,
    };
  }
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

export function isVehicleServiceReceiptDraft(
  draft: NfceReceiptDraft | null
): boolean {
  if (!draft) return false;
  if (draft.isVehicleService) return true;
  if (
    draft.detectedVehiclePlate ||
    draft.detectedVehicleModel ||
    (draft.detectedOdometerKm != null && draft.detectedOdometerKm > 0)
  ) {
    return true;
  }
  return draft.items.some((line) => {
    if (line.triageAction === 'ignore') return false;
    const catNorm = normalizeProductName(line.category);
    return catNorm.includes('veiculo') || catNorm.includes('manutencao');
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
