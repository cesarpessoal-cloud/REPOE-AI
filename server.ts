import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import consultarNotaHandler, {
  type ApiRequest,
  type ApiResponse,
} from './api/consultar-nota.ts';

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

function normalizeUnit(rawUnit: string): 'un' | 'kg' | 'g' | 'L' | 'ml' | 'pct' {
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

async function startServer() {
  const app = express();
  const smallJson = express.json({ limit: '64kb' });
  const photoJson = express.json({ limit: '8mb' });

  const bridgeConsultarNota = (req: Request, res: Response) =>
    consultarNotaHandler(
      req as unknown as ApiRequest,
      res as unknown as ApiResponse
    );

  app.post('/api/consultar-nota', smallJson, bridgeConsultarNota);
  app.get('/api/consultar-nota', bridgeConsultarNota);
  app.post('/api/nfce/parse', smallJson, bridgeConsultarNota);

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
