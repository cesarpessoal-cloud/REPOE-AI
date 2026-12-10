import { GoogleGenAI, Type } from '@google/genai';

export interface ApiRequest {
  method?: string;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (payload: unknown) => void;
  setHeader?: (name: string, value: string) => void;
  end?: () => void;
}

interface ParsedNfceItem {
  name: string;
  quantity: number;
  unit: 'un' | 'kg' | 'g' | 'L' | 'ml' | 'pct';
  unitPrice: number;
  totalPrice: number;
  suggestedCategory?: string;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

const GEMINI_TIMEOUT_MS = 26_000;

function normalizeUnit(
  rawUnit: string
): 'un' | 'kg' | 'g' | 'L' | 'ml' | 'pct' {
  const u = rawUnit.toLowerCase().trim();
  if (u === 'kg' || u === 'kilo' || u === 'quilo') return 'kg';
  if (u === 'g' || u === 'gr' || u === 'grama') return 'g';
  if (u === 'l' || u === 'lt' || u === 'litro') return 'L';
  if (u === 'ml') return 'ml';
  if (u === 'pct' || u === 'pc' || u === 'pt' || u === 'fardo') return 'pct';
  return 'un';
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseBodyObject(body: unknown): Record<string, unknown> {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (typeof body === 'object') {
    return body as Record<string, unknown>;
  }
  return {};
}

const EXTRACTION_INSTRUCTIONS =
  'Analise este documento fiscal, pedido de delivery (iFood, Rappi, Mercado Livre, etc.) ou recibo brasileiro (NFC-e de supermercado/farmácia/posto, DANFE NF-e modelo 55, NFS-e de serviços/oficina mecânica ou recibo simples). ' +
  'Extraia com precisão:\n' +
  '- marketName: nome fantasia ou razão social do estabelecimento, prestador de serviço, oficina, posto ou loja.\n' +
  '- date: data da emissão/pedido no formato YYYY-MM-DD (ou string vazia se ilegível).\n' +
  '- accessKey: se houver chave de acesso NF-e/NFC-e de 44 dígitos visível no documento/texto/código de barras, retorne apenas os 44 dígitos numéricos; caso contrário string vazia.\n' +
  '- subtotalAmount: soma/subtotal dos produtos ou serviços antes de frete, taxas e descontos em reais (ou 0 se não especificado).\n' +
  '- deliveryFee: valor do frete / taxa de entrega / delivery em reais (0 se gratuito ou inexistente).\n' +
  '- serviceFee: valor da taxa de conveniência, taxa de serviço, taxa operacional, taxa de embalagem ou gorjeta em reais (0 se não houver).\n' +
  '- otherFees: soma de quaisquer outras taxas extras, sacola ou acréscimos cobrados no recibo em reais (0 se não houver).\n' +
  '- discountAmount: valor total dos descontos, cupons promocionais ou abatimentos concedidos no recibo (retorne sempre número positivo em reais; 0 se não houver).\n' +
  '- totalAmount: valor total FINAL efetivamente pago na nota/recibo/pedido em reais (após somar frete/taxas e descontar cupons/descontos).\n' +
  '- isFuelReceipt: true se for abastecimento de combustível em posto.\n' +
  '- isVehicleService: true se for nota/NFS-e/recibo de oficina mecânica, troca de óleo, revisão automotiva, autopeças, funilaria, alinhamento, pneus ou manutenção de veículo.\n' +
  '- vehiclePlate: se constar placa de veículo na discriminação, observações ou dados adicionais (ex: ABC1D23 ou ABC-1234), extraia a placa; caso contrário string vazia.\n' +
  '- vehicleModel: se constar marca/modelo de veículo (ex: Renault Clio, Fiat Fastback, Clio, Fastback, etc.), extraia o modelo; caso contrário string vazia.\n' +
  '- odometerKm: se constar quilometragem / KM / odômetro do veículo na observação ou texto da nota, extraia apenas o número inteiro (ex: 84200); caso contrário 0.\n' +
  '- items: lista de todos os produtos, peças, combustíveis ou serviços discriminados. IMPORTANTE: NÃO inclua frete, taxa de entrega, taxa de conveniência, taxa de serviço ou descontos duplicados dentro de `items`; informe esses encargos/descontos nos campos dedicados (`deliveryFee`, `serviceFee`, `otherFees`, `discountAmount`) além do `totalAmount` final pago. Caso seja uma NFS-e de serviço com apenas uma descrição geral e um valor total, crie 1 item com o nome do serviço, quantidade 1, unidade "un", unitPrice e totalPrice iguais ao valor do serviço. Para cada item, informe também suggestedCategory escolhendo a categoria mais adequada entre: "Mercearia", "Hortifruti", "Açougue e Frios", "Padaria", "Bebidas", "Limpeza", "Higiene", "Saúde/Farmácia", "Combustível", "Veículos / Manutenção" ou "Outros".';

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    marketName: {
      type: Type.STRING,
      description:
        'Nome fantasia ou razão social do estabelecimento ou prestador.',
    },
    date: {
      type: Type.STRING,
      description: 'Data da emissão em YYYY-MM-DD, ou vazio se ilegível.',
    },
    accessKey: {
      type: Type.STRING,
      description:
        'Chave de acesso NF-e/NFC-e com 44 dígitos numéricos, ou vazio.',
    },
    subtotalAmount: {
      type: Type.NUMBER,
      description:
        'Subtotal dos itens antes de frete, taxas e descontos em reais, ou 0.',
    },
    deliveryFee: {
      type: Type.NUMBER,
      description: 'Valor de frete / taxa de entrega em reais, ou 0.',
    },
    serviceFee: {
      type: Type.NUMBER,
      description:
        'Valor de taxa de conveniência / taxa de serviço / taxa operacional em reais, ou 0.',
    },
    otherFees: {
      type: Type.NUMBER,
      description: 'Outras taxas extras ou acréscimos em reais, ou 0.',
    },
    discountAmount: {
      type: Type.NUMBER,
      description:
        'Valor positivo dos descontos ou cupons aplicados no recibo em reais, ou 0.',
    },
    totalAmount: {
      type: Type.NUMBER,
      description: 'Valor total final efetivamente pago na nota ou recibo em reais.',
    },
    isFuelReceipt: {
      type: Type.BOOLEAN,
      description: 'True se for abastecimento de combustível em posto.',
    },
    isVehicleService: {
      type: Type.BOOLEAN,
      description:
        'True se for oficina, revisão, troca de óleo, autopeças ou serviço veicular.',
    },
    vehiclePlate: {
      type: Type.STRING,
      description:
        'Placa do veículo identificada nas observações/dados adicionais, ou vazio.',
    },
    vehicleModel: {
      type: Type.STRING,
      description:
        'Modelo do veículo identificado (ex.: Renault Clio, Fiat Fastback), ou vazio.',
    },
    odometerKm: {
      type: Type.NUMBER,
      description:
        'Quilometragem / odômetro (KM) identificado no documento, ou 0.',
    },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description: 'Nome do produto, peça, combustível ou serviço.',
          },
          quantity: {
            type: Type.NUMBER,
            description:
              'Quantidade comprada (ex.: litros, kg, unidades, horas).',
          },
          unit: {
            type: Type.STRING,
            description: 'Unidade: un, kg, g, L, ml ou pct.',
          },
          unitPrice: {
            type: Type.NUMBER,
            description: 'Preço unitário ou por litro em reais.',
          },
          totalPrice: {
            type: Type.NUMBER,
            description: 'Valor total deste item/serviço em reais.',
          },
          suggestedCategory: {
            type: Type.STRING,
            description: 'Categoria sugerida para o item ou serviço.',
          },
        },
      },
    },
  },
};

interface ClassifiedGeminiError {
  status: number;
  message: string;
  code: string;
  retryable: boolean;
}

function extractReadableErrorText(err: unknown): string {
  const raw =
    err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Avoid passing raw JSON strings to end users; inspect nested fields if present
  if (trimmed.startsWith('{') || trimmed.includes('"error"')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: string; status?: string; code?: number };
        message?: string;
        status?: string;
      };
      const nestedMsg = parsed?.error?.message || parsed?.message || '';
      const nestedStatus = parsed?.error?.status || parsed?.status || '';
      const nestedCode = parsed?.error?.code ? String(parsed.error.code) : '';
      return `${nestedCode} ${nestedStatus} ${nestedMsg}`.trim();
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function classifyGeminiError(
  err: unknown,
  isTextMode: boolean,
  isPdf: boolean
): ClassifiedGeminiError {
  const readable = extractReadableErrorText(err);
  const lower = readable.toLowerCase();
  const statusProp =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  if (
    lower.includes('timeout') ||
    lower.includes('tempo esgotado') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('etimedout') ||
    statusProp === 504 ||
    statusProp === 408
  ) {
    return {
      status: 504,
      code: 'AI_TIMEOUT',
      retryable: true,
      message:
        'A leitura com IA demorou mais do que o esperado. Tente novamente ou preencha os dados manualmente.',
    };
  }

  if (
    statusProp === 401 ||
    statusProp === 403 ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    return {
      status: 403,
      code: 'INVALID_API_KEY',
      retryable: false,
      message:
        'A chave da IA no servidor está inválida ou sem permissão. Use URL/Chave ou preencha os dados manualmente.',
    };
  }

  if (
    statusProp === 503 ||
    statusProp === 502 ||
    lower.includes('high demand') ||
    lower.includes('alta procura') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('spikes in demand') ||
    lower.includes('try again later') ||
    lower.includes('capacity')
  ) {
    return {
      status: 503,
      code: 'AI_HIGH_DEMAND',
      retryable: true,
      message:
        'A IA está com alta procura neste momento e não conseguiu concluir a leitura. Tente novamente em instantes ou preencha manualmente.',
    };
  }

  if (
    statusProp === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    return {
      status: 429,
      code: 'AI_RATE_LIMIT',
      retryable: true,
      message:
        'Limite temporário de requisições da IA atingido. Aguarde alguns segundos e tente novamente, ou preencha manualmente.',
    };
  }

  if (statusProp === 404 || lower.includes('not_found')) {
    return {
      status: 502,
      code: 'AI_MODEL_UNAVAILABLE',
      retryable: true,
      message:
        'O serviço de leitura por IA está temporariamente indisponível. Tente novamente ou preencha manualmente.',
    };
  }

  const label = isTextMode
    ? 'o texto do PDF'
    : isPdf
    ? 'a página do PDF'
    : 'a imagem do cupom';

  return {
    status: 502,
    code: 'AI_TEMP_ERROR',
    retryable: true,
    message: `Não foi possível processar ${label} com a IA no momento. Tente novamente ou preencha os dados manualmente.`,
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end?.();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({
      success: false,
      code: 'METHOD_NOT_ALLOWED',
      retryable: false,
      message: 'Método não permitido. Use POST.',
    });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      success: false,
      code: 'MISSING_API_KEY',
      retryable: false,
      message:
        'Leitura por IA indisponível: chave GEMINI_API_KEY não configurada no servidor.',
    });
    return;
  }

  const body = parseBodyObject(req.body);
  const extractedText =
    typeof body.extractedText === 'string' ? body.extractedText.trim() : '';
  const sourceType =
    typeof body.sourceType === 'string' ? body.sourceType.trim() : '';
  const rawBase64 =
    typeof body.imageBase64 === 'string'
      ? body.imageBase64.trim()
      : typeof body.fileBase64 === 'string'
      ? body.fileBase64.trim()
      : '';
  const mimeType =
    typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';

  const isTextMode = extractedText.length > 0;
  const isPdf = isTextMode || mimeType === 'application/pdf' || sourceType === 'pdf_canvas';

  if (!isTextMode) {
    if (!rawBase64 || !ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      res.status(400).json({
        success: false,
        code: 'INVALID_FILE_FORMAT',
        retryable: false,
        message:
          'Envie o texto do PDF ou uma imagem válida (JPG, PNG, WEBP, HEIC ou PDF).',
      });
      return;
    }
  }

  const cleanBase64 = isTextMode
    ? ''
    : rawBase64.replace(/^data:[^;]+;base64,/i, '');

  if (!isTextMode && cleanBase64.length > 5_200_000) {
    res.status(413).json({
      success: false,
      message:
        'A imagem enviada excedeu o limite do servidor (HTTP 413). Tire a foto novamente ou use um arquivo menor.',
    });
    return;
  }

  try {
    const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
    const parts = isTextMode
      ? [
          {
            text:
              `${EXTRACTION_INSTRUCTIONS}\n\n` +
              `=== TEXTO EXTRAÍDO DO PDF DA NOTA FISCAL ===\n` +
              extractedText.slice(0, 50_000),
          },
        ]
      : [
          {
            inlineData: {
              mimeType: normalizedMime,
              data: cleanBase64,
            },
          },
          {
            text: EXTRACTION_INSTRUCTIONS,
          },
        ];

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
        },
      }),
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(
          () => reject(new Error('TIMEOUT: Tempo esgotado ao aguardar a IA.')),
          GEMINI_TIMEOUT_MS
        );
      }),
    ]).finally(() => {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      res.status(502).json({
        success: false,
        code: 'AI_EMPTY_RESPONSE',
        retryable: true,
        message: isPdf
          ? 'A IA não retornou dados legíveis para este PDF. Tente novamente ou preencha manualmente.'
          : 'A IA não retornou dados legíveis para esta foto. Tente novamente ou preencha manualmente.',
      });
      return;
    }

    const parsed = JSON.parse(rawText) as {
      marketName?: string;
      date?: string;
      accessKey?: string;
      subtotalAmount?: number;
      deliveryFee?: number;
      serviceFee?: number;
      otherFees?: number;
      discountAmount?: number;
      totalAmount?: number;
      isFuelReceipt?: boolean;
      isVehicleService?: boolean;
      vehiclePlate?: string;
      vehicleModel?: string;
      odometerKm?: number;
      items?: Array<{
        name?: string;
        quantity?: number;
        unit?: string;
        unitPrice?: number;
        totalPrice?: number;
        suggestedCategory?: string;
      }>;
    };

    const roundMoneyPositive = (val: unknown): number | null =>
      typeof val === 'number' && Number.isFinite(val) && val > 0
        ? Math.round(val * 100) / 100
        : null;

    const cleanSubtotal = roundMoneyPositive(parsed.subtotalAmount);
    const cleanDeliveryFee = roundMoneyPositive(parsed.deliveryFee);
    const cleanServiceFee = roundMoneyPositive(parsed.serviceFee);
    const cleanOtherFees = roundMoneyPositive(parsed.otherFees);
    const cleanDiscount =
      typeof parsed.discountAmount === 'number' &&
      Number.isFinite(parsed.discountAmount) &&
      parsed.discountAmount !== 0
        ? Math.round(Math.abs(parsed.discountAmount) * 100) / 100
        : null;
    const cleanTotal = roundMoneyPositive(parsed.totalAmount);

    const extractedKeyDigits =
      typeof parsed.accessKey === 'string'
        ? parsed.accessKey.replace(/\D/g, '')
        : '';
    const validAccessKey =
      extractedKeyDigits.length === 44 ? extractedKeyDigits : null;

    const cleanPlate =
      typeof parsed.vehiclePlate === 'string' && parsed.vehiclePlate.trim()
        ? parsed.vehiclePlate.trim().toUpperCase()
        : null;
    const cleanModel =
      typeof parsed.vehicleModel === 'string' && parsed.vehicleModel.trim()
        ? parsed.vehicleModel.trim()
        : null;
    const cleanOdo =
      typeof parsed.odometerKm === 'number' &&
      Number.isFinite(parsed.odometerKm) &&
      parsed.odometerKm > 0
        ? Math.round(parsed.odometerKm)
        : null;

    const normalizedItems: ParsedNfceItem[] = Array.isArray(parsed.items)
      ? parsed.items
          .filter(
            (it) => typeof it.name === 'string' && it.name.trim().length > 0
          )
          .map((it) => {
            const qty =
              typeof it.quantity === 'number' && it.quantity > 0
                ? Math.round(it.quantity * 1000) / 1000
                : 1;
            const tot =
              typeof it.totalPrice === 'number' && it.totalPrice >= 0
                ? Math.round(it.totalPrice * 100) / 100
                : 0;
            const unitPrice =
              typeof it.unitPrice === 'number' && it.unitPrice > 0
                ? Math.round(it.unitPrice * 1000) / 1000
                : qty > 0 && tot > 0
                ? Math.round((tot / qty) * 1000) / 1000
                : 0;

            return {
              name: String(it.name).trim(),
              quantity: qty,
              unit: normalizeUnit(String(it.unit || 'un')),
              unitPrice,
              totalPrice:
                tot > 0 ? tot : Math.round(qty * unitPrice * 100) / 100,
              suggestedCategory:
                typeof it.suggestedCategory === 'string' &&
                it.suggestedCategory.trim()
                  ? it.suggestedCategory.trim()
                  : undefined,
            };
          })
      : [];

    if (normalizedItems.length === 0) {
      res.status(200).json({
        success: false,
        partial: {
          marketName: parsed.marketName || null,
          date:
            parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)
              ? parsed.date
              : null,
          accessKey: validAccessKey,
          subtotalAmount: cleanSubtotal,
          deliveryFee: cleanDeliveryFee,
          serviceFee: cleanServiceFee,
          otherFees: cleanOtherFees,
          discountAmount: cleanDiscount,
          totalAmount: cleanTotal,
        },
        message: isPdf
          ? 'O PDF foi lido, mas nenhum item ou serviço ficou legível. Tente outro arquivo ou adicione manualmente.'
          : 'A imagem foi lida, mas nenhum item ficou legível. Tente aproximar a câmera dos produtos ou adicione manualmente.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      marketName:
        parsed.marketName?.trim() ||
        (isPdf ? 'Estabelecimento (PDF)' : 'Estabelecimento (Foto)'),
      date:
        parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)
          ? parsed.date
          : null,
      accessKey: validAccessKey,
      subtotalAmount: cleanSubtotal,
      deliveryFee: cleanDeliveryFee,
      serviceFee: cleanServiceFee,
      otherFees: cleanOtherFees,
      discountAmount: cleanDiscount,
      totalAmount: cleanTotal,
      isFuelReceipt: Boolean(parsed.isFuelReceipt),
      isVehicleService: Boolean(parsed.isVehicleService),
      vehiclePlate: cleanPlate,
      vehicleModel: cleanModel,
      odometerKm: cleanOdo,
      items: normalizedItems,
    });
  } catch (err) {
    console.error('[Repõe Aí / Gemini OCR]', err);
    const mapped = classifyGeminiError(err, isTextMode, isPdf);
    res.status(mapped.status).json({
      success: false,
      code: mapped.code,
      retryable: mapped.retryable,
      message: mapped.message,
    });
  }
}
