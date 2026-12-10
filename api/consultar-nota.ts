import dns from 'node:dns/promises';
import net from 'node:net';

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

export interface ParsedNfceItem {
  name: string;
  code: string | null;
  ean: string | null;
  quantity: number;
  unit: 'un' | 'kg' | 'g' | 'L' | 'ml' | 'pct';
  unitPrice: number;
  totalPrice: number;
}

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
  Pragma: 'no-cache',
  'Upgrade-Insecure-Requests': '1',
};

const UF_BY_CODE: Record<string, string> = {
  '11': 'RO',
  '12': 'AC',
  '13': 'AM',
  '14': 'RR',
  '15': 'PA',
  '16': 'AP',
  '17': 'TO',
  '21': 'MA',
  '22': 'PI',
  '23': 'CE',
  '24': 'RN',
  '25': 'PB',
  '26': 'PE',
  '27': 'AL',
  '28': 'SE',
  '29': 'BA',
  '31': 'MG',
  '32': 'ES',
  '33': 'RJ',
  '35': 'SP',
  '41': 'PR',
  '42': 'SC',
  '43': 'RS',
  '50': 'MS',
  '51': 'MT',
  '52': 'GO',
  '53': 'DF',
};

function isPrivateOrLoopbackIP(ip: string): boolean {
  if (!net.isIP(ip)) return true;

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a = 0, b = 0] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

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

export function isAllowedSefazHost(hostname: string): boolean {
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
    'receita',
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
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' '));
}

function parseBrazilianNumber(raw: string): number {
  const tokenMatch = raw.match(/-?\d[\d.,]*/);
  const cleaned = tokenMatch ? tokenMatch[0] : '';
  if (!cleaned) return 0;
  if (cleaned.includes(',')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const num = Number(normalized);
    return Number.isFinite(num) ? num : 0;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function normalizeUnit(
  rawUnit: string
): 'un' | 'kg' | 'g' | 'L' | 'ml' | 'pct' {
  const u = rawUnit.toLowerCase().trim();
  if (u === 'kg' || u === 'kilo' || u === 'quilo') return 'kg';
  if (u === 'g' || u === 'gr' || u === 'grama' || u === 'gramas') return 'g';
  if (u === 'l' || u === 'lt' || u === 'litro' || u === 'litros') return 'L';
  if (u === 'ml') return 'ml';
  if (u === 'pct' || u === 'pc' || u === 'pt' || u === 'fardo' || u === 'cx') {
    return 'pct';
  }
  return 'un';
}

function normalizeProductCode(raw: string | null | undefined): {
  code: string | null;
  ean: string | null;
} {
  if (!raw) return { code: null, ean: null };
  const cleaned = raw.replace(/\s+/g, '').trim();
  if (!cleaned) return { code: null, ean: null };
  const isEan = /^\d{8}$|^\d{12,14}$/.test(cleaned);
  return {
    code: cleaned,
    ean: isEan ? cleaned : null,
  };
}

function extractAccessKeyFromInput(input: string): string | null {
  const digitsOnly = input.replace(/\D/g, '');
  if (digitsOnly.length === 44) return digitsOnly;
  const match = input.match(/\b(\d{44})\b/);
  if (match?.[1]) return match[1];
  const spacedMatch = input.match(/(?:\d[\s.-]*){44}/);
  if (spacedMatch?.[0]) {
    const cleaned = spacedMatch[0].replace(/\D/g, '');
    if (cleaned.length === 44) return cleaned;
  }
  return null;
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

function getUfFromAccessKey(accessKey: string | null): string | null {
  if (!accessKey || accessKey.length !== 44) return null;
  return UF_BY_CODE[accessKey.slice(0, 2)] || null;
}

function decodeHtmlBuffer(
  buffer: ArrayBuffer,
  contentType: string | null
): string {
  const ct = (contentType || '').toLowerCase();
  const isLatin1Header =
    ct.includes('iso-8859-1') ||
    ct.includes('windows-1252') ||
    ct.includes('latin1');

  const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  if (
    isLatin1Header ||
    /charset\s*=\s*["']?\s*(iso-8859-1|windows-1252)/i.test(
      utf8Text.slice(0, 2000)
    )
  ) {
    return new TextDecoder('windows-1252').decode(buffer);
  }
  return utf8Text;
}

function extractIframeSrc(html: string): string | null {
  const iframeMatch =
    html.match(
      /<iframe[^>]*id=["']iframeConteudo["'][^>]*src=["']([^"']+)["']/i
    ) ||
    html.match(/<iframe[^>]*src=["']([^"']*NFCE|[^"']*QRCODE[^"']*)["']/i) ||
    html.match(/<iframe[^>]*src=["']([^"']+)["']/i);
  return iframeMatch?.[1] ? decodeHtmlEntities(iframeMatch[1]) : null;
}

function extractSefazErrorSnippet(html: string): string | null {
  const specificMatch =
    html.match(/id=["']lblMsg["'][^>]*>([\s\S]*?)<\/span>/i) ||
    html.match(/class=["'][^"']*(?:aviso|erro|alert-danger|msgErro)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|span|p)>/i) ||
    html.match(/id=["']erro["'][^>]*>([\s\S]*?)<\/(?:div|span|p)>/i);
  if (specificMatch?.[1]) {
    const cleaned = stripTags(specificMatch[1]);
    if (cleaned.length >= 4 && cleaned.length <= 280) {
      return cleaned;
    }
  }
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) {
    const title = stripTags(titleMatch[1]);
    if (/erro|inv[aá]lid|bloque|captcha|indispon/i.test(title)) {
      return title;
    }
  }
  return null;
}

export function parseSefazHtml(html: string): {
  marketName: string | null;
  date: string | null;
  subtotalAmount: number | null;
  deliveryFee: number | null;
  otherFees: number | null;
  discountAmount: number | null;
  totalAmount: number | null;
  hasCaptcha: boolean;
  sefazMessage: string | null;
  items: ParsedNfceItem[];
} {
  const lowerHtml = html.toLowerCase();
  const hasCaptcha =
    lowerHtml.includes('g-recaptcha') ||
    lowerHtml.includes('h-captcha') ||
    lowerHtml.includes('captcha') ||
    lowerHtml.includes('sou humano');

  const sefazMessage = extractSefazErrorSnippet(html);

  // Market name patterns across SEFAZ RS & SVRS portals
  const marketMatch =
    html.match(/<div[^>]*id=["']u20["'][^>]*>([\s\S]*?)<\/div>/i) ||
    html.match(
      /<(?:div|span|p)[^>]*class=["'][^"']*txtTopo[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|span|p)>/i
    ) ||
    html.match(
      /class=["'][^"']*NFCCabecalho_SubTitulo[^"']*["'][^>]*>([\s\S]*?)<\/td>/i
    ) ||
    html.match(/Raz[aã]o Social[^<]*<\/[^>]+>\s*<[^>]+>([\s\S]*?)<\/[^>]+>/i);

  const marketName = marketMatch?.[1] ? stripTags(marketMatch[1]) : null;

  // Date of emission (prefer explicit "Emissão:" match, fallback to any dd/mm/yyyy)
  const emissionDateMatch =
    html.match(/Emiss[aã]o[\s\S]{0,80}?(\d{2})\/(\d{2})\/(20\d{2})/i) ||
    html.match(/\b(\d{2})\/(\d{2})\/(20\d{2})\b/);
  const date = emissionDateMatch
    ? `${emissionDateMatch[3]}-${emissionDateMatch[2]}-${emissionDateMatch[1]}`
    : null;

  // Totals breakdown: prefer final "Valor a pagar" / .txtMax for totalAmount, plus discounts & extra fees
  const extractLabeledAmount = (labelPattern: RegExp): number => {
    const m = html.match(labelPattern);
    return m?.[1] ? parseBrazilianNumber(stripTags(m[1])) : 0;
  };

  const paidTotalMatch =
    html.match(
      /Valor\s+a\s+pagar[^<]*<\/[^>]+>\s*<[^>]*>([\s\S]*?)<\/[^>]+>/i
    ) ||
    html.match(
      /class=["'][^"']*totalNumb[^"']*txtMax[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
    ) ||
    html.match(/class=["'][^"']*txtMax[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);

  const grossTotalVal = extractLabeledAmount(
    /Valor\s+total\s+R?\$?[^<]*<\/[^>]+>\s*<[^>]*>([\s\S]*?)<\/[^>]+>/i
  );
  const discountVal = Math.abs(
    extractLabeledAmount(
      /(?:Descontos?|Valor\s+dos\s+Descontos?)[^<]*<\/[^>]+>\s*<[^>]*>([\s\S]*?)<\/[^>]+>/i
    )
  );
  const freightVal = extractLabeledAmount(
    /(?:Frete|Taxa\s+de\s+Entrega)[^<]*<\/[^>]+>\s*<[^>]*>([\s\S]*?)<\/[^>]+>/i
  );
  const otherFeesVal = extractLabeledAmount(
    /(?:Outras\s+Despesas|Acr[eé]scimos?)[^<]*<\/[^>]+>\s*<[^>]*>([\s\S]*?)<\/[^>]+>/i
  );

  const parsedPaidTotal = paidTotalMatch?.[1]
    ? parseBrazilianNumber(stripTags(paidTotalMatch[1]))
    : 0;
  const parsedTotal = parsedPaidTotal > 0 ? parsedPaidTotal : grossTotalVal;

  const items: ParsedNfceItem[] = [];

  // Isolate #tabResult block when present so header/footer tables don't interfere
  const tabResultMatch = html.match(
    /<table[^>]*id=["']tabResult["'][^>]*>([\s\S]*?)<\/table>/i
  );
  const itemsScopeHtml = tabResultMatch?.[1] ?? html;

  // Pattern 1: SVRS / Modern SEFAZ RS rows (.txtTit + .RCod + .Rqtd + .RUN + .RvlUnit + .valor)
  const trMatches =
    itemsScopeHtml.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];

  for (const row of trMatches) {
    const titleM =
      row.match(
        /class=["'][^"']*txtTit[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
      ) ||
      row.match(
        /class=["'][^"']*txtTit2[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
      );

    if (!titleM?.[1]) continue;

    const codeSpanM = row.match(
      /class=["'][^"']*RCod[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
    );
    const qtySpanM = row.match(
      /class=["'][^"']*Rqtd[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
    );
    const unitSpanM = row.match(
      /class=["'][^"']*RUN[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
    );
    const unitPriceSpanM = row.match(
      /class=["'][^"']*RvlUnit[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
    );
    const totalSpanM = row.match(
      /class=["'][^"']*valor[^"']*["'][^>]*>([\s\S]*?)<\/span>/i
    );

    const rawTitleText = stripTags(titleM[1]);
    const inlineCodeMatch = rawTitleText.match(
      /\(C[oó]digo:\s*([A-Za-z0-9-]+)\s*\)/i
    );
    const cleanName = rawTitleText
      .replace(/\(C[oó]digo:.*?\)/gi, '')
      .trim();

    const codeText = codeSpanM?.[1] ? stripTags(codeSpanM[1]) : '';
    const rcodMatch =
      codeText.match(/C[oó]digo:\s*([A-Za-z0-9-]+)/i) ||
      codeText.match(/([A-Za-z0-9-]{3,})/);
    const { code, ean } = normalizeProductCode(
      rcodMatch?.[1] || inlineCodeMatch?.[1] || null
    );

    const qtyText = qtySpanM?.[1] ? stripTags(qtySpanM[1]) : '';
    const quantity = qtyText
      ? Math.max(0.01, parseBrazilianNumber(qtyText))
      : 1;

    // Strip inner <strong>UN: </strong> tags BEFORE matching the unit code
    const unitText = unitSpanM?.[1] ? stripTags(unitSpanM[1]) : '';
    const unitCodeMatch =
      unitText.match(/UN\.?:\s*([A-Za-z0-9]+)/i) ||
      unitText.match(/^([A-Za-z0-9]{1,5})$/);
    const unit = unitCodeMatch?.[1] ? normalizeUnit(unitCodeMatch[1]) : 'un';

    const unitPriceText = unitPriceSpanM?.[1]
      ? stripTags(unitPriceSpanM[1])
      : '';
    const unitPrice = unitPriceText ? parseBrazilianNumber(unitPriceText) : 0;

    const totalText = totalSpanM?.[1] ? stripTags(totalSpanM[1]) : '';
    const totalPrice = totalText
      ? parseBrazilianNumber(totalText)
      : Math.round(quantity * unitPrice * 100) / 100;

    if (cleanName) {
      items.push({
        name: cleanName,
        code,
        ean,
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

  // Pattern 2: Classic SEFAZ RS table (SAT-WEB-NFE-NFC_QRCODE_1.asp or generic #tabResult tr/td)
  if (items.length === 0) {
    const fallbackRows = tabResultMatch
      ? trMatches
      : html.match(
          /<tr[^>]*class=["'][^"']*NFCDetalhe_Item[^"']*["'][^>]*>[\s\S]*?<\/tr>/gi
        ) || [];

    for (const tr of fallbackRows) {
      if (/<th[\s>]/i.test(tr)) continue;
      const tds = tr.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
      if (tds.length === 0) continue;

      const cellTexts = tds.map((cell) => stripTags(cell));

      // 6-column classic layout: [Código, Descrição, Qtde, UN, Vl. Unit, Vl. Total]
      // or 5-column layout: [Descrição, Qtde, UN, Vl. Unit, Vl. Total]
      if (cellTexts.length >= 5) {
        const hasLeadingCode =
          cellTexts.length >= 6 &&
          /^[A-Za-z0-9-]{2,20}$/.test((cellTexts[0] ?? '').trim());
        const offset = hasLeadingCode ? 1 : 0;
        const rawCode = hasLeadingCode ? (cellTexts[0] ?? '').trim() : null;
        const name = (cellTexts[offset] ?? '').trim();
        const qtyVal = parseBrazilianNumber(cellTexts[offset + 1] ?? '');
        const unitRaw = (cellTexts[offset + 2] ?? 'un').trim();
        const unitPriceVal = parseBrazilianNumber(cellTexts[offset + 3] ?? '');
        const totalPriceVal = parseBrazilianNumber(cellTexts[offset + 4] ?? '');

        if (
          name &&
          !/descri[cç][aã]o|produto/i.test(name) &&
          (qtyVal > 0 || unitPriceVal > 0 || totalPriceVal > 0)
        ) {
          const quantity = qtyVal > 0 ? qtyVal : 1;
          const totalPrice =
            totalPriceVal > 0
              ? totalPriceVal
              : Math.round(quantity * unitPriceVal * 100) / 100;
          const unitPrice =
            unitPriceVal > 0
              ? unitPriceVal
              : Math.round((totalPrice / quantity) * 100) / 100;
          const { code, ean } = normalizeProductCode(rawCode);
          items.push({
            name,
            code,
            ean,
            quantity,
            unit: normalizeUnit(unitRaw),
            unitPrice,
            totalPrice,
          });
        }
        continue;
      }

      // 2 to 4 column mobile/compact table inside #tabResult
      if (cellTexts.length >= 2) {
        const firstCell = cellTexts[0] ?? '';
        const lastCell = cellTexts[cellTexts.length - 1] ?? '';
        const joined = cellTexts.join(' ');
        const codeM = joined.match(/\(C[oó]digo:\s*([A-Za-z0-9-]+)\s*\)/i);
        const name = firstCell.replace(/\(C[oó]digo:.*?\)/gi, '').trim();
        const qm = joined.match(/Qtde\.?:\s*([\d.,]+)/i);
        const um = joined.match(/UN\.?:\s*([A-Za-z0-9]+)/i);
        const vlm = joined.match(/Vl\.?\s*Unit\.?:\s*([\d.,]+)/i);
        const totm = lastCell.match(/([\d.,]+)/);
        const quantity = qm?.[1]
          ? Math.max(0.01, parseBrazilianNumber(qm[1]))
          : 1;
        const unit = um?.[1] ? normalizeUnit(um[1]) : 'un';
        const unitPrice = vlm?.[1] ? parseBrazilianNumber(vlm[1]) : 0;
        const totalPrice = totm?.[1]
          ? parseBrazilianNumber(totm[1])
          : Math.round(quantity * unitPrice * 100) / 100;

        if (name && (unitPrice > 0 || totalPrice > 0)) {
          const { code, ean } = normalizeProductCode(codeM?.[1] ?? null);
          items.push({
            name,
            code,
            ean,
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

  const computedSum =
    items.length > 0
      ? Math.round(items.reduce((acc, it) => acc + it.totalPrice, 0) * 100) /
        100
      : 0;

  return {
    marketName,
    date,
    subtotalAmount:
      grossTotalVal > 0 ? Math.round(grossTotalVal * 100) / 100 : null,
    deliveryFee: freightVal > 0 ? Math.round(freightVal * 100) / 100 : null,
    otherFees: otherFeesVal > 0 ? Math.round(otherFeesVal * 100) / 100 : null,
    discountAmount:
      discountVal > 0 ? Math.round(discountVal * 100) / 100 : null,
    totalAmount:
      parsedTotal > 0 ? parsedTotal : computedSum > 0 ? computedSum : null,
    hasCaptcha,
    sefazMessage,
    items,
  };
}

function collectCookieHeader(
  response: globalThis.Response,
  cookieMap: Map<string, string>
) {
  const getSetCookie = (
    response.headers as unknown as { getSetCookie?: () => string[] }
  ).getSetCookie;
  const setCookies =
    typeof getSetCookie === 'function'
      ? getSetCookie.call(response.headers)
      : response.headers.get('set-cookie')
      ? [response.headers.get('set-cookie') as string]
      : [];

  for (const raw of setCookies) {
    const firstPart = raw.split(';')[0]?.trim();
    if (!firstPart) continue;
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      cookieMap.set(
        firstPart.slice(0, eqIdx).trim(),
        firstPart.slice(eqIdx + 1).trim()
      );
    }
  }
}

async function fetchSafeSefazPage(
  initialUrl: URL,
  cookieMap: Map<string, string> = new Map()
): Promise<{
  response: globalThis.Response;
  finalUrl: URL;
  html: string;
}> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= 5; hop++) {
    if (!isAllowedSefazHost(currentUrl.hostname)) {
      throw new Error(`HOST_NOT_ALLOWED:${currentUrl.hostname}`);
    }

    const resolved = await dns.lookup(currentUrl.hostname, { all: true });
    if (
      resolved.length === 0 ||
      resolved.some((entry) => isPrivateOrLoopbackIP(entry.address))
    ) {
      throw new Error(`PRIVATE_IP_BLOCKED:${currentUrl.hostname}`);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    try {
      const headers: Record<string, string> = {
        ...BROWSER_HEADERS,
        Referer: `${currentUrl.origin}/`,
      };
      if (cookieMap.size > 0) {
        headers.Cookie = Array.from(cookieMap.entries())
          .map(([k, v]) => `${k}=${v}`)
          .join('; ');
      }

      const response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers,
      });
      clearTimeout(timeoutId);
      collectCookieHeader(response, cookieMap);

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === 5) {
          const buf = await response.arrayBuffer();
          return {
            response,
            finalUrl: currentUrl,
            html: decodeHtmlBuffer(buf, response.headers.get('content-type')),
          };
        }
        const nextUrl = new URL(location, currentUrl);
        if (nextUrl.protocol !== 'https:' && nextUrl.protocol !== 'http:') {
          throw new Error(`HOST_NOT_ALLOWED:${nextUrl.protocol}`);
        }
        currentUrl = nextUrl;
        continue;
      }

      const buf = await response.arrayBuffer();
      if (buf.byteLength > 2_500_000) {
        throw new Error(`RESPONSE_TOO_LARGE:${buf.byteLength}`);
      }
      const html = decodeHtmlBuffer(buf, response.headers.get('content-type'));
      return { response, finalUrl: currentUrl, html };
    } catch (err) {
      clearTimeout(timeoutId);
      throw err;
    }
  }

  throw new Error('TOO_MANY_REDIRECTS');
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end?.();
    return;
  }

  let bodyObj: Record<string, unknown> = {};
  if (typeof req.body === 'string') {
    try {
      bodyObj = JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      bodyObj = {};
    }
  } else if (req.body && typeof req.body === 'object') {
    bodyObj = req.body as Record<string, unknown>;
  }

  const queryUrl = Array.isArray(req.query?.url)
    ? req.query?.url[0]
    : req.query?.url;
  const queryChave = Array.isArray(req.query?.chave)
    ? req.query?.chave[0]
    : req.query?.chave;

  const rawCandidate =
    typeof bodyObj.url === 'string'
      ? bodyObj.url.trim()
      : typeof bodyObj.accessKey === 'string'
      ? bodyObj.accessKey.trim()
      : typeof bodyObj.input === 'string'
      ? bodyObj.input.trim()
      : typeof queryUrl === 'string'
      ? queryUrl.trim()
      : typeof queryChave === 'string'
      ? queryChave.trim()
      : '';
  const rawInput = rawCandidate.replace(/[\r\n\t]+/g, '').trim();

  if (!rawInput || rawInput.length > 2048) {
    res.status(400).json({
      success: false,
      technicalError: 'Parametro url/chave ausente ou excede 2048 caracteres.',
      message: 'Informe a URL lida do QR Code ou a chave de 44 dígitos da NFC-e.',
    });
    return;
  }

  const accessKeyFromInput = extractAccessKeyFromInput(rawInput);
  const keyDate = extractDateFromAccessKey(accessKeyFromInput);
  const uf = getUfFromAccessKey(accessKeyFromInput);
  const digitsOnly = rawInput.replace(/\D/g, '');

  // If user pasted or scanned only the 44-digit key (not an http URL)
  let targetUrlString = rawInput;
  const isPureKey = digitsOnly.length === 44 && !/^https?:\/\//i.test(rawInput);
  const fiscalModel = digitsOnly.length === 44 ? digitsOnly.slice(20, 22) : null;

  if (isPureKey) {
    if (fiscalModel === '55') {
      res.status(422).json({
        success: false,
        partial: {
          accessKey: digitsOnly,
          date: keyDate,
          uf,
        },
        technicalError: `NF-e Modelo 55 (DANFE, UF=${uf || 'BR'}) com chave de 44 dígitos lida. O portal nacional/SEFAZ exige CAPTCHA para baixar itens por chave.`,
        message: `Chave DANFE / NF-e (modelo 55${uf ? ` · ${uf}` : ''}) reconhecida! Para importar os itens automaticamente sem CAPTCHA, envie o PDF ou foto da DANFE usando "Ler com IA" abaixo.`,
      });
      return;
    }

    if (uf === 'RS') {
      // Attempt RS consultation endpoint; if SEFAZ-RS requires cHashQRCode/CAPTCHA it returns an explicit message
      targetUrlString = `https://www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx?p=${digitsOnly}|2|1|1`;
    } else {
      res.status(422).json({
        success: false,
        partial: {
          accessKey: digitsOnly,
          date: keyDate,
          uf,
        },
        technicalError: `Chave de 44 digitos (UF=${uf || 'desconhecida'}) informada sem URL completa com cHashQRCode.`,
        message: `Chave NFC-e identificada${uf ? ` (SEFAZ-${uf})` : ''}. A consulta direta sem CAPTCHA exige o link completo do QR Code ou foto/PDF no Modo IA.`,
      });
      return;
    }
  } else if (
    !/^https?:\/\//i.test(targetUrlString) &&
    /\.gov\.br(?:\/|$|\?)/i.test(targetUrlString)
  ) {
    targetUrlString = `https://${targetUrlString}`;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(targetUrlString);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Invalid URL';
    res.status(400).json({
      success: false,
      partial: { accessKey: accessKeyFromInput, date: keyDate, uf },
      technicalError: `URL malformada (${detail})`,
      message:
        'Link da nota inválido. Cole a URL completa do QR Code da NFC-e.',
    });
    return;
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    res.status(400).json({
      success: false,
      technicalError: `Protocolo nao suportado: ${parsedUrl.protocol}`,
      message: 'Apenas URLs HTTP ou HTTPS da SEFAZ são aceitas.',
    });
    return;
  }

  const urlAccessKey =
    extractAccessKeyFromInput(parsedUrl.href) || accessKeyFromInput;
  const resolvedDate = extractDateFromAccessKey(urlAccessKey) || keyDate;

  if (!isAllowedSefazHost(parsedUrl.hostname)) {
    res.status(400).json({
      success: false,
      partial: { accessKey: urlAccessKey, date: resolvedDate },
      technicalError: `Host nao autorizado: ${parsedUrl.hostname} (permitido apenas *.gov.br oficial da SEFAZ)`,
      message:
        'Esta URL não pertence a um portal oficial da SEFAZ (.gov.br).',
    });
    return;
  }

  try {
    const cookieMap = new Map<string, string>();
    const firstFetch = await fetchSafeSefazPage(parsedUrl, cookieMap);

    if (!firstFetch.response.ok) {
      res.status(502).json({
        success: false,
        httpStatus: firstFetch.response.status,
        partial: { accessKey: urlAccessKey, date: resolvedDate },
        technicalError: `SEFAZ ${firstFetch.finalUrl.hostname} retornou HTTP ${firstFetch.response.status} ${firstFetch.response.statusText || ''}`.trim(),
        message: `A SEFAZ retornou erro HTTP ${firstFetch.response.status}.`,
      });
      return;
    }

    let parsed = parseSefazHtml(firstFetch.html);

    // SEFAZ RS NFCE-COM.aspx often wraps SAT-WEB-NFE-NFC_QRCODE_1.asp in an <iframe>
    if (parsed.items.length === 0) {
      const iframeSrc = extractIframeSrc(firstFetch.html);
      if (iframeSrc) {
        try {
          const iframeUrl = new URL(iframeSrc, firstFetch.finalUrl);
          if (isAllowedSefazHost(iframeUrl.hostname)) {
            const iframeFetch = await fetchSafeSefazPage(iframeUrl, cookieMap);
            if (iframeFetch.response.ok) {
              const iframeParsed = parseSefazHtml(iframeFetch.html);
              if (
                iframeParsed.items.length > 0 ||
                iframeParsed.marketName ||
                iframeParsed.sefazMessage
              ) {
                parsed = {
                  marketName: iframeParsed.marketName || parsed.marketName,
                  date: iframeParsed.date || parsed.date,
                  subtotalAmount:
                    iframeParsed.subtotalAmount ?? parsed.subtotalAmount,
                  deliveryFee: iframeParsed.deliveryFee ?? parsed.deliveryFee,
                  otherFees: iframeParsed.otherFees ?? parsed.otherFees,
                  discountAmount:
                    iframeParsed.discountAmount ?? parsed.discountAmount,
                  totalAmount: iframeParsed.totalAmount ?? parsed.totalAmount,
                  hasCaptcha: iframeParsed.hasCaptcha || parsed.hasCaptcha,
                  sefazMessage: iframeParsed.sefazMessage || parsed.sefazMessage,
                  items: iframeParsed.items,
                };
              }
            }
          }
        } catch {
          // Keep original parsed result if iframe fetch fails
        }
      }
    }

    if (parsed.items.length === 0) {
      const techReason = parsed.hasCaptcha
        ? `CAPTCHA detectado na pagina da SEFAZ (${firstFetch.finalUrl.hostname})`
        : parsed.sefazMessage
        ? `SEFAZ (${firstFetch.finalUrl.hostname}): ${parsed.sefazMessage}`
        : `Nenhum item extraido de #tabResult ou <tr> em ${firstFetch.finalUrl.hostname} (HTTP ${firstFetch.response.status}, ${firstFetch.html.length} bytes)`;

      res.status(422).json({
        success: false,
        httpStatus: firstFetch.response.status,
        partial: {
          marketName: parsed.marketName,
          date: parsed.date || resolvedDate,
          accessKey: urlAccessKey,
          subtotalAmount: parsed.subtotalAmount,
          deliveryFee: parsed.deliveryFee,
          otherFees: parsed.otherFees,
          discountAmount: parsed.discountAmount,
          totalAmount: parsed.totalAmount,
        },
        technicalError: techReason,
        message: parsed.hasCaptcha
          ? 'A SEFAZ exigiu verificação CAPTCHA para abrir esta nota.'
          : parsed.sefazMessage ||
            'Não foi possível localizar a tabela de itens no HTML retornado pela SEFAZ.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      marketName: parsed.marketName || 'Estabelecimento (NFC-e)',
      date: parsed.date || resolvedDate,
      accessKey: urlAccessKey,
      subtotalAmount: parsed.subtotalAmount,
      deliveryFee: parsed.deliveryFee,
      otherFees: parsed.otherFees,
      discountAmount: parsed.discountAmount,
      totalAmount: parsed.totalAmount,
      items: parsed.items,
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (
      rawMsg.startsWith('HOST_NOT_ALLOWED') ||
      rawMsg.startsWith('PRIVATE_IP_BLOCKED')
    ) {
      res.status(403).json({
        success: false,
        partial: { accessKey: urlAccessKey, date: resolvedDate },
        technicalError: rawMsg,
        message: 'Endereço de destino não permitido para consulta direta.',
      });
      return;
    }

    const isTimeout =
      err instanceof Error &&
      (err.name === 'AbortError' || rawMsg.toLowerCase().includes('abort'));

    res.status(502).json({
      success: false,
      partial: { accessKey: urlAccessKey, date: resolvedDate },
      technicalError: isTimeout
        ? `Timeout (7000ms) ao conectar com ${parsedUrl.hostname}`
        : `Falha na requisicao SEFAZ (${parsedUrl.hostname}): ${rawMsg}`,
      message: isTimeout
        ? 'A SEFAZ demorou para responder (tempo limite excedido).'
        : 'Não foi possível consultar o servidor da SEFAZ.',
    });
  }
}
