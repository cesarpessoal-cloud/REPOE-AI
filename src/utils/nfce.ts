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
  }>;
}

export async function parseNfceUrlWithFallback(
  urlOrKey: string,
  pantryItems: PantryItem[],
  ignoredItems: IgnoredItem[]
): Promise<NfceReceiptDraft> {
  const todayISO = getTodayISO();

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
        accessKey: null,
        totalAmount: null,
        sourceNote: 'O servidor retornou uma resposta inesperada ao consultar a nota.',
        technicalError: `HTTP ${resp.status} ${resp.statusText || ''}: ${rawText.slice(0, 220)}`.trim(),
        items: [],
      };
    }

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
          `nfce-line-${idx}-${Date.now()}`,
          it.ean || it.code || null
        )
      );

      return {
        marketName: data.marketName || 'Estabelecimento (NFC-e)',
        date: data.date || todayISO,
        accessKey: data.accessKey || null,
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
      accessKey: data.partial?.accessKey || null,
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
      accessKey: null,
      totalAmount: null,
      sourceNote: 'Falha de conexão ao consultar /api/consultar-nota.',
      technicalError: technicalMsg,
      items: [],
    };
  }
}

async function compressReceiptImage(file: File): Promise<{
  imageBase64: string;
  mimeType: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo da imagem.'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('Imagem vazia.'));
        return;
      }

      const img = new Image();
      img.onerror = () => {
        // Fallback: send original file as base64 if browser cannot decode (e.g. HEIC)
        resolve({
          imageBase64: dataUrl,
          mimeType: file.type || 'image/jpeg',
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
          });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.84);
        resolve({
          imageBase64: compressed,
          mimeType: 'image/jpeg',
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
  ignoredItems: IgnoredItem[]
): Promise<{ draft: NfceReceiptDraft; error?: string }> {
  const todayISO = getTodayISO();

  try {
    const { imageBase64, mimeType } = await compressReceiptImage(file);
    const resp = await fetch('/api/nfce/parse-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64, mimeType }),
    });

    const data = (await resp.json()) as RawParsedNfceResponse;

    if (resp.ok && data.success && Array.isArray(data.items) && data.items.length > 0) {
      const mappedItems: NfceDraftItem[] = data.items.map((it, idx) =>
        classifyReceiptLine(
          it.name,
          inferCategoryFromName(it.name),
          it.quantity || 1,
          it.unit || 'un',
          it.unitPrice || 0,
          pantryItems,
          ignoredItems,
          `photo-nfce-${idx}-${Date.now()}`
        )
      );

      return {
        draft: {
          marketName: data.marketName || 'Estabelecimento (Foto)',
          date: data.date || todayISO,
          accessKey: null,
          totalAmount: data.totalAmount ?? null,
          sourceNote:
            'Cupom extraído automaticamente da foto com IA. Confira quantidades e preços antes de confirmar.',
          items: mappedItems,
        },
      };
    }

    return {
      draft: {
        marketName: data.partial?.marketName || 'Estabelecimento',
        date: data.partial?.date || todayISO,
        accessKey: null,
        totalAmount: data.partial?.totalAmount ?? null,
        sourceNote:
          data.message ||
          'Não foi possível extrair os itens da foto. Tente uma imagem mais nítida ou preencha manualmente.',
        items: [],
      },
      error: data.message,
    };
  } catch {
    return {
      draft: {
        marketName: 'Estabelecimento',
        date: todayISO,
        accessKey: null,
        totalAmount: null,
        sourceNote:
          'Falha na comunicação ao enviar a foto do cupom. Tente novamente ou adicione os itens manualmente.',
        items: [],
      },
      error: 'Falha de rede ao enviar a foto do cupom.',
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
