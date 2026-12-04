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
  suggestedCategory?: string;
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
  const photoJson = express.json({ limit: '20mb' });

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
      typeof req.body?.imageBase64 === 'string'
        ? req.body.imageBase64.trim()
        : typeof req.body?.fileBase64 === 'string'
        ? req.body.fileBase64.trim()
        : '';
    const mimeType =
      typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';

    const allowedMimeTypes = new Set([
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/heic',
      'application/pdf',
    ]);

    if (!rawBase64 || !allowedMimeTypes.has(mimeType)) {
      res.status(400).json({
        success: false,
        message:
          'Envie uma imagem (JPEG, PNG, WEBP) ou arquivo PDF (application/pdf) válido.',
      });
      return;
    }

    const isPdf = mimeType === 'application/pdf';
    const cleanBase64 = rawBase64.replace(/^data:[^;]+;base64,/i, '');
    if (cleanBase64.length > 15_500_000) {
      res.status(413).json({
        success: false,
        message: isPdf
          ? 'O PDF excede o limite suportado (~11 MB). Tente um arquivo menor.'
          : 'A imagem é muito grande. Tente uma foto mais nítida e menor.',
      });
      return;
    }

    try {
      const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: cleanBase64,
              },
            },
            {
              text:
                'Analise este documento fiscal ou recibo brasileiro (pode ser foto ou PDF de NFC-e de supermercado/farmácia/posto, DANFE NF-e modelo 55, NFS-e de serviços/oficina mecânica ou recibo simples). ' +
                'Extraia com precisão:\n' +
                '- marketName: nome fantasia ou razão social do estabelecimento, prestador de serviço, oficina ou posto.\n' +
                '- date: data da emissão no formato YYYY-MM-DD (ou string vazia se ilegível).\n' +
                '- accessKey: se houver chave de acesso NF-e/NFC-e de 44 dígitos visível no documento/código de barras, retorne apenas os 44 dígitos numéricos; caso contrário string vazia.\n' +
                '- totalAmount: valor total da nota/serviço em reais.\n' +
                '- isFuelReceipt: true se for abastecimento de combustível em posto.\n' +
                '- isVehicleService: true se for nota/NFS-e/recibo de oficina mecânica, troca de óleo, revisão automotiva, autopeças, funilaria, alinhamento, pneus ou manutenção de veículo.\n' +
                '- vehiclePlate: se constar placa de veículo na discriminação, observações ou dados adicionais (ex: ABC1D23 ou ABC-1234), extraia a placa; caso contrário string vazia.\n' +
                '- vehicleModel: se constar marca/modelo de veículo (ex: Renault Clio, Fiat Fastback, Clio, Fastback, etc.), extraia o modelo; caso contrário string vazia.\n' +
                '- odometerKm: se constar quilometragem / KM / odômetro do veículo na observação ou texto da nota, extraia apenas o número inteiro (ex: 84200); caso contrário 0.\n' +
                '- items: lista de todos os produtos, peças, combustíveis ou serviços discriminados. Caso seja uma NFS-e de serviço com apenas uma descrição geral e um valor total, crie 1 item com o nome do serviço, quantidade 1, unidade "un", unitPrice e totalPrice iguais ao valor total. Para cada item, informe também suggestedCategory escolhendo a categoria mais adequada entre: "Mercearia", "Hortifruti", "Açougue e Frios", "Padaria", "Bebidas", "Limpeza", "Higiene", "Saúde/Farmácia", "Combustível", "Veículos / Manutenção" ou "Outros".',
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
                description: 'Nome fantasia ou razão social do estabelecimento ou prestador.',
              },
              date: {
                type: Type.STRING,
                description: 'Data da emissão em YYYY-MM-DD, ou vazio se ilegível.',
              },
              accessKey: {
                type: Type.STRING,
                description: 'Chave de acesso NF-e/NFC-e com 44 dígitos numéricos, ou vazio.',
              },
              totalAmount: {
                type: Type.NUMBER,
                description: 'Valor total da nota ou recibo em reais.',
              },
              isFuelReceipt: {
                type: Type.BOOLEAN,
                description: 'True se for abastecimento de combustível em posto.',
              },
              isVehicleService: {
                type: Type.BOOLEAN,
                description: 'True se for oficina, revisão, troca de óleo, autopeças ou serviço veicular.',
              },
              vehiclePlate: {
                type: Type.STRING,
                description: 'Placa do veículo identificada nas observações/dados adicionais, ou vazio.',
              },
              vehicleModel: {
                type: Type.STRING,
                description: 'Modelo do veículo identificado (ex.: Renault Clio, Fiat Fastback), ou vazio.',
              },
              odometerKm: {
                type: Type.NUMBER,
                description: 'Quilometragem / odômetro (KM) identificado no documento, ou 0.',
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
                      description: 'Quantidade comprada (ex.: litros, kg, unidades, horas).',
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
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({
          success: false,
          message: isPdf
            ? 'Não foi possível interpretar o conteúdo deste PDF.'
            : 'Não foi possível interpretar a imagem do cupom.',
        });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        marketName?: string;
        date?: string;
        accessKey?: string;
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
                suggestedCategory:
                  typeof it.suggestedCategory === 'string' &&
                  it.suggestedCategory.trim()
                    ? it.suggestedCategory.trim()
                    : undefined,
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
            accessKey: validAccessKey,
            totalAmount: parsed.totalAmount ?? null,
          },
          message: isPdf
            ? 'O PDF foi lido, mas nenhum item ou serviço ficou legível. Tente outro arquivo ou adicione manualmente.'
            : 'A imagem foi lida, mas nenhum item ficou legível. Tente aproximar a câmera dos produtos ou adicione manualmente.',
        });
        return;
      }

      res.json({
        success: true,
        marketName:
          parsed.marketName?.trim() ||
          (isPdf ? 'Estabelecimento (PDF)' : 'Estabelecimento (Foto)'),
        date:
          parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)
            ? parsed.date
            : null,
        accessKey: validAccessKey,
        totalAmount:
          typeof parsed.totalAmount === 'number' && parsed.totalAmount > 0
            ? Math.round(parsed.totalAmount * 100) / 100
            : null,
        isFuelReceipt: Boolean(parsed.isFuelReceipt),
        isVehicleService: Boolean(parsed.isVehicleService),
        vehiclePlate: cleanPlate,
        vehicleModel: cleanModel,
        odometerKm: cleanOdo,
        items: normalizedItems,
      });
    } catch (err) {
      console.error('[Repõe Aí / Gemini OCR]', err);
      res.status(502).json({
        success: false,
        message: isPdf
          ? 'Falha ao processar o PDF da nota com a IA. Verifique se o arquivo está legível e tente novamente.'
          : 'Falha ao processar a foto do cupom com a IA. Verifique se a imagem está nítida e tente novamente.',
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
