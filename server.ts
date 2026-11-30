import 'dotenv/config';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface ParsedNfceItem {
  name: string;
  quantity: number;
  unit: 'un' | 'kg' | 'g' | 'L' | 'ml' | 'pct';
  unitPrice: number;
  totalPrice: number;
}

function isPrivateOrLoopbackIP(ip: string): boolean {
  if (!net.isIP(ip)) return true;

  // IPv4 checks
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  // IPv6 checks
  const normalized = ip.toLowerCase();
  if (
    normalized === '::1' ||
    normalized === '::' ||
    normalized.startsWith('fe80:') ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('::ffff:127.') ||
    normalized.startsWith('::ffff:10.') ||
    normalized.startsWith('::ffff:169.254.') ||
    normalized.startsWith('::ffff:192.168.')
  ) {
    return true;
  }
  return false;
}

function isAllowedSefazHost(hostname: string): boolean {
  const host = hostname.toLowerCase().trim();
  if (!host || net.isIP(host)) return false;
  if (host === 'localhost' || host.endsWith('.local')) return false;
  if (!host.endsWith('.gov.br')) return false;

  const allowedFragments = [
    'sefaz',
    'fazenda',
    'sefa',
    'sef',
    'sefin',
    'nfce',
    'svrs',
    'satsp',
    'portalsped',
    'set.',
  ];
  return allowedFragments.some((frag) => host.includes(frag));
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' '));
}

function parseBrazilianNumber(raw: string): number {
  const cleaned = raw.replace(/[^\d.,-]/g, '').trim();
  if (!cleaned) return 0;
  // Convert 1.234,56 -> 1234.56
  if (cleaned.includes(',')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const num = Number(normalized);
    return Number.isFinite(num) ? num : 0;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function normalizeUnit(rawUnit: string): 'un' | 'kg' | 'g' | 'L' | 'ml' | 'pct' {
  const u = rawUnit.toLowerCase().trim();
  if (u === 'kg' || u === 'kilo' || u === 'quilo') return 'kg';
  if (u === 'g' || u === 'gr' || u === 'grama') return 'g';
  if (u === 'l' || u === 'lt' || u === 'litro') return 'L';
  if (u === 'ml') return 'ml';
  if (u === 'pct' || u === 'pc' || u === 'pt' || u === 'fardo') return 'pct';
  return 'un';
}

function extractAccessKeyFromInput(input: string): string | null {
  const digitsOnly = input.replace(/\D/g, '');
  if (digitsOnly.length === 44) return digitsOnly;
  const match = input.match(/\b(\d{44})\b/);
  return match ? match[1] : null;
}

const UF_BY_CODE: Record<string, string> = {
  '11': 'RO', '12': 'AC', '13': 'AM', '14': 'RR', '15': 'PA', '16': 'AP', '17': 'TO',
  '21': 'MA', '22': 'PI', '23': 'CE', '24': 'RN', '25': 'PB', '26': 'PE', '27': 'AL',
  '28': 'SE', '29': 'BA', '31': 'MG', '32': 'ES', '33': 'RJ', '35': 'SP', '41': 'PR',
  '42': 'SC', '43': 'RS', '50': 'MS', '51': 'MT', '52': 'GO', '53': 'DF',
};

function extractDateFromAccessKey(accessKey: string | null): string | null {
  if (!accessKey || accessKey.length !== 44) return null;
  const yy = Number(accessKey.slice(2, 4));
  const mm = Number(accessKey.slice(4, 6));
  if (yy >= 15 && yy <= 99 && mm >= 1 && mm <= 12) {
    const today = new Date();
    const year = 2000 + yy;
    const day =
      year === today.getFullYear() && mm === today.getMonth() + 1
        ? String(today.getDate()).padStart(2, '0')
        : '01';
    return `${year}-${String(mm).padStart(2, '0')}-${day}`;
  }
  return null;
}

function getUfFromAccessKey(accessKey: string | null): string | null {
  if (!accessKey || accessKey.length !== 44) return null;
  return UF_BY_CODE[accessKey.slice(0, 2)] || null;
}

function parseSefazHtml(html: string): {
  marketName: string | null;
  date: string | null;
  totalAmount: number | null;
  hasCaptcha: boolean;
  items: ParsedNfceItem[];
} {
  const lowerHtml = html.toLowerCase();
  const hasCaptcha =
    lowerHtml.includes('g-recaptcha') ||
    lowerHtml.includes('h-captcha') ||
    lowerHtml.includes('captcha') ||
    lowerHtml.includes('sou humano');

  // Market name patterns across Brazilian SEFAZ portals
  const marketMatch =
    html.match(/<div[^>]*id=["']u20["'][^>]*>([\s\S]*?)<\/div>/i) ||
    html.match(/<div[^>]*class=["'][^"']*txtTopo[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
    html.match(/<span[^>]*class=["'][^"']*txtTopo[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) ||
    html.match(/Raz[aã]o Social[^<]*<\/[^>]+>\s*<[^>]+>([\s\S]*?)<\/[^>]+>/i);

  const marketName = marketMatch ? stripTags(marketMatch[1]) : null;

  // Date pattern dd/mm/yyyy
  const dateMatch = html.match(/\b(\d{2})\/(\d{2})\/(20\d{2})\b/);
  const date = dateMatch
    ? `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`
    : null;

  // Total pattern
  const totalMatch =
    html.match(/Valor\s+(?:total|a\s+pagar)[^<]*<\/[^>]+>\s*<[^>]*>([\s\S]*?)<\/[^>]+>/i) ||
    html.match(/class=["'][^"']*totalNumb[^"']*txtMax[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) ||
    html.match(/class=["'][^"']*txtMax[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
  const parsedTotal = totalMatch
    ? parseBrazilianNumber(stripTags(totalMatch[1]))
    : 0;

  const items: ParsedNfceItem[] = [];

  // Pattern 1: SVRS / SP / RJ / PR table rows (class="txtTit" + "Rqtd" + "RUN" + "RvlUnit")
  const rowMatches =
    html.match(/<tr[^>]*id=["']Item[^"']*["'][^>]*>[\s\S]*?<\/tr>/gi) || [];
  for (const row of rowMatches) {
    const titleM = row.match(
      /class=["'][^"']*txtTit[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
    );
    const qtyM = row.match(
      /class=["'][^"']*Rqtd[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
    );
    const unitM = row.match(
      /class=["'][^"']*RUN[^"']*["'][^>]*>[\s\S]*?:\s*([A-Za-z]+)/i
    );
    const unitPriceM = row.match(
      /class=["'][^"']*RvlUnit[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
    );
    const totalM = row.match(
      /class=["'][^"']*valor[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
    );

    if (titleM) {
      const name = stripTags(titleM[1]);
      const quantity = qtyM
        ? Math.max(0.01, parseBrazilianNumber(stripTags(qtyM[1])))
        : 1;
      const unit = unitM ? normalizeUnit(unitM[1]) : 'un';
      const unitPrice = unitPriceM
        ? parseBrazilianNumber(stripTags(unitPriceM[1]))
        : 0;
      const totalPrice = totalM
        ? parseBrazilianNumber(stripTags(totalM[1]))
        : Math.round(quantity * unitPrice * 100) / 100;

      if (name) {
        items.push({
          name,
          quantity,
          unit,
          unitPrice:
            unitPrice > 0
              ? unitPrice
              : quantity > 0
              ? Math.round((totalPrice / quantity) * 100) / 100
              : 0,
          totalPrice,
        });
      }
    }
  }

  // Pattern 2: Alternative table layouts (class="txtTit2" or 4+ <td> rows inside #tabResult)
  if (items.length === 0) {
    const tabResultMatch = html.match(
      /<table[^>]*id=["']tabResult["'][^>]*>([\s\S]*?)<\/table>/i
    );
    if (tabResultMatch) {
      const trs = tabResultMatch[1].match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi) || [];
      for (const tr of trs) {
        const tds = tr.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
        if (tds.length >= 2) {
          const firstCell = tds[0] ?? '';
          const lastCell = tds[tds.length - 1] ?? '';
          const name = stripTags(firstCell).replace(/\(C[oó]digo:.*?\)/i, '').trim();
          const joined = tds.map((t) => stripTags(t)).join(' ');
          const qm = joined.match(/Qtde\.?:\s*([\d.,]+)/i);
          const um = joined.match(/UN:\s*([A-Za-z]+)/i);
          const vlm = joined.match(/Vl\.?\s*Unit\.?:\s*([\d.,]+)/i);
          const totm = stripTags(lastCell).match(/([\d.,]+)/);
          const quantity = qm ? Math.max(0.01, parseBrazilianNumber(qm[1])) : 1;
          const unit = um ? normalizeUnit(um[1]) : 'un';
          const unitPrice = vlm ? parseBrazilianNumber(vlm[1]) : 0;
          const totalPrice = totm
            ? parseBrazilianNumber(totm[1])
            : Math.round(quantity * unitPrice * 100) / 100;

          if (name && (unitPrice > 0 || totalPrice > 0)) {
            items.push({
              name,
              quantity,
              unit,
              unitPrice:
                unitPrice > 0
                  ? unitPrice
                  : quantity > 0
                  ? Math.round((totalPrice / quantity) * 100) / 100
                  : 0,
              totalPrice,
            });
          }
        }
      }
    }
  }

  const computedSum =
    items.length > 0
      ? Math.round(items.reduce((acc, it) => acc + it.totalPrice, 0) * 100) / 100
      : 0;

  return {
    marketName,
    date,
    totalAmount: parsedTotal > 0 ? parsedTotal : computedSum > 0 ? computedSum : null,
    hasCaptcha,
    items,
  };
}

async function fetchSafeSefazHtml(initialUrl: URL): Promise<globalThis.Response> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= 3; hop++) {
    if (!isAllowedSefazHost(currentUrl.hostname)) {
      throw new Error('HOST_NOT_ALLOWED');
    }

    const resolved = await dns.lookup(currentUrl.hostname, { all: true });
    if (
      resolved.length === 0 ||
      resolved.some((entry) => isPrivateOrLoopbackIP(entry.address))
    ) {
      throw new Error('PRIVATE_IP_BLOCKED');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36',
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.7',
        },
      });
      clearTimeout(timeoutId);

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === 3) {
          return response;
        }
        currentUrl = new URL(location, currentUrl);
        if (currentUrl.protocol !== 'https:' && currentUrl.protocol !== 'http:') {
          throw new Error('HOST_NOT_ALLOWED');
        }
        continue;
      }

      return response;
    } catch (err) {
      clearTimeout(timeoutId);
      throw err;
    }
  }

  throw new Error('TOO_MANY_REDIRECTS');
}

async function handleConsultarNota(req: Request, res: Response) {
  const rawInput =
    typeof req.body?.url === 'string'
      ? req.body.url.trim()
      : typeof req.body?.accessKey === 'string'
      ? req.body.accessKey.trim()
      : typeof req.body?.input === 'string'
      ? req.body.input.trim()
      : typeof req.query?.url === 'string'
      ? req.query.url.trim()
      : typeof req.query?.chave === 'string'
      ? req.query.chave.trim()
      : '';

  if (!rawInput || rawInput.length > 2048) {
    res.status(400).json({
      success: false,
      message: 'Informe a URL do QR Code ou a chave de 44 dígitos da NFC-e.',
    });
    return;
  }

  const accessKeyFromInput = extractAccessKeyFromInput(rawInput);
  const keyDate = extractDateFromAccessKey(accessKeyFromInput);
  const uf = getUfFromAccessKey(accessKeyFromInput);

  // If caller provided a pure 44-digit access key instead of a full QR URL
  const digitsOnly = rawInput.replace(/\D/g, '');
  if (digitsOnly.length === 44 && !rawInput.startsWith('http')) {
    res.json({
      success: false,
      partial: {
        accessKey: digitsOnly,
        date: keyDate,
        uf,
      },
      message: `Chave NFC-e identificada${uf ? ` (SEFAZ-${uf})` : ''}. Como os portais estaduais exigem CAPTCHA ou token do QR Code para consulta apenas pela chave, tire uma foto do cupom fiscal ou escaneie o QR Code completo.`,
    });
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawInput);
  } catch {
    res.status(400).json({
      success: false,
      partial: { accessKey: accessKeyFromInput, date: keyDate, uf },
      message:
        'Formato inválido. Cole a URL completa do QR Code da NFC-e ou envie uma foto do cupom fiscal.',
    });
    return;
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    res.status(400).json({
      success: false,
      message: 'Apenas URLs HTTP/HTTPS da SEFAZ são aceitas.',
    });
    return;
  }

  const urlAccessKey =
    extractAccessKeyFromInput(parsedUrl.href) || accessKeyFromInput;
  const resolvedDate = extractDateFromAccessKey(urlAccessKey) || keyDate;

  if (!isAllowedSefazHost(parsedUrl.hostname)) {
    res.status(400).json({
      success: false,
      partial: {
        accessKey: urlAccessKey,
        date: resolvedDate,
      },
      message:
        'Esta URL não pertence a um portal oficial da SEFAZ (.gov.br). Você pode enviar uma foto do cupom ou preencher na conferência rápida.',
    });
    return;
  }

  try {
    const response = await fetchSafeSefazHtml(parsedUrl);

    if (!response.ok) {
      res.json({
        success: false,
        partial: { accessKey: urlAccessKey, date: resolvedDate },
        message: `Portal SEFAZ respondeu com status ${response.status}. Use a opção "Foto do Cupom (IA)" ou preencha na conferência rápida.`,
      });
      return;
    }

    const text = await response.text();
    if (text.length > 2_500_000) {
      res.json({
        success: false,
        partial: { accessKey: urlAccessKey, date: resolvedDate },
        message: 'Resposta da SEFAZ excedeu o limite suportado.',
      });
      return;
    }

    const parsed = parseSefazHtml(text);
    if (parsed.items.length === 0) {
      res.json({
        success: false,
        partial: {
          marketName: parsed.marketName,
          date: parsed.date || resolvedDate,
          accessKey: urlAccessKey,
          totalAmount: parsed.totalAmount,
        },
        message: parsed.hasCaptcha
          ? 'A SEFAZ exigiu verificação CAPTCHA para abrir esta nota. Use "Foto do Cupom (IA)" para ler os itens automaticamente.'
          : 'Não foi possível extrair os itens do layout desta SEFAZ automaticamente. Use "Foto do Cupom (IA)" ou adicione manualmente.',
      });
      return;
    }

    res.json({
      success: true,
      marketName: parsed.marketName || 'Estabelecimento (NFC-e)',
      date: parsed.date || resolvedDate,
      accessKey: urlAccessKey,
      totalAmount: parsed.totalAmount,
      items: parsed.items,
    });
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'HOST_NOT_ALLOWED' || code === 'PRIVATE_IP_BLOCKED') {
      res.status(403).json({
        success: false,
        partial: { accessKey: urlAccessKey, date: resolvedDate },
        message: 'Endereço de destino não permitido para consulta direta.',
      });
      return;
    }

    res.json({
      success: false,
      partial: { accessKey: urlAccessKey, date: resolvedDate },
      message:
        'A SEFAZ não respondeu dentro do tempo limite ou bloqueou a consulta direta. Use "Foto do Cupom (IA)" para extrair pela imagem.',
    });
  }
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

async function startServer() {
  const app = express();
  const smallJson = express.json({ limit: '64kb' });
  const photoJson = express.json({ limit: '8mb' });

  app.post('/api/consultar-nota', smallJson, handleConsultarNota);
  app.get('/api/consultar-nota', handleConsultarNota);
  app.post('/api/nfce/parse', smallJson, handleConsultarNota);

  app.post('/api/nfce/parse-photo', photoJson, async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        success: false,
        message:
          'A chave GEMINI_API_KEY não está configurada no servidor (Settings > Secrets).',
      });
      return;
    }

    const rawBase64 =
      typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
    const mimeType =
      typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : '';

    const allowedMimeTypes = new Set([
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/heic',
    ]);

    if (!rawBase64 || !allowedMimeTypes.has(mimeType.toLowerCase())) {
      res.status(400).json({
        success: false,
        message: 'Envie uma imagem válida do cupom fiscal (JPEG, PNG ou WEBP).',
      });
      return;
    }

    const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    if (cleanBase64.length > 7_500_000) {
      res.status(413).json({
        success: false,
        message: 'A imagem é muito grande. Tente uma foto mais nítida e menor.',
      });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : mimeType.toLowerCase(),
                data: cleanBase64,
              },
            },
            {
              text:
                'Analise a imagem deste cupom fiscal / NFC-e brasileiro (pode ser de supermercado, farmácia ou posto de combustível). ' +
                'Extraia: o nome do estabelecimento (marketName), a data da compra no formato YYYY-MM-DD (se visível; caso contrário string vazia), ' +
                'o valor total pago (totalAmount), se é um cupom de posto de combustível (isFuelReceipt), e todos os itens comprados com nome legível, quantidade numérica, unidade (un, kg, g, L, ml, pct), preço unitário (unitPrice) e preço total do item (totalPrice).',
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              marketName: {
                type: Type.STRING,
                description: 'Nome fantasia ou razão social do estabelecimento.',
              },
              date: {
                type: Type.STRING,
                description: 'Data da emissão em YYYY-MM-DD, ou vazio se ilegível.',
              },
              totalAmount: {
                type: Type.NUMBER,
                description: 'Valor total da nota em reais.',
              },
              isFuelReceipt: {
                type: Type.BOOLEAN,
                description: 'True se for abastecimento de combustível em posto.',
              },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: {
                      type: Type.STRING,
                      description: 'Nome do produto ou combustível.',
                    },
                    quantity: {
                      type: Type.NUMBER,
                      description: 'Quantidade comprada (ex.: litros, kg, unidades).',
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
                      description: 'Valor total deste item em reais.',
                    },
                  },
                },
              },
            },
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({
          success: false,
          message: 'Não foi possível interpretar a imagem do cupom.',
        });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        marketName?: string;
        date?: string;
        totalAmount?: number;
        isFuelReceipt?: boolean;
        items?: Array<{
          name?: string;
          quantity?: number;
          unit?: string;
          unitPrice?: number;
          totalPrice?: number;
        }>;
      };

      const normalizedItems: ParsedNfceItem[] = Array.isArray(parsed.items)
        ? parsed.items
            .filter((it) => typeof it.name === 'string' && it.name.trim().length > 0)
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
              };
            })
        : [];

      if (normalizedItems.length === 0) {
        res.json({
          success: false,
          partial: {
            marketName: parsed.marketName || null,
            date:
              parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)
                ? parsed.date
                : null,
            totalAmount: parsed.totalAmount ?? null,
          },
          message:
            'A imagem foi lida, mas nenhum item ficou legível. Tente aproximar a câmera dos produtos ou adicione manualmente.',
        });
        return;
      }

      res.json({
        success: true,
        marketName: parsed.marketName?.trim() || 'Estabelecimento (Foto)',
        date:
          parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)
            ? parsed.date
            : null,
        totalAmount:
          typeof parsed.totalAmount === 'number' && parsed.totalAmount > 0
            ? Math.round(parsed.totalAmount * 100) / 100
            : null,
        isFuelReceipt: Boolean(parsed.isFuelReceipt),
        items: normalizedItems,
      });
    } catch (err) {
      console.error('[Repõe Aí / Gemini OCR]', err);
      res.status(502).json({
        success: false,
        message:
          'Falha ao processar a foto do cupom com a IA. Verifique se a imagem está nítida e tente novamente.',
      });
    }
  });

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Repõe Aí server listening on port ${PORT}`);
  });
}

startServer();
