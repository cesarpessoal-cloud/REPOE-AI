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

const MAX_IMAGE_PAYLOAD_BYTES = 300 * 1024; // 300 KB target

function estimateBase64Bytes(dataUrlOrBase64: string): number {
  const clean = dataUrlOrBase64.replace(/^data:[^;]+;base64,/i, '');
  return Math.ceil((clean.length * 3) / 4);
}

function encodeCanvasToBoundedJpeg(
  canvas: HTMLCanvasElement,
  initialQuality = 0.75
): string {
  const qualities = [initialQuality, 0.65, 0.55, 0.45];
  let best = canvas.toDataURL('image/jpeg', initialQuality);
  if (estimateBase64Bytes(best) <= MAX_IMAGE_PAYLOAD_BYTES) {
    return best;
  }

  for (let i = 1; i < qualities.length; i++) {
    const attempt = canvas.toDataURL('image/jpeg', qualities[i]);
    best = attempt;
    if (estimateBase64Bytes(attempt) <= MAX_IMAGE_PAYLOAD_BYTES) {
      return attempt;
    }
  }

  // If still above 300 KB (e.g. ultra-noisy 1280px photo), scale canvas down 75%
  const scaledCanvas = document.createElement('canvas');
  scaledCanvas.width = Math.max(400, Math.round(canvas.width * 0.75));
  scaledCanvas.height = Math.max(400, Math.round(canvas.height * 0.75));
  const sCtx = scaledCanvas.getContext('2d');
  if (sCtx) {
    sCtx.fillStyle = '#FFFFFF';
    sCtx.fillRect(0, 0, scaledCanvas.width, scaledCanvas.height);
    sCtx.drawImage(canvas, 0, 0, scaledCanvas.width, scaledCanvas.height);
    const smaller = scaledCanvas.toDataURL('image/jpeg', 0.68);
    if (estimateBase64Bytes(smaller) < estimateBase64Bytes(best)) {
      return smaller;
    }
  }

  return best;
}

async function compressImageFileToJpeg(file: File): Promise<PreparedReceiptPayload> {
  const objectUrl = URL.createObjectURL(file);

  const loadImage = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('IMAGE_DECODE_ERROR'));
      img.src = src;
    });

  try {
    let img: HTMLImageElement;
    try {
      img = await loadImage(objectUrl);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }

    const maxDim = 1280;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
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
      throw new Error('Não foi possível preparar o canvas para comprimir a imagem.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const compressed = encodeCanvasToBoundedJpeg(canvas, 0.75);
    return {
      mode: 'image',
      imageBase64: compressed,
      mimeType: 'image/jpeg',
      isPdf: false,
      sourceType: 'photo_canvas',
    };
  } catch (err) {
    // Only fall back to raw data URL if small enough and decodable isn't available (e.g., HEIC)
    if (err instanceof Error && err.message === 'IMAGE_DECODE_ERROR') {
      if (file.size <= 1_800_000) {
        const rawDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () =>
            reject(new Error('Falha ao ler o arquivo da imagem selecionada.'));
          reader.onload = () =>
            resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.readAsDataURL(file);
        });
        if (rawDataUrl) {
          return {
            mode: 'image',
            imageBase64: rawDataUrl,
            mimeType: file.type || 'image/jpeg',
            isPdf: false,
            sourceType: 'photo_canvas',
          };
        }
      }
      throw new Error(
        'Não foi possível decodificar esta imagem no navegador. Tente tirar a foto novamente ou usar JPG/PNG.'
      );
    }
    throw err;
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

function formatAiHttpDiagnostic(
  status: number,
  serverMessage?: string | null,
  rawBody?: string
): string {
  const msg = (serverMessage || '').trim();
  const lower = `${msg} ${rawBody || ''}`.toLowerCase();

  if (
    status === 503 ||
    lower.includes('gemini_api_key') ||
    lower.includes('api key not valid') ||
    lower.includes('settings > secrets')
  ) {
    return (
      msg ||
      `Chave GEMINI_API_KEY ausente na Vercel ou não configurada no servidor (HTTP ${status}).`
    );
  }
  if (status === 401 || status === 403) {
    return (
      msg ||
      `Chave GEMINI_API_KEY inválida ou sem permissão no servidor (HTTP ${status}).`
    );
  }
  if (status === 404) {
    return `Rota da IA (/api/nfce/parse-photo) não encontrada no servidor (HTTP 404). Verifique o deploy na Vercel.`;
  }
  if (status === 413) {
    return (
      msg ||
      'Arquivo enviado excedeu o limite permitido pelo servidor (HTTP 413).'
    );
  }
  if (status === 429) {
    return (
      msg ||
      'Limite de requisições da IA atingido (HTTP 429). Aguarde instantes e tente novamente.'
    );
  }
  if (status === 504 || status === 408) {
    return (
      msg ||
      `Tempo esgotado ao processar a nota com a IA (HTTP ${status}). Tente novamente.`
    );
  }
  if (msg) {
    return `${msg} (HTTP ${status})`;
  }
  return `Erro no servidor ao ler nota com IA (HTTP ${status}).`;
}

export async function parseNfcePhotoWithGemini(
  file: File,
  pantryItems: PantryItem[],
  ignoredItems: IgnoredItem[],
  existingCategories: string[] = []
): Promise<{ draft: NfceReceiptDraft; error?: string }> {
  const todayISO = getTodayISO();
  const isPdfFile =
    file.type.toLowerCase() === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf');

  try {
    const prepared = await prepareReceiptFileForGemini(file);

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

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 45_000);

    let resp: Response;
    try {
      resp = await fetch('/api/nfce/parse-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(timeoutId);
    }

    const rawText = await resp.text();
    let data: RawParsedNfceResponse | null = null;
    try {
      data = JSON.parse(rawText) as RawParsedNfceResponse;
    } catch {
      data = null;
    }

    if (!resp.ok || !data) {
      const diagnostic = formatAiHttpDiagnostic(
        resp.status,
        data?.message,
        rawText
      );
      return {
        draft: {
          marketName: 'Estabelecimento',
          date: todayISO,
          accessKey: null,
          totalAmount: null,
          sourceNote: diagnostic,
          technicalError: `HTTP ${resp.status}${
            rawText && !data ? ` · ${rawText.slice(0, 140)}` : ''
          }`,
          items: [],
        },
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
          sourceNote: prepared.isPdf
            ? prepared.mode === 'text'
              ? 'Texto do PDF extraído localmente e estruturado com IA. Confira itens, categoria e valores.'
              : 'Página do PDF digitalizada, comprimida e lida com IA. Confira itens, categoria e valores.'
            : 'Nota extraída automaticamente da imagem comprimida com IA. Confira quantidades e valores antes de confirmar.',
          items: mappedItems,
        },
      };
    }

    const fallbackMsg =
      data.message ||
      (prepared.isPdf
        ? 'Não foi possível extrair os itens deste PDF. Tente outro arquivo ou preencha manualmente.'
        : 'Não foi possível extrair os itens da foto. Tente uma imagem mais nítida ou preencha manualmente.');

    return {
      draft: {
        marketName: data.partial?.marketName || 'Estabelecimento',
        date: data.partial?.date || todayISO,
        accessKey: extractNfceAccessKey(data.partial?.accessKey),
        totalAmount: data.partial?.totalAmount ?? null,
        sourceNote: fallbackMsg,
        items: [],
      },
      error: fallbackMsg,
    };
  } catch (err) {
    let errMsg: string;
    if (err instanceof DOMException && err.name === 'AbortError') {
      errMsg =
        'Tempo esgotado (timeout após 45s) ao aguardar a resposta da IA. Verifique sua conexão e tente novamente.';
    } else if (
      err instanceof TypeError &&
      /fetch|network|failed/i.test(err.message)
    ) {
      errMsg =
        'Erro de rede ao conectar com o servidor (/api/nfce/parse-photo). Verifique sua internet ou se o endpoint está publicado.';
    } else if (err instanceof Error && err.message.trim()) {
      errMsg = err.message;
    } else {
      errMsg = isPdfFile
        ? 'Falha inesperada ao processar o PDF da nota.'
        : 'Falha inesperada ao processar a imagem da nota.';
    }

    return {
      draft: {
        marketName: 'Estabelecimento',
        date: todayISO,
        accessKey: null,
        totalAmount: null,
        sourceNote: errMsg,
        technicalError:
          err instanceof Error ? `${err.name}: ${err.message}` : String(err),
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
