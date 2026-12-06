import crypto from 'node:crypto';
import type { ApiRequest, ApiResponse } from '../consultar-nota.ts';

function parseBody(body: unknown): Record<string, unknown> {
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

function timingSafeEqualsUtf8(expected: string, candidate: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(candidate, 'utf8');
  if (a.length !== b.length) {
    // Compare against dummy buffer of same length to preserve constant-time behavior
    crypto.timingSafeEqual(a, a);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method === 'OPTIONS') {
    res.setHeader?.('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader?.('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end?.();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({
      verified: false,
      message: 'Método não permitido.',
    });
    return;
  }

  const configuredSecret = process.env.ADMIN_SECRET?.trim() || '';
  if (!configuredSecret || configuredSecret === 'MY_ADMIN_SECRET') {
    // No server-side secret configured; client verifies directly against Supabase RPC
    res.status(200).json({
      verified: false,
      serverConfigured: false,
    });
    return;
  }

  const body = parseBody(req.body);
  const candidate =
    typeof body.adminSecret === 'string' ? body.adminSecret.trim() : '';

  if (!candidate) {
    res.status(400).json({
      verified: false,
      serverConfigured: true,
      message: 'Informe a senha mestra (admin_secret).',
    });
    return;
  }

  if (!timingSafeEqualsUtf8(configuredSecret, candidate)) {
    res.status(401).json({
      verified: false,
      serverConfigured: true,
      message: 'Senha mestra incorreta.',
    });
    return;
  }

  res.status(200).json({
    verified: true,
    serverConfigured: true,
  });
}
