import 'dotenv/config';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';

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

function extractAccessKeyFromUrl(parsedUrl: URL): string | null {
  const pParam = parsedUrl.searchParams.get('p') || '';
  const chNFeParam = parsedUrl.searchParams.get('chNFe') || '';
  const candidate = `${chNFeParam} ${pParam} ${parsedUrl.href}`;
  const match = candidate.match(/\b(\d{44})\b/);
  return match ? match[1] : null;
}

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

function parseSefazHtml(html: string): {
  marketName: string | null;
  date: string | null;
  items: ParsedNfceItem[];
} {
  // Market name patterns across Brazilian SEFAZ portals
  const marketMatch =
    html.match(/<div[^>]*id=["']u20["'][^>]*>([\s\S]*?)<\/div>/i) ||
    html.match(/<div[^>]*class=["'][^"']*txtTopo[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
    html.match(/Raz[aã]o Social[^<]*<\/[^>]+>\s*<[^>]+>([\s\S]*?)<\/[^>]+>/i);

  const marketName = marketMatch ? stripTags(marketMatch[1]) : null;

  // Date pattern dd/mm/yyyy
  const dateMatch = html.match(/\b(\d{2})\/(\d{2})\/(20\d{2})\b/);
  const date = dateMatch
    ? `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`
    : null;

  const items: ParsedNfceItem[] = [];

  // Pattern 1: SVRS / SP / RJ / PR table rows (class="txtTit" + "Rqtd" + "RUN" + "RvlUnit")
  const rowMatches = html.match(/<tr[^>]*id=["']Item[^"']*["'][^>]*>[\s\S]*?<\/tr>/gi) || [];
  for (const row of rowMatches) {
    const titleM = row.match(/class=["'][^"']*txtTit[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const qtyM = row.match(/class=["'][^"']*Rqtd[^"']*["'][^>]*>[\s\S]*?([\d.,]+)/i);
    const unitM = row.match(/class=["'][^"']*RUN[^"']*["'][^>]*>[\s\S]*?:\s*([A-Za-z]+)/i);
    const unitPriceM = row.match(/class=["'][^"']*RvlUnit[^"']*["'][^>]*>[\s\S]*?([\d.,]+)/i);
    const totalM = row.match(/class=["'][^"']*valor[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);

    if (titleM) {
      const name = stripTags(titleM[1]);
      const quantity = qtyM ? Math.max(0.01, parseBrazilianNumber(qtyM[1])) : 1;
      const unit = unitM ? normalizeUnit(unitM[1]) : 'un';
      const unitPrice = unitPriceM ? parseBrazilianNumber(unitPriceM[1]) : 0;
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

  return { marketName, date, items };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.post('/api/nfce/parse', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({
        success: false,
        message: 'Informe uma URL válida do QR Code da NFC-e.',
      });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).json({
        success: false,
        message: 'Formato de URL inválido.',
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

    const accessKey = extractAccessKeyFromUrl(parsedUrl);
    const keyDate = extractDateFromAccessKey(accessKey);

    if (!isAllowedSefazHost(parsedUrl.hostname)) {
      res.status(400).json({
        success: false,
        partial: {
          accessKey,
          date: keyDate,
        },
        message:
          'Esta URL não pertence a um portal oficial da SEFAZ (.gov.br). Você pode conferir os itens manualmente ou simular um cupom.',
      });
      return;
    }

    try {
      const resolved = await dns.lookup(parsedUrl.hostname, { all: true });
      if (
        resolved.length === 0 ||
        resolved.some((entry) => isPrivateOrLoopbackIP(entry.address))
      ) {
        res.status(403).json({
          success: false,
          message: 'Endereço de destino não permitido.',
        });
        return;
      }
    } catch {
      res.status(502).json({
        success: false,
        partial: { accessKey, date: keyDate },
        message:
          'Não foi possível resolver o portal da SEFAZ no momento. Faça a conferência rápida manual.',
      });
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);

    try {
      const response = await fetch(parsedUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'RepoeAi-NFCe-Reader/1.0',
          Accept: 'text/html,application/xhtml+xml',
        },
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        res.json({
          success: false,
          partial: { accessKey, date: keyDate },
          message: `Portal SEFAZ respondeu com status ${response.status}. Preencha ou simule na conferência rápida.`,
        });
        return;
      }

      const text = await response.text();
      if (text.length > 2_000_000) {
        res.json({
          success: false,
          partial: { accessKey, date: keyDate },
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
            date: parsed.date || keyDate,
            accessKey,
          },
          message:
            'A SEFAZ exigiu CAPTCHA ou layout diferente para consulta automática. Complete os itens na conferência rápida.',
        });
        return;
      }

      res.json({
        success: true,
        marketName: parsed.marketName || 'Mercado (NFC-e)',
        date: parsed.date || keyDate,
        accessKey,
        items: parsed.items,
      });
    } catch {
      clearTimeout(timeoutId);
      res.json({
        success: false,
        partial: { accessKey, date: keyDate },
        message:
          'Não foi possível conectar ao portal estadual dentro do tempo limite. Use a conferência rápida ou o cupom de exemplo.',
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
