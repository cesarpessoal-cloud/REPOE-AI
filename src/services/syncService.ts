import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  AdminHouseholdSummary,
  CasualExpense,
  Category,
  ExtraShoppingItem,
  FuelRecord,
  FuelReferencePrices,
  HistoryRecord,
  HouseholdMember,
  IgnoredItem,
  ImportedReceiptEntry,
  PantryItem,
  PriceRecord,
  Unit,
  Vehicle,
  VehicleDocument,
  VehicleMaintenance,
} from '../types';

const DEFAULT_SUPABASE_URL = 'https://aiaisnzcutrhwtbdvwtv.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'sb_publishable_JIpyjfYIOajeWXEvAx7WnQ_FAZbmN31';

function sanitizeEnvValue(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw.trim();
  // Remove repeated leading/trailing single or double quotes
  cleaned = cleaned.replace(/^["']+|["']+$/g, '').trim();
  if (
    !cleaned ||
    cleaned.toLowerCase() === 'undefined' ||
    cleaned.toLowerCase() === 'null'
  ) {
    return '';
  }
  return cleaned;
}

function normalizeSupabaseUrl(raw: unknown): string {
  return sanitizeEnvValue(raw).replace(/\/+$/, '');
}

function validateHttpsSupabaseUrl(candidate: string): string | null {
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function resolveSupabaseCredentials(): {
  url: string;
  anonKey: string;
} | null {
  // Prioriza sempre a URL e a chave exatas do projeto Supabase
  const primaryUrl = normalizeSupabaseUrl(DEFAULT_SUPABASE_URL);
  const envUrl = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
  const candidateUrl = primaryUrl.startsWith('https://')
    ? primaryUrl
    : envUrl.startsWith('https://')
    ? envUrl
    : '';

  const validatedUrl = validateHttpsSupabaseUrl(candidateUrl);
  if (!validatedUrl) return null;

  const primaryKey = sanitizeEnvValue(DEFAULT_SUPABASE_ANON_KEY);
  const envKey = sanitizeEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);
  const resolvedKey = primaryKey || envKey;
  if (!resolvedKey) return null;

  return {
    url: validatedUrl,
    anonKey: resolvedKey,
  };
}

let cachedClient: SupabaseClient | null = null;
let cachedSignature: string | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(resolveSupabaseCredentials());
}

export function getSupabaseClient(): SupabaseClient | null {
  const creds = resolveSupabaseCredentials();
  if (!creds) return null;

  const safeUrl = validateHttpsSupabaseUrl(creds.url);
  if (!safeUrl) return null;

  const signature = `${safeUrl}|${creds.anonKey}`;
  if (!cachedClient || cachedSignature !== signature) {
    try {
      cachedClient = createClient(safeUrl, creds.anonKey, {
        realtime: {
          params: {
            eventsPerSecond: 10,
          },
        },
      });
      cachedSignature = signature;
    } catch {
      cachedClient = null;
      cachedSignature = null;
      return null;
    }
  }
  return cachedClient;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateInviteCode(): string {
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    const idx = Math.floor(Math.random() * CODE_ALPHABET.length);
    suffix += CODE_ALPHABET[idx];
  }
  return `CASA-${suffix}`;
}

export function normalizeInviteCode(raw: string): string {
  return raw
    .toUpperCase()
    .trim()
    .replace(/\s+/g, '-');
}

export const DEFAULT_INITIAL_PIN = '0000';

export function sanitizePinInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export function sanitizeFourDigitPinInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 4);
}

export function isValidPin(raw: string): boolean {
  return /^\d{4,6}$/.test(raw.trim());
}

export function isDefaultInitialPin(raw: string | null | undefined): boolean {
  return sanitizePinInput(raw || '') === DEFAULT_INITIAL_PIN;
}

export function isValidPersonalFourDigitPin(raw: string): boolean {
  const clean = sanitizePinInput(raw);
  return /^\d{4}$/.test(clean) && clean !== DEFAULT_INITIAL_PIN;
}

export function pinsMatch(expected: string, candidate: string): boolean {
  if (expected.length !== candidate.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ candidate.charCodeAt(i);
  }
  return diff === 0;
}

export const HOUSEHOLD_CODE_STORAGE_KEY = 'household_code';
export const HOUSEHOLD_PIN_STORAGE_KEY = 'household_pin';
const DEVICE_MEMBER_ID_KEY = 'repoe-ai:device-member-id';
export const PROTECTED_ADMIN_HOUSEHOLD_CODE = 'CASA-5918';

export function getOrCreateDeviceMemberId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_MEMBER_ID_KEY)?.trim();
    if (existing) return existing;
    const created = `usr-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    localStorage.setItem(DEVICE_MEMBER_ID_KEY, created);
    return created;
  } catch {
    return `usr-${Date.now().toString(36)}`;
  }
}

export function saveHouseholdSessionCredentials(code: string, pin: string): void {
  try {
    const cleanCode = normalizeInviteCode(code);
    const cleanPin = sanitizePinInput(pin);
    if (cleanCode) {
      localStorage.setItem(HOUSEHOLD_CODE_STORAGE_KEY, cleanCode);
    }
    if (cleanPin) {
      localStorage.setItem(HOUSEHOLD_PIN_STORAGE_KEY, cleanPin);
    }
  } catch {
    // Ignore storage quota/privacy errors
  }
}

export function readSavedHouseholdCredentials(): {
  code: string | null;
  pin: string | null;
} {
  try {
    const code = localStorage.getItem(HOUSEHOLD_CODE_STORAGE_KEY);
    const pin = localStorage.getItem(HOUSEHOLD_PIN_STORAGE_KEY);
    return {
      code: code?.trim() ? normalizeInviteCode(code) : null,
      pin: pin?.trim() ? sanitizePinInput(pin) : null,
    };
  } catch {
    return { code: null, pin: null };
  }
}

export function clearHouseholdSessionCredentials(): void {
  try {
    localStorage.removeItem(HOUSEHOLD_CODE_STORAGE_KEY);
    localStorage.removeItem(HOUSEHOLD_PIN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export const SUPABASE_SQL_SCHEMA = `-- Repõe Aí — Estrutura SQL para Sincronização em Tempo Real (Supabase)
-- Cole e execute no SQL Editor do seu projeto Supabase.

create extension if not exists "pgcrypto";

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  invite_code text unique not null,
  access_pin text,
  last_updated_by text,
  last_updated_at timestamptz default now(),
  extra_items jsonb not null default '[]'::jsonb,
  casual_expenses jsonb not null default '[]'::jsonb,
  fuel_records jsonb not null default '[]'::jsonb,
  fuel_reference_prices jsonb not null default '{}'::jsonb,
  vehicles jsonb not null default '[]'::jsonb,
  vehicle_maintenances jsonb not null default '[]'::jsonb,
  vehicle_documents jsonb not null default '[]'::jsonb,
  categories jsonb not null default '[]'::jsonb,
  imported_receipt_keys jsonb not null default '[]'::jsonb,
  members jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- Migração segura caso a tabela households já exista no projeto
alter table public.households add column if not exists access_pin text;
alter table public.households add column if not exists extra_items jsonb not null default '[]'::jsonb;
alter table public.households add column if not exists casual_expenses jsonb not null default '[]'::jsonb;
alter table public.households add column if not exists fuel_records jsonb not null default '[]'::jsonb;
alter table public.households add column if not exists fuel_reference_prices jsonb not null default '{}'::jsonb;
alter table public.households add column if not exists vehicles jsonb not null default '[]'::jsonb;
alter table public.households add column if not exists vehicle_maintenances jsonb not null default '[]'::jsonb;
alter table public.households add column if not exists vehicle_documents jsonb not null default '[]'::jsonb;
alter table public.households add column if not exists categories jsonb not null default '[]'::jsonb;
alter table public.households add column if not exists imported_receipt_keys jsonb not null default '[]'::jsonb;
alter table public.households add column if not exists members jsonb not null default '[]'::jsonb;

create table if not exists public.items (
  id text primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  category text not null,
  current_quantity numeric not null default 0,
  last_purchase_quantity numeric not null default 1,
  unit text not null default 'un',
  last_purchase_date date not null,
  warning_margin_days integer not null default 3,
  initial_estimated_days integer not null default 15,
  manually_out_of_stock boolean not null default false,
  reference_price numeric,
  last_paid_price numeric,
  updated_at timestamptz not null default now()
);

-- Migração segura caso a tabela items já exista no projeto
alter table public.items add column if not exists reference_price numeric;
alter table public.items add column if not exists last_paid_price numeric;

create table if not exists public.purchase_history (
  id text primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  item_id text not null references public.items(id) on delete cascade,
  event_date date not null,
  quantity numeric not null default 0,
  event_type text not null check (event_type in ('purchase', 'finished')),
  created_at timestamptz not null default now()
);

create table if not exists public.price_records (
  id text primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  item_id text not null references public.items(id) on delete cascade,
  market_name text not null,
  unit_price numeric not null,
  quantity numeric not null default 1,
  recorded_date date not null,
  created_at timestamptz not null default now()
);

create table if not exists public.ignored_items (
  id text primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  normalized_name text not null,
  category text not null default 'Outros',
  unit text not null default 'un',
  ignored_at date not null default current_date,
  created_at timestamptz not null default now()
);

create index if not exists idx_items_household on public.items(household_id);
create index if not exists idx_history_household on public.purchase_history(household_id);
create index if not exists idx_prices_household on public.price_records(household_id);
create index if not exists idx_ignored_household on public.ignored_items(household_id);

-- Habilita Realtime nas tabelas compartilhadas
alter publication supabase_realtime add table public.households;
alter publication supabase_realtime add table public.items;
alter publication supabase_realtime add table public.purchase_history;
alter publication supabase_realtime add table public.price_records;
alter publication supabase_realtime add table public.ignored_items;

-- Políticas de acesso por código de convite (para uso rápido com anon key)
alter table public.households enable row level security;
alter table public.items enable row level security;
alter table public.purchase_history enable row level security;
alter table public.price_records enable row level security;
alter table public.ignored_items enable row level security;

create policy "Allow household access" on public.households for all using (true) with check (true);
create policy "Allow items access" on public.items for all using (true) with check (true);
create policy "Allow history access" on public.purchase_history for all using (true) with check (true);
create policy "Allow prices access" on public.price_records for all using (true) with check (true);
create policy "Allow ignored access" on public.ignored_items for all using (true) with check (true);

-- Funções RPC do Painel Super Admin (substitua ALTERE-ESTA-SENHA-MESTRA pela sua senha mestra)
create or replace function public.admin_list_households(admin_secret text)
returns table (
  id uuid,
  invite_code text,
  last_updated_at timestamptz,
  last_updated_by text,
  created_at timestamptz,
  members jsonb,
  items_count bigint,
  purchase_history_count bigint
)
language plpgsql
security definer
as $$
begin
  if coalesce(admin_secret, '') <> 'ALTERE-ESTA-SENHA-MESTRA' then
    raise exception 'Unauthorized: invalid admin_secret';
  end if;

  return query
  select
    h.id,
    h.invite_code,
    h.last_updated_at,
    h.last_updated_by,
    h.created_at,
    coalesce(h.members, '[]'::jsonb) as members,
    (select count(*) from public.items i where i.household_id = h.id) as items_count,
    (select count(*) from public.purchase_history ph where ph.household_id = h.id) as purchase_history_count
  from public.households h
  order by coalesce(h.last_updated_at, h.created_at) desc;
end;
$$;

create or replace function public.admin_update_invite_code(
  target_household_id uuid,
  new_invite_code text,
  admin_secret text
)
returns void
language plpgsql
security definer
as $$
begin
  if coalesce(admin_secret, '') <> 'ALTERE-ESTA-SENHA-MESTRA' then
    raise exception 'Unauthorized: invalid admin_secret';
  end if;

  update public.households
  set invite_code = upper(trim(new_invite_code)),
      last_updated_at = now()
  where id = target_household_id;
end;
$$;

create or replace function public.admin_reset_household(
  target_household_id uuid,
  admin_secret text
)
returns void
language plpgsql
security definer
as $$
begin
  if coalesce(admin_secret, '') <> 'ALTERE-ESTA-SENHA-MESTRA' then
    raise exception 'Unauthorized: invalid admin_secret';
  end if;

  if exists (
    select 1 from public.households
    where id = target_household_id
      and upper(trim(invite_code)) = 'CASA-5918'
  ) then
    raise exception 'Protected: CASA-5918 cannot be reset';
  end if;

  delete from public.purchase_history where household_id = target_household_id;
  delete from public.price_records where household_id = target_household_id;
  delete from public.ignored_items where household_id = target_household_id;
  delete from public.items where household_id = target_household_id;

  update public.households
  set extra_items = '[]'::jsonb,
      casual_expenses = '[]'::jsonb,
      fuel_records = '[]'::jsonb,
      vehicles = '[]'::jsonb,
      vehicle_maintenances = '[]'::jsonb,
      vehicle_documents = '[]'::jsonb,
      imported_receipt_keys = '[]'::jsonb,
      last_updated_at = now(),
      last_updated_by = 'Super Admin'
  where id = target_household_id;
end;
$$;

create or replace function public.admin_delete_household(
  target_household_id uuid,
  admin_secret text
)
returns void
language plpgsql
security definer
as $$
begin
  if coalesce(admin_secret, '') <> 'ALTERE-ESTA-SENHA-MESTRA' then
    raise exception 'Unauthorized: invalid admin_secret';
  end if;

  if exists (
    select 1 from public.households
    where id = target_household_id
      and upper(trim(invite_code)) = 'CASA-5918'
  ) then
    raise exception 'Protected: CASA-5918 cannot be deleted';
  end if;

  delete from public.households where id = target_household_id;
end;
$$;

create or replace function public.admin_remove_household_member(
  target_household_id uuid,
  target_member_id text,
  admin_secret text
)
returns void
language plpgsql
security definer
as $$
begin
  if coalesce(admin_secret, '') <> 'ALTERE-ESTA-SENHA-MESTRA' then
    raise exception 'Unauthorized: invalid admin_secret';
  end if;

  update public.households
  set members = coalesce(
    (
      select jsonb_agg(elem)
      from jsonb_array_elements(coalesce(members, '[]'::jsonb)) elem
      where coalesce(elem->>'id', elem #>> '{}') <> target_member_id
    ),
    '[]'::jsonb
  ),
  last_updated_at = now()
  where id = target_household_id;
end;
$$;`;

export interface RemoteSnapshot {
  householdId: string;
  inviteCode: string;
  accessPin: string | null;
  lastUpdatedBy: string | null;
  lastUpdatedAt: string | null;
  items: PantryItem[];
  extraItems: ExtraShoppingItem[];
  priceRecords: PriceRecord[];
  ignoredItems: IgnoredItem[];
  casualExpenses: CasualExpense[];
  fuelRecords: FuelRecord[] | null;
  fuelReferencePrices: FuelReferencePrices | null;
  vehicles: Vehicle[] | null;
  vehicleMaintenances: VehicleMaintenance[] | null;
  vehicleDocuments: VehicleDocument[] | null;
  categories: string[];
  importedReceiptKeys: ImportedReceiptEntry[] | null;
}

export interface SyncPushResult {
  ok: boolean;
  error?: string;
  schemaWarning?: string;
}

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = (err.code || '').toUpperCase();
  const msg = (err.message || '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    msg.includes('column') ||
    msg.includes('schema cache')
  );
}

export type VerifyHouseholdAccessResult =
  | {
      status: 'ok';
      inviteCode: string;
      accessPin: string | null;
    }
  | {
      status: 'not_found';
    }
  | {
      status: 'missing_pin_column';
    }
  | {
      status: 'network_error';
      error: string;
    };

export async function verifyHouseholdAccess(
  householdId: string,
  expectedInviteCode?: string | null
): Promise<VerifyHouseholdAccessResult> {
  if (!householdId?.trim()) {
    return { status: 'not_found' };
  }
  const client = getSupabaseClient();
  if (!client) {
    return { status: 'network_error', error: 'Supabase não configurado.' };
  }

  const cleanCode = expectedInviteCode
    ? normalizeInviteCode(expectedInviteCode)
    : '';
  let query = client
    .from('households')
    .select('id, invite_code, access_pin')
    .eq('id', householdId);
  if (cleanCode) {
    query = query.eq('invite_code', cleanCode);
  }

  const { data, error } = await query.maybeSingle();

  if (error) {
    if (isMissingColumnError(error)) {
      return { status: 'missing_pin_column' };
    }
    return { status: 'network_error', error: error.message };
  }

  if (!data?.id) {
    return { status: 'not_found' };
  }

  return {
    status: 'ok',
    inviteCode: String(data.invite_code),
    accessPin:
      typeof data.access_pin === 'string' && data.access_pin.trim()
        ? data.access_pin.trim()
        : null,
  };
}

function normalizeMembersList(raw: unknown): HouseholdMember[] {
  if (!Array.isArray(raw)) return [];
  const result: HouseholdMember[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (typeof entry === 'string') {
      const name = entry.trim();
      if (!name) continue;
      const id = `name:${name.toLowerCase()}`;
      if (seen.has(id)) continue;
      seen.add(id);
      result.push({
        id,
        name,
        source: 'members',
      });
    } else if (entry && typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      const rawName =
        typeof obj.name === 'string'
          ? obj.name.trim()
          : typeof obj.memberName === 'string'
          ? obj.memberName.trim()
          : '';
      const rawId =
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : rawName
          ? `name:${rawName.toLowerCase()}`
          : `member-${i}`;
      if (!rawName && !rawId) continue;
      if (seen.has(rawId)) continue;
      seen.add(rawId);
      result.push({
        id: rawId,
        name: rawName || rawId,
        joinedAt: typeof obj.joinedAt === 'string' ? obj.joinedAt : null,
        lastSeenAt: typeof obj.lastSeenAt === 'string' ? obj.lastSeenAt : null,
        role: typeof obj.role === 'string' ? obj.role : null,
        source: 'members',
      });
    }
  }

  return result;
}

async function registerMemberInHouseholdRow(
  client: SupabaseClient,
  householdId: string,
  memberName: string,
  role: 'Criador' | 'Membro'
): Promise<void> {
  if (!householdId?.trim()) return;
  const cleanName = memberName.trim() || 'Você';
  const deviceId = getOrCreateDeviceMemberId();
  const nowISO = new Date().toISOString();

  const { data, error } = await client
    .from('households')
    .select('members')
    .eq('id', householdId)
    .maybeSingle();

  if (error) {
    if (!isMissingColumnError(error)) {
      console.warn('[Repõe Aí / Supabase] Aviso ao ler members:', error.message);
    }
    return;
  }

  const existingMembers = normalizeMembersList(data?.members);
  const existingIdx = existingMembers.findIndex(
    (m) =>
      m.id === deviceId ||
      (m.id.startsWith('name:') &&
        m.name.toLowerCase() === cleanName.toLowerCase())
  );

  let nextMembers: HouseholdMember[];
  if (existingIdx >= 0) {
    nextMembers = existingMembers.map((m, idx) =>
      idx === existingIdx
        ? {
            id: deviceId,
            name: cleanName,
            joinedAt: m.joinedAt || nowISO,
            lastSeenAt: nowISO,
            role: m.role || role,
          }
        : m
    );
  } else {
    nextMembers = [
      ...existingMembers,
      {
        id: deviceId,
        name: cleanName,
        joinedAt: nowISO,
        lastSeenAt: nowISO,
        role,
      },
    ];
  }

  const { error: updateErr } = await client
    .from('households')
    .update({
      members: nextMembers.map((m) => ({
        id: m.id,
        name: m.name,
        joinedAt: m.joinedAt ?? nowISO,
        lastSeenAt: m.lastSeenAt ?? nowISO,
        role: m.role ?? 'Membro',
      })),
    })
    .eq('id', householdId);

  if (updateErr && !isMissingColumnError(updateErr)) {
    console.warn(
      '[Repõe Aí / Supabase] Aviso ao atualizar members:',
      updateErr.message
    );
  }
}

export async function fetchHouseholdSnapshot(
  householdId: string
): Promise<RemoteSnapshot | null> {
  if (!householdId?.trim()) return null;
  const client = getSupabaseClient();
  if (!client) return null;

  const { data: household, error: hErr } = await client
    .from('households')
    .select('*')
    .eq('id', householdId)
    .single();

  if (hErr || !household || String(household.id) !== householdId) {
    if (hErr) {
      console.error('[Repõe Aí / Supabase] Erro ao buscar casa:', hErr);
    }
    return null;
  }

  const [itemsRes, historyRes, pricesRes, ignoredRes] = await Promise.all([
    client.from('items').select('*').eq('household_id', householdId),
    client.from('purchase_history').select('*').eq('household_id', householdId),
    client.from('price_records').select('*').eq('household_id', householdId),
    client.from('ignored_items').select('*').eq('household_id', householdId),
  ]);

  if (itemsRes.error || historyRes.error || pricesRes.error || ignoredRes.error) {
    console.error('[Repõe Aí / Supabase] Erro ao buscar tabelas filhas:', {
      items: itemsRes.error,
      history: historyRes.error,
      prices: pricesRes.error,
      ignored: ignoredRes.error,
    });
    throw new Error('Erro ao carregar dados sincronizados do Supabase.');
  }

  const scopedHistoryRows = (historyRes.data || []).filter(
    (row) => String(row.household_id || '') === householdId
  );
  const scopedItemRows = (itemsRes.data || []).filter(
    (row) => String(row.household_id || '') === householdId
  );
  const scopedPriceRows = (pricesRes.data || []).filter(
    (row) => String(row.household_id || '') === householdId
  );
  const scopedIgnoredRows = (ignoredRes.data || []).filter(
    (row) => String(row.household_id || '') === householdId
  );

  const historyByItem = new Map<string, HistoryRecord[]>();
  for (const row of scopedHistoryRows) {
    const list = historyByItem.get(row.item_id) || [];
    list.push({
      id: String(row.id),
      date: String(row.event_date),
      quantity: Number(row.quantity) || 0,
      type: row.event_type === 'finished' ? 'finished' : 'purchase',
    });
    historyByItem.set(row.item_id, list);
  }

  const items: PantryItem[] = scopedItemRows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    category: row.category as Category,
    currentQuantity: Number(row.current_quantity) || 0,
    lastPurchaseQuantity: Number(row.last_purchase_quantity) || 1,
    unit: (row.unit as Unit) || 'un',
    lastPurchaseDate: String(row.last_purchase_date),
    warningMarginDays: Number(row.warning_margin_days) || 3,
    initialEstimatedDays: Number(row.initial_estimated_days) || 15,
    manuallyOutOfStock: Boolean(row.manually_out_of_stock),
    referencePrice:
      row.reference_price != null ? Number(row.reference_price) : null,
    lastPaidPrice:
      row.last_paid_price != null ? Number(row.last_paid_price) : null,
    history: (historyByItem.get(String(row.id)) || []).sort((a, b) =>
      a.date.localeCompare(b.date)
    ),
  }));

  const priceRecords: PriceRecord[] = scopedPriceRows.map((row) => ({
    id: String(row.id),
    itemId: String(row.item_id),
    marketName: String(row.market_name),
    unitPrice: Number(row.unit_price) || 0,
    quantity: Number(row.quantity) || 1,
    date: String(row.recorded_date),
  }));

  const ignoredItems: IgnoredItem[] = scopedIgnoredRows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    normalizedName: String(row.normalized_name),
    category: (row.category as Category) || 'Outros',
    unit: (row.unit as Unit) || 'un',
    ignoredAt: String(row.ignored_at),
  }));

  const extraItems: ExtraShoppingItem[] = Array.isArray(household.extra_items)
    ? household.extra_items
    : [];

  const casualExpenses: CasualExpense[] = Array.isArray(household.casual_expenses)
    ? household.casual_expenses
    : [];

  const fuelRecords: FuelRecord[] | null =
    household.fuel_records === undefined
      ? null
      : Array.isArray(household.fuel_records)
      ? household.fuel_records
      : [];

  const fuelReferencePrices: FuelReferencePrices | null =
    household.fuel_reference_prices === undefined
      ? null
      : household.fuel_reference_prices &&
        typeof household.fuel_reference_prices === 'object'
      ? (household.fuel_reference_prices as FuelReferencePrices)
      : {};

  const vehicles: Vehicle[] | null =
    household.vehicles === undefined
      ? null
      : Array.isArray(household.vehicles)
      ? household.vehicles.filter(
          (v: unknown): v is Vehicle =>
            Boolean(v) &&
            typeof v === 'object' &&
            typeof (v as Vehicle).id === 'string' &&
            typeof (v as Vehicle).name === 'string'
        )
      : [];

  const vehicleMaintenances: VehicleMaintenance[] | null =
    household.vehicle_maintenances === undefined
      ? null
      : Array.isArray(household.vehicle_maintenances)
      ? household.vehicle_maintenances.filter(
          (m: unknown): m is VehicleMaintenance =>
            Boolean(m) &&
            typeof m === 'object' &&
            typeof (m as VehicleMaintenance).id === 'string' &&
            typeof (m as VehicleMaintenance).vehicleId === 'string'
        )
      : [];

  const vehicleDocuments: VehicleDocument[] | null =
    household.vehicle_documents === undefined
      ? null
      : Array.isArray(household.vehicle_documents)
      ? household.vehicle_documents.filter(
          (d: unknown): d is VehicleDocument =>
            Boolean(d) &&
            typeof d === 'object' &&
            typeof (d as VehicleDocument).id === 'string' &&
            typeof (d as VehicleDocument).docType === 'string'
        )
      : [];

  const categories: string[] = Array.isArray(household.categories)
    ? household.categories.filter((c: unknown): c is string => typeof c === 'string')
    : [];

  const importedReceiptKeys: ImportedReceiptEntry[] | null =
    household.imported_receipt_keys === undefined
      ? null
      : Array.isArray(household.imported_receipt_keys)
      ? household.imported_receipt_keys.filter(
          (entry: unknown): entry is ImportedReceiptEntry =>
            Boolean(entry) &&
            typeof entry === 'object' &&
            typeof (entry as ImportedReceiptEntry).key === 'string' &&
            (entry as ImportedReceiptEntry).key.trim().length > 0
        )
      : [];

  const accessPin: string | null =
    typeof household.access_pin === 'string' && household.access_pin.trim()
      ? household.access_pin.trim()
      : null;

  return {
    householdId: String(household.id),
    inviteCode: String(household.invite_code),
    accessPin,
    lastUpdatedBy: household.last_updated_by || null,
    lastUpdatedAt: household.last_updated_at || null,
    items,
    extraItems,
    priceRecords,
    ignoredItems,
    casualExpenses,
    fuelRecords,
    fuelReferencePrices,
    vehicles,
    vehicleMaintenances,
    vehicleDocuments,
    categories,
    importedReceiptKeys,
  };
}

export interface ScopedHouseholdFinanceDataset {
  householdId: string;
  inviteCode: string;
  label: string;
  items: PantryItem[];
  priceRecords: PriceRecord[];
  casualExpenses: CasualExpense[];
  extraItems: ExtraShoppingItem[];
  fuelRecords: FuelRecord[];
  vehicleMaintenances: VehicleMaintenance[];
  vehicleDocuments: VehicleDocument[];
  categories: string[];
}

export interface ScopedFinancesFetchResult {
  datasets: ScopedHouseholdFinanceDataset[];
  unauthorizedHouseholdIds: string[];
}

export async function fetchScopedFinancesFromSupabase(params: {
  householdIds: string[];
  inviteCodesById: Record<string, string>;
  labelsById: Record<string, string>;
  pinsById: Record<string, string | null | undefined>;
}): Promise<ScopedFinancesFetchResult | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const safeIds = Array.from(
    new Set(params.householdIds.map((id) => id.trim()).filter(Boolean))
  );
  if (safeIds.length === 0) {
    return { datasets: [], unauthorizedHouseholdIds: [] };
  }

  const allowedSet = new Set(safeIds);
  const unauthorizedHouseholdIds: string[] = [];
  const queryableEntries: Array<{ id: string; inviteCode: string }> = [];

  for (const id of safeIds) {
    const code = normalizeInviteCode(params.inviteCodesById[id] || '');
    const savedPin = sanitizePinInput(params.pinsById[id] || '');
    if (!code || !savedPin) {
      unauthorizedHouseholdIds.push(id);
      continue;
    }
    queryableEntries.push({ id, inviteCode: code });
  }

  if (queryableEntries.length === 0) {
    return { datasets: [], unauthorizedHouseholdIds };
  }

  // Step 1: Fetch ONLY linked household rows filtered strictly by BOTH invite_code and id, then verify PINs BEFORE reading child tables
  const householdRowResults = await Promise.all(
    queryableEntries.map(({ id, inviteCode }) =>
      client
        .from('households')
        .select('*')
        .eq('invite_code', inviteCode)
        .eq('id', id)
        .maybeSingle()
    )
  );

  for (const res of householdRowResults) {
    if (res.error) {
      console.error('[Repõe Aí / Supabase] Erro ao buscar casa vinculada:', res.error);
      throw new Error('Erro ao carregar dados financeiros das casas no Supabase.');
    }
  }

  const authorizedRows = new Map<string, Record<string, unknown>>();

  for (let i = 0; i < queryableEntries.length; i += 1) {
    const { id: expectedId, inviteCode: expectedCode } = queryableEntries[i];
    const row = householdRowResults[i]?.data as Record<string, unknown> | null;
    if (!row) {
      unauthorizedHouseholdIds.push(expectedId);
      continue;
    }
    const rowId = String(row.id || '').trim();
    const rowCode = normalizeInviteCode(String(row.invite_code || ''));
    if (
      !rowId ||
      rowId !== expectedId ||
      !allowedSet.has(rowId) ||
      rowCode !== expectedCode
    ) {
      unauthorizedHouseholdIds.push(expectedId);
      continue;
    }

    const storedPin =
      typeof row.access_pin === 'string' && row.access_pin.trim()
        ? sanitizePinInput(row.access_pin)
        : '';
    const savedPin = sanitizePinInput(params.pinsById[rowId] || '');

    if (
      !storedPin ||
      !savedPin ||
      !pinsMatch(storedPin, savedPin) ||
      isDefaultInitialPin(storedPin)
    ) {
      unauthorizedHouseholdIds.push(rowId);
      continue;
    }

    authorizedRows.set(rowId, row);
  }

  const authorizedIds = safeIds.filter((id) => authorizedRows.has(id));
  if (authorizedIds.length === 0) {
    return { datasets: [], unauthorizedHouseholdIds };
  }

  // Step 2: Query child tables strictly per authorized household using .eq('household_id', id)
  const childResults = await Promise.all(
    authorizedIds.map(async (id) => {
      const [itemsRes, historyRes, pricesRes] = await Promise.all([
        client.from('items').select('*').eq('household_id', id),
        client.from('purchase_history').select('*').eq('household_id', id),
        client.from('price_records').select('*').eq('household_id', id),
      ]);
      if (itemsRes.error || historyRes.error || pricesRes.error) {
        console.error('[Repõe Aí / Supabase] Erro ao buscar finanças escopadas:', {
          householdId: id,
          items: itemsRes.error,
          history: historyRes.error,
          prices: pricesRes.error,
        });
        throw new Error('Erro ao carregar dados financeiros das casas no Supabase.');
      }
      return {
        id,
        items: (itemsRes.data || []).filter((r) => String(r.household_id || '') === id),
        history: (historyRes.data || []).filter((r) => String(r.household_id || '') === id),
        prices: (pricesRes.data || []).filter((r) => String(r.household_id || '') === id),
      };
    })
  );

  const datasets: ScopedHouseholdFinanceDataset[] = [];
  for (const child of childResults) {
    const id = child.id;
    const row = authorizedRows.get(id);
    if (!row) continue;

    const historyByItem = new Map<string, HistoryRecord[]>();
    for (const hRow of child.history) {
      const itemId = String(hRow.item_id);
      const list = historyByItem.get(itemId) || [];
      list.push({
        id: String(hRow.id),
        date: String(hRow.event_date),
        quantity: Number(hRow.quantity) || 0,
        type: hRow.event_type === 'finished' ? 'finished' : 'purchase',
      });
      historyByItem.set(itemId, list);
    }

    const items: PantryItem[] = child.items.map((iRow) => ({
      id: String(iRow.id),
      name: String(iRow.name),
      category: iRow.category as Category,
      currentQuantity: Number(iRow.current_quantity) || 0,
      lastPurchaseQuantity: Number(iRow.last_purchase_quantity) || 1,
      unit: (iRow.unit as Unit) || 'un',
      lastPurchaseDate: String(iRow.last_purchase_date),
      warningMarginDays: Number(iRow.warning_margin_days) || 3,
      initialEstimatedDays: Number(iRow.initial_estimated_days) || 15,
      manuallyOutOfStock: Boolean(iRow.manually_out_of_stock),
      referencePrice:
        iRow.reference_price != null ? Number(iRow.reference_price) : null,
      lastPaidPrice:
        iRow.last_paid_price != null ? Number(iRow.last_paid_price) : null,
      history: (historyByItem.get(String(iRow.id)) || []).sort((a, b) =>
        a.date.localeCompare(b.date)
      ),
    }));

    const priceRecords: PriceRecord[] = child.prices.map((pRow) => ({
      id: String(pRow.id),
      itemId: String(pRow.item_id),
      marketName: String(pRow.market_name),
      unitPrice: Number(pRow.unit_price) || 0,
      quantity: Number(pRow.quantity) || 1,
      date: String(pRow.recorded_date),
    }));

    const inviteCode = String(row.invite_code || '');
    const label = (params.labelsById[id] || '').trim() || inviteCode;

    const extraItems: ExtraShoppingItem[] = Array.isArray(row.extra_items)
      ? (row.extra_items as ExtraShoppingItem[])
      : [];
    const casualExpenses: CasualExpense[] = Array.isArray(row.casual_expenses)
      ? (row.casual_expenses as CasualExpense[])
      : [];
    const fuelRecords: FuelRecord[] = Array.isArray(row.fuel_records)
      ? (row.fuel_records as FuelRecord[])
      : [];
    const vehicleMaintenances: VehicleMaintenance[] = Array.isArray(
      row.vehicle_maintenances
    )
      ? (row.vehicle_maintenances as VehicleMaintenance[])
      : [];
    const vehicleDocuments: VehicleDocument[] = Array.isArray(
      row.vehicle_documents
    )
      ? (row.vehicle_documents as VehicleDocument[])
      : [];
    const categories: string[] = Array.isArray(row.categories)
      ? (row.categories as unknown[]).filter(
          (c): c is string => typeof c === 'string'
        )
      : [];

    datasets.push({
      householdId: id,
      inviteCode,
      label,
      items,
      priceRecords,
      casualExpenses,
      extraItems,
      fuelRecords,
      vehicleMaintenances,
      vehicleDocuments,
      categories,
    });
  }

  return { datasets, unauthorizedHouseholdIds };
}

export async function verifyExternalHouseholdPin(params: {
  householdId: string;
  inviteCode: string;
  candidatePin: string;
}): Promise<{
  householdId: string;
  inviteCode: string;
  accessPin: string;
  isDefaultPin: boolean;
}> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  const cleanCode = normalizeInviteCode(params.inviteCode || '');
  if (!cleanCode) {
    throw new Error('Código da casa inválido.');
  }

  const cleanPin = sanitizePinInput(params.candidatePin);
  if (!isValidPin(cleanPin)) {
    throw new Error('Informe o PIN numérico da casa (4 dígitos).');
  }

  const { data, error } = await client
    .from('households')
    .select('id, invite_code, access_pin')
    .eq('invite_code', cleanCode)
    .eq('id', params.householdId)
    .maybeSingle();

  if (error) {
    throw new Error(`Erro ao validar PIN no Supabase: ${error.message}`);
  }
  if (!data?.id) {
    throw new Error('Casa não encontrada no Supabase.');
  }

  const storedPin =
    typeof data.access_pin === 'string' ? sanitizePinInput(data.access_pin) : '';
  if (!storedPin || !pinsMatch(storedPin, cleanPin)) {
    throw new Error('PIN incorreto para esta casa. Acesso negado.');
  }

  return {
    householdId: String(data.id),
    inviteCode: String(data.invite_code),
    accessPin: storedPin,
    isDefaultPin: isDefaultInitialPin(storedPin),
  };
}

export type AuthenticatedHouseholdConnect =
  | {
      mode: 'join';
      householdId: string;
      inviteCode: string;
      accessPin: string;
    }
  | {
      mode: 'create';
      inviteCode: string;
      accessPin: string;
    };

export async function authenticateHouseholdForConnect(params: {
  inviteCode: string;
  accessPin: string;
  mode: 'join' | 'create';
}): Promise<AuthenticatedHouseholdConnect | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const code = normalizeInviteCode(params.inviteCode);
  const effectivePin =
    params.mode === 'create'
      ? DEFAULT_INITIAL_PIN
      : sanitizePinInput(params.accessPin);

  if (!code) {
    throw new Error('Informe o código da casa.');
  }
  if (params.mode === 'join' && !isValidPin(effectivePin)) {
    throw new Error('Informe o PIN numérico da casa (4 a 6 dígitos).');
  }

  const { data: existing, error: findErr } = await client
    .from('households')
    .select('id, invite_code, access_pin')
    .eq('invite_code', code)
    .maybeSingle();

  if (findErr) {
    if (isMissingColumnError(findErr)) {
      throw new Error(
        'A coluna access_pin ainda não existe no Supabase. Execute o SQL atualizado em "Estrutura SQL das tabelas Supabase".'
      );
    }
    console.error('[Repõe Aí / Supabase] Erro ao buscar código da casa:', findErr);
    throw new Error('Não foi possível verificar o código da casa no Supabase.');
  }

  if (params.mode === 'join') {
    if (!existing?.id) {
      throw new Error(
        'Casa não encontrada com este código. Confira o código ou crie uma nova casa.'
      );
    }

    const storedPin =
      typeof existing.access_pin === 'string'
        ? existing.access_pin.trim()
        : '';

    if (!storedPin) {
      throw new Error(
        'Esta casa ainda não possui um PIN definido. Peça para alguém já conectado na casa definir o PIN em "Casa Compartilhada / Sincronizar".'
      );
    }

    if (!pinsMatch(storedPin, effectivePin)) {
      throw new Error(
        'PIN incorreto para esta casa. Acesso bloqueado — a casa não foi salva neste aparelho.'
      );
    }

    return {
      mode: 'join',
      householdId: String(existing.id),
      inviteCode: String(existing.invite_code || code),
      accessPin: storedPin,
    };
  }

  if (existing?.id) {
    throw new Error(
      'Este código de casa já está em uso. Clique em "Gerar outro" para criar um código único.'
    );
  }

  return {
    mode: 'create',
    inviteCode: code,
    accessPin: DEFAULT_INITIAL_PIN,
  };
}

export async function completeHouseholdConnectAndFetchSnapshot(params: {
  auth: AuthenticatedHouseholdConnect;
  memberName: string;
  localItems: PantryItem[];
  localExtraItems: ExtraShoppingItem[];
  localPriceRecords: PriceRecord[];
  localIgnoredItems: IgnoredItem[];
  localCasualExpenses: CasualExpense[];
  localFuelRecords: FuelRecord[];
  localFuelReferencePrices: FuelReferencePrices;
  localVehicles?: Vehicle[];
  localVehicleMaintenances?: VehicleMaintenance[];
  localVehicleDocuments?: VehicleDocument[];
  localCategories?: string[];
  localImportedReceiptKeys?: ImportedReceiptEntry[];
}): Promise<RemoteSnapshot | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  if (params.auth.mode === 'join') {
    await registerMemberInHouseholdRow(
      client,
      params.auth.householdId,
      params.memberName,
      'Membro'
    );

    const snapshot = await fetchHouseholdSnapshot(params.auth.householdId);
    if (!snapshot) {
      throw new Error('Falha ao carregar os dados da casa.');
    }
    return snapshot;
  }

  const code = params.auth.inviteCode;
  const nowISO = new Date().toISOString();
  const creatorMember: HouseholdMember = {
    id: getOrCreateDeviceMemberId(),
    name: params.memberName.trim() || 'Você',
    joinedAt: nowISO,
    lastSeenAt: nowISO,
    role: 'Criador',
  };

  const fullInsertPayload = {
    invite_code: code,
    access_pin: DEFAULT_INITIAL_PIN,
    last_updated_by: params.memberName,
    last_updated_at: nowISO,
    extra_items: params.localExtraItems,
    casual_expenses: params.localCasualExpenses,
    fuel_records: params.localFuelRecords,
    fuel_reference_prices: params.localFuelReferencePrices,
    vehicles: params.localVehicles ?? [],
    vehicle_maintenances: params.localVehicleMaintenances ?? [],
    vehicle_documents: params.localVehicleDocuments ?? [],
    categories: params.localCategories ?? [],
    imported_receipt_keys: params.localImportedReceiptKeys ?? [],
    members: [creatorMember],
  };

  let created: { id: string } | null = null;
  let createErr: { code?: string; message?: string } | null = null;

  const firstAttempt = await client
    .from('households')
    .insert(fullInsertPayload)
    .select('id')
    .single();
  created = firstAttempt.data;
  createErr = firstAttempt.error;

  if (createErr && isMissingColumnError(createErr)) {
    console.warn(
      '[Repõe Aí / Supabase] Colunas opcionais ausentes ao criar casa, tentando formato compatível:',
      createErr.message
    );
    const fallbackAttempt = await client
      .from('households')
      .insert({
        invite_code: code,
        access_pin: DEFAULT_INITIAL_PIN,
        last_updated_by: params.memberName,
        last_updated_at: nowISO,
        extra_items: params.localExtraItems,
        casual_expenses: params.localCasualExpenses,
      })
      .select('id')
      .single();
    created = fallbackAttempt.data;
    createErr = fallbackAttempt.error;
  }

  if (createErr || !created?.id) {
    console.error('[Repõe Aí / Supabase] Falha ao criar casa:', createErr);
    throw new Error(
      createErr?.message || 'Não foi possível criar a casa no Supabase.'
    );
  }

  const householdId = String(created.id);
  const pushResult = await pushFullStateToSupabase({
    householdId,
    memberName: params.memberName,
    items: params.localItems,
    extraItems: params.localExtraItems,
    priceRecords: params.localPriceRecords,
    ignoredItems: params.localIgnoredItems,
    casualExpenses: params.localCasualExpenses,
    fuelRecords: params.localFuelRecords,
    fuelReferencePrices: params.localFuelReferencePrices,
    vehicles: params.localVehicles,
    vehicleMaintenances: params.localVehicleMaintenances,
    vehicleDocuments: params.localVehicleDocuments,
    categories: params.localCategories,
    importedReceiptKeys: params.localImportedReceiptKeys,
  });

  if (!pushResult.ok) {
    console.error('[Repõe Aí / Supabase] Push inicial falhou:', pushResult.error);
  }

  const snapshot = await fetchHouseholdSnapshot(householdId);
  if (!snapshot) {
    throw new Error('Falha ao confirmar sincronização inicial.');
  }
  return snapshot;
}

export async function joinOrCreateSupabaseHousehold(params: {
  inviteCode: string;
  accessPin: string;
  mode: 'join' | 'create';
  memberName: string;
  localItems: PantryItem[];
  localExtraItems: ExtraShoppingItem[];
  localPriceRecords: PriceRecord[];
  localIgnoredItems: IgnoredItem[];
  localCasualExpenses: CasualExpense[];
  localFuelRecords: FuelRecord[];
  localFuelReferencePrices: FuelReferencePrices;
  localVehicles?: Vehicle[];
  localVehicleMaintenances?: VehicleMaintenance[];
  localVehicleDocuments?: VehicleDocument[];
  localCategories?: string[];
  localImportedReceiptKeys?: ImportedReceiptEntry[];
}): Promise<RemoteSnapshot | null> {
  const auth = await authenticateHouseholdForConnect({
    inviteCode: params.inviteCode,
    accessPin: params.accessPin,
    mode: params.mode,
  });
  if (!auth) return null;

  return completeHouseholdConnectAndFetchSnapshot({
    auth,
    memberName: params.memberName,
    localItems: params.localItems,
    localExtraItems: params.localExtraItems,
    localPriceRecords: params.localPriceRecords,
    localIgnoredItems: params.localIgnoredItems,
    localCasualExpenses: params.localCasualExpenses,
    localFuelRecords: params.localFuelRecords,
    localFuelReferencePrices: params.localFuelReferencePrices,
    localVehicles: params.localVehicles,
    localVehicleMaintenances: params.localVehicleMaintenances,
    localVehicleDocuments: params.localVehicleDocuments,
    localCategories: params.localCategories,
    localImportedReceiptKeys: params.localImportedReceiptKeys,
  });
}

export async function updateHouseholdPin(params: {
  householdId: string;
  newPin: string;
  memberName: string;
}): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: true };

  const pin = sanitizePinInput(params.newPin);
  if (!isValidPin(pin)) {
    return {
      ok: false,
      error: 'O PIN deve conter entre 4 e 6 números.',
    };
  }

  const { error } = await client
    .from('households')
    .update({
      access_pin: pin,
      last_updated_by: params.memberName,
      last_updated_at: new Date().toISOString(),
    })
    .eq('id', params.householdId);

  if (error) {
    if (isMissingColumnError(error)) {
      return {
        ok: false,
        error:
          'A coluna access_pin ainda não existe no Supabase. Execute o SQL atualizado primeiro.',
      };
    }
    return {
      ok: false,
      error: `Falha ao atualizar PIN no Supabase: ${error.message}`,
    };
  }

  return { ok: true };
}

export async function pushFullStateToSupabase(params: {
  householdId: string;
  memberName: string;
  items: PantryItem[];
  extraItems: ExtraShoppingItem[];
  priceRecords: PriceRecord[];
  ignoredItems: IgnoredItem[];
  casualExpenses: CasualExpense[];
  fuelRecords: FuelRecord[];
  fuelReferencePrices: FuelReferencePrices;
  vehicles?: Vehicle[];
  vehicleMaintenances?: VehicleMaintenance[];
  vehicleDocuments?: VehicleDocument[];
  categories?: string[];
  importedReceiptKeys?: ImportedReceiptEntry[];
}): Promise<SyncPushResult> {
  if (!params.householdId?.trim()) {
    return { ok: false, error: 'Casa inválida para sincronização.' };
  }

  const client = getSupabaseClient();
  if (!client) return { ok: true };

  const {
    householdId,
    memberName,
    items,
    extraItems,
    priceRecords,
    ignoredItems,
    casualExpenses,
    fuelRecords,
    fuelReferencePrices,
    vehicles,
    vehicleMaintenances,
    vehicleDocuments,
    categories,
    importedReceiptKeys,
  } = params;
  const nowISO = new Date().toISOString();
  let schemaWarning: string | undefined;

  // 1. Update households row (including vehicle_maintenances, vehicle_documents, vehicles, categories, imported_receipt_keys)
  const { error: hFullErr } = await client
    .from('households')
    .update({
      last_updated_by: memberName,
      last_updated_at: nowISO,
      extra_items: extraItems,
      casual_expenses: casualExpenses,
      fuel_records: fuelRecords,
      fuel_reference_prices: fuelReferencePrices,
      vehicles: vehicles ?? [],
      vehicle_maintenances: vehicleMaintenances ?? [],
      vehicle_documents: vehicleDocuments ?? [],
      categories: categories ?? [],
      imported_receipt_keys: importedReceiptKeys ?? [],
    })
    .eq('id', householdId);

  if (hFullErr) {
    if (isMissingColumnError(hFullErr)) {
      console.warn(
        '[Repõe Aí / Supabase] Colunas opcionais ausentes em households; salvando no modo compatível:',
        hFullErr.message
      );
      schemaWarning =
        'Execute o SQL atualizado no Supabase para sincronizar também Manutenções, Documentos de Veículos, Chaves de Notas e Categorias.';

      const { error: hMidErr } = await client
        .from('households')
        .update({
          last_updated_by: memberName,
          last_updated_at: nowISO,
          extra_items: extraItems,
          casual_expenses: casualExpenses,
          fuel_records: fuelRecords,
          fuel_reference_prices: fuelReferencePrices,
          vehicles: vehicles ?? [],
          categories: categories ?? [],
          imported_receipt_keys: importedReceiptKeys ?? [],
        })
        .eq('id', householdId);

      if (hMidErr && isMissingColumnError(hMidErr)) {
        const { error: hMidFuelErr } = await client
          .from('households')
          .update({
            last_updated_by: memberName,
            last_updated_at: nowISO,
            extra_items: extraItems,
            casual_expenses: casualExpenses,
            fuel_records: fuelRecords,
            fuel_reference_prices: fuelReferencePrices,
          })
          .eq('id', householdId);

        if (hMidFuelErr && !isMissingColumnError(hMidFuelErr)) {
          return {
            ok: false,
            error: `Falha ao sincronizar com Supabase: ${hMidFuelErr.message}`,
          };
        }

        if (hMidFuelErr && isMissingColumnError(hMidFuelErr)) {
          const { error: hCompatErr } = await client
            .from('households')
            .update({
              last_updated_by: memberName,
              last_updated_at: nowISO,
              extra_items: extraItems,
              casual_expenses: casualExpenses,
            })
            .eq('id', householdId);

          if (hCompatErr) {
            if (isMissingColumnError(hCompatErr)) {
              const { error: hMinErr } = await client
                .from('households')
                .update({
                  last_updated_by: memberName,
                  last_updated_at: nowISO,
                  extra_items: extraItems,
                })
                .eq('id', householdId);

              if (hMinErr) {
                console.error(
                  '[Repõe Aí / Supabase] Erro crítico ao salvar extra_items em households:',
                  hMinErr
                );
                return {
                  ok: false,
                  error: `Falha ao salvar lançamentos avulsos no Supabase: ${hMinErr.message}`,
                };
              }
            } else {
              console.error(
                '[Repõe Aí / Supabase] Erro ao atualizar households:',
                hCompatErr
              );
              return {
                ok: false,
                error: `Falha ao sincronizar com Supabase: ${hCompatErr.message}`,
              };
            }
          }
        }
      } else if (hMidErr) {
        return {
          ok: false,
          error: `Falha ao sincronizar com Supabase: ${hMidErr.message}`,
        };
      }
    } else {
      console.error(
        '[Repõe Aí / Supabase] Erro ao salvar households:',
        hFullErr
      );
      return {
        ok: false,
        error: `Falha ao salvar dados da casa no Supabase: ${hFullErr.message}`,
      };
    }
  }

  // Helper: strictly isolate child table writes to householdId using .eq('household_id', householdId)
  async function syncScopedChildRows<T extends { id: string; household_id: string }>(
    tableName: 'items' | 'purchase_history' | 'price_records' | 'ignored_items',
    rows: T[]
  ): Promise<{ error: { code?: string; message?: string } | null }> {
    if (rows.length === 0) return { error: null };

    const { data: existingRows, error: selectErr } = await client!
      .from(tableName)
      .select('id')
      .eq('household_id', householdId);

    if (selectErr) {
      return { error: selectErr };
    }

    const ownedIdSet = new Set(
      (existingRows || []).map((r: { id: unknown }) => String(r.id))
    );

    const toUpdate: T[] = [];
    const toInsert: T[] = [];

    for (const row of rows) {
      const scopedRow: T = { ...row, household_id: householdId };
      if (ownedIdSet.has(String(row.id))) {
        toUpdate.push(scopedRow);
      } else {
        toInsert.push(scopedRow);
      }
    }

    if (toUpdate.length > 0) {
      const updateResults = await Promise.all(
        toUpdate.map((row) => {
          const { id, household_id: _hid, ...fields } = row;
          return client!
            .from(tableName)
            .update({ ...fields, household_id: householdId })
            .eq('household_id', householdId)
            .eq('id', id);
        })
      );
      const firstUpdateErr = updateResults.find((res) => res.error)?.error;
      if (firstUpdateErr) {
        return { error: firstUpdateErr };
      }
    }

    if (toInsert.length > 0) {
      const { error: insertErr } = await client!
        .from(tableName)
        .insert(toInsert);

      if (insertErr) {
        // Never overwrite another household's primary key if a duplicate ID exists elsewhere
        if (insertErr.code === '23505') {
          for (const singleRow of toInsert) {
            const { error: singleErr } = await client!
              .from(tableName)
              .insert(singleRow);
            if (singleErr && singleErr.code !== '23505') {
              return { error: singleErr };
            }
          }
          return { error: null };
        }
        return { error: insertErr };
      }
    }

    return { error: null };
  }

  // 2. Sync pantry items and history strictly scoped by household_id
  if (items.length > 0) {
    const itemRows = items.map((item) => ({
      id: item.id,
      household_id: householdId,
      name: item.name,
      category: item.category,
      current_quantity: item.currentQuantity,
      last_purchase_quantity: item.lastPurchaseQuantity,
      unit: item.unit,
      last_purchase_date: item.lastPurchaseDate,
      warning_margin_days: item.warningMarginDays,
      initial_estimated_days: item.initialEstimatedDays,
      manually_out_of_stock: item.manuallyOutOfStock,
      reference_price: item.referencePrice ?? null,
      last_paid_price: item.lastPaidPrice ?? null,
      updated_at: nowISO,
    }));

    const { error: itemsErr } = await syncScopedChildRows('items', itemRows);

    if (itemsErr) {
      if (isMissingColumnError(itemsErr)) {
        console.warn(
          '[Repõe Aí / Supabase] Colunas reference_price/last_paid_price ausentes em items; salvando campos básicos:',
          itemsErr.message
        );
        schemaWarning =
          schemaWarning ||
          'Execute o SQL atualizado no Supabase para sincronizar preços de referência e combustível.';

        const compatItemRows = items.map((item) => ({
          id: item.id,
          household_id: householdId,
          name: item.name,
          category: item.category,
          current_quantity: item.currentQuantity,
          last_purchase_quantity: item.lastPurchaseQuantity,
          unit: item.unit,
          last_purchase_date: item.lastPurchaseDate,
          warning_margin_days: item.warningMarginDays,
          initial_estimated_days: item.initialEstimatedDays,
          manually_out_of_stock: item.manuallyOutOfStock,
          updated_at: nowISO,
        }));
        const { error: compatErr } = await syncScopedChildRows(
          'items',
          compatItemRows
        );

        if (compatErr) {
          console.error(
            '[Repõe Aí / Supabase] Erro ao salvar items:',
            compatErr
          );
          return {
            ok: false,
            error: `Falha ao salvar itens no Supabase: ${compatErr.message}`,
          };
        }
      } else {
        console.error('[Repõe Aí / Supabase] Erro ao salvar items:', itemsErr);
        return {
          ok: false,
          error: `Falha ao salvar itens no Supabase: ${itemsErr.message}`,
        };
      }
    }

    const historyRows = items.flatMap((item) =>
      item.history.map((h) => ({
        id: h.id,
        household_id: householdId,
        item_id: item.id,
        event_date: h.date,
        quantity: h.quantity,
        event_type: h.type,
      }))
    );

    if (historyRows.length > 0) {
      const { error: histErr } = await syncScopedChildRows(
        'purchase_history',
        historyRows
      );
      if (histErr) {
        console.error(
          '[Repõe Aí / Supabase] Erro ao salvar purchase_history:',
          histErr
        );
      }
    }
  }

  if (priceRecords.length > 0) {
    const priceRows = priceRecords.map((p) => ({
      id: p.id,
      household_id: householdId,
      item_id: p.itemId,
      market_name: p.marketName,
      unit_price: p.unitPrice,
      quantity: p.quantity,
      recorded_date: p.date,
    }));

    const { error: priceErr } = await syncScopedChildRows(
      'price_records',
      priceRows
    );
    if (priceErr) {
      console.error(
        '[Repõe Aí / Supabase] Erro ao salvar price_records:',
        priceErr
      );
    }
  }

  if (ignoredItems.length > 0) {
    const ignoredRows = ignoredItems.map((ig) => ({
      id: ig.id,
      household_id: householdId,
      name: ig.name,
      normalized_name: ig.normalizedName,
      category: ig.category,
      unit: ig.unit,
      ignored_at: ig.ignoredAt,
    }));

    const { error: ignErr } = await syncScopedChildRows(
      'ignored_items',
      ignoredRows
    );
    if (ignErr) {
      console.error(
        '[Repõe Aí / Supabase] Erro ao salvar ignored_items:',
        ignErr
      );
    }
  }

  return { ok: true, schemaWarning };
}

export async function deleteRemoteItem(
  householdId: string,
  itemId: string,
  memberName: string
): Promise<void> {
  if (!householdId?.trim() || !itemId?.trim()) return;
  const client = getSupabaseClient();
  if (!client) return;

  await client
    .from('items')
    .delete()
    .eq('household_id', householdId)
    .eq('id', itemId);

  await client
    .from('households')
    .update({
      last_updated_by: memberName,
      last_updated_at: new Date().toISOString(),
    })
    .eq('id', householdId);
}

export async function deleteRemoteIgnoredItem(
  householdId: string,
  ignoredId: string,
  memberName: string
): Promise<void> {
  if (!householdId?.trim() || !ignoredId?.trim()) return;
  const client = getSupabaseClient();
  if (!client) return;

  await client
    .from('ignored_items')
    .delete()
    .eq('household_id', householdId)
    .eq('id', ignoredId);

  await client
    .from('households')
    .update({
      last_updated_by: memberName,
      last_updated_at: new Date().toISOString(),
    })
    .eq('id', householdId);
}

export async function deleteRemotePriceRecord(
  householdId: string,
  priceRecordId: string,
  memberName: string
): Promise<{ ok: boolean; error?: string }> {
  if (!householdId?.trim() || !priceRecordId?.trim()) return { ok: true };
  const client = getSupabaseClient();
  if (!client) return { ok: true };

  const { error: delErr } = await client
    .from('price_records')
    .delete()
    .eq('household_id', householdId)
    .eq('id', priceRecordId);

  if (delErr) {
    console.error(
      '[Repõe Aí / Supabase] Erro ao excluir registro de preço:',
      delErr
    );
    return {
      ok: false,
      error: `Falha ao excluir preço no Supabase: ${delErr.message}`,
    };
  }

  const { error: hErr } = await client
    .from('households')
    .update({
      last_updated_by: memberName,
      last_updated_at: new Date().toISOString(),
    })
    .eq('id', householdId);

  if (hErr) {
    console.error(
      '[Repõe Aí / Supabase] Erro ao atualizar metadados da casa:',
      hErr
    );
  }

  return { ok: true };
}

export async function deleteRemotePurchaseHistoryRecord(
  householdId: string,
  historyId: string,
  memberName: string
): Promise<{ ok: boolean; error?: string }> {
  if (!householdId?.trim() || !historyId?.trim()) return { ok: true };
  const client = getSupabaseClient();
  if (!client) return { ok: true };

  const { error: delErr } = await client
    .from('purchase_history')
    .delete()
    .eq('household_id', householdId)
    .eq('id', historyId);

  if (delErr) {
    console.error(
      '[Repõe Aí / Supabase] Erro ao excluir registro de histórico:',
      delErr
    );
    return {
      ok: false,
      error: `Falha ao excluir histórico no Supabase: ${delErr.message}`,
    };
  }

  const { error: hErr } = await client
    .from('households')
    .update({
      last_updated_by: memberName,
      last_updated_at: new Date().toISOString(),
    })
    .eq('id', householdId);

  if (hErr) {
    console.error(
      '[Repõe Aí / Supabase] Erro ao atualizar metadados da casa:',
      hErr
    );
  }

  return { ok: true };
}

let activeRealtimeChannel: RealtimeChannel | null = null;
let activeRealtimeHouseholdId: string | null = null;

export async function clearAllHouseholdRealtimeChannels(): Promise<void> {
  const client = getSupabaseClient();
  activeRealtimeHouseholdId = null;
  if (!client) {
    activeRealtimeChannel = null;
    return;
  }

  const channelsToRemove: RealtimeChannel[] = [];
  if (activeRealtimeChannel) {
    channelsToRemove.push(activeRealtimeChannel);
    activeRealtimeChannel = null;
  }
  for (const ch of client.getChannels()) {
    const topic = String((ch as unknown as { topic?: string }).topic || '');
    if (topic.includes('household-') && !channelsToRemove.includes(ch)) {
      channelsToRemove.push(ch);
    }
  }

  await Promise.all(
    channelsToRemove.map((ch) => client.removeChannel(ch).catch(() => {}))
  );
}

export function subscribeHouseholdRealtime(
  householdId: string,
  onUpdate: () => void
): () => void {
  const cleanId = householdId?.trim();
  if (!cleanId) return () => {};
  const client = getSupabaseClient();
  if (!client) return () => {};

  // Remove any previous Realtime channel before creating the new subscription
  if (activeRealtimeChannel) {
    const staleChannel = activeRealtimeChannel;
    activeRealtimeChannel = null;
    void client.removeChannel(staleChannel).catch(() => {});
  }
  for (const ch of client.getChannels()) {
    const topic = String((ch as unknown as { topic?: string }).topic || '');
    if (topic.includes('household-')) {
      void client.removeChannel(ch).catch(() => {});
    }
  }

  activeRealtimeHouseholdId = cleanId;

  const handleHouseholdRowChange = (payload: {
    new?: Record<string, unknown>;
    old?: Record<string, unknown>;
  }) => {
    if (activeRealtimeHouseholdId !== cleanId) return;
    const eventRowId = payload.new?.id ?? payload.old?.id;
    if (eventRowId !== undefined && eventRowId !== null) {
      if (String(eventRowId) !== cleanId) return;
    }
    onUpdate();
  };

  const handleChildRowChange = (payload: {
    new?: Record<string, unknown>;
    old?: Record<string, unknown>;
  }) => {
    if (activeRealtimeHouseholdId !== cleanId) return;
    const eventHouseholdId =
      payload.new?.household_id ?? payload.old?.household_id;
    if (eventHouseholdId !== undefined && eventHouseholdId !== null) {
      if (String(eventHouseholdId) !== cleanId) return;
    }
    onUpdate();
  };

  const channel: RealtimeChannel = client
    .channel(`household-${cleanId}-${Date.now()}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'households',
        filter: `id=eq.${cleanId}`,
      },
      handleHouseholdRowChange
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'items',
        filter: `household_id=eq.${cleanId}`,
      },
      handleChildRowChange
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'purchase_history',
        filter: `household_id=eq.${cleanId}`,
      },
      handleChildRowChange
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'price_records',
        filter: `household_id=eq.${cleanId}`,
      },
      handleChildRowChange
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'ignored_items',
        filter: `household_id=eq.${cleanId}`,
      },
      handleChildRowChange
    )
    .subscribe();

  activeRealtimeChannel = channel;

  return () => {
    if (activeRealtimeHouseholdId === cleanId) {
      activeRealtimeHouseholdId = null;
    }
    if (activeRealtimeChannel === channel) {
      activeRealtimeChannel = null;
    }
    void client.removeChannel(channel).catch(() => {});
  };
}

// ============================================================================
// Super Admin Panel RPC & Multi-Household Management Helpers
// ============================================================================

function isMissingRpcError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = (err.code || '').toUpperCase();
  const msg = (err.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('function') && msg.includes('does not exist')
  );
}

function isAuthRpcError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = (err.code || '').toUpperCase();
  const msg = (err.message || '').toLowerCase();
  return (
    code === '42501' ||
    code === '28000' ||
    code === '28P01' ||
    msg.includes('unauthorized') ||
    msg.includes('forbidden') ||
    msg.includes('invalid admin') ||
    msg.includes('admin_secret') ||
    msg.includes('senha') ||
    msg.includes('inválid') ||
    msg.includes('invalida') ||
    msg.includes('incorret') ||
    msg.includes('negad') ||
    msg.includes('permission')
  );
}

async function fetchProfilesForHouseholds(
  client: SupabaseClient,
  householdIds: string[]
): Promise<Map<string, HouseholdMember[]>> {
  const byHousehold = new Map<string, HouseholdMember[]>();
  if (householdIds.length === 0) return byHousehold;

  const { data, error } = await client
    .from('profiles')
    .select('*')
    .in('household_id', householdIds);

  if (error || !Array.isArray(data)) {
    return byHousehold;
  }

  for (const row of data) {
    const rec = row as Record<string, unknown>;
    const hId = typeof rec.household_id === 'string' ? rec.household_id : '';
    if (!hId) continue;
    const mId = String(rec.id || rec.user_id || '');
    const mName = String(
      rec.name || rec.full_name || rec.display_name || rec.email || mId
    ).trim();
    if (!mId && !mName) continue;
    const list = byHousehold.get(hId) || [];
    list.push({
      id: mId || `profile:${mName.toLowerCase()}`,
      name: mName || mId,
      joinedAt: typeof rec.created_at === 'string' ? rec.created_at : null,
      role: typeof rec.role === 'string' ? rec.role : 'Perfil',
      source: 'profiles',
    });
    byHousehold.set(hId, list);
  }
  return byHousehold;
}

function mergeMembersLists(
  rowMembers: HouseholdMember[],
  profileMembers: HouseholdMember[]
): HouseholdMember[] {
  const merged = [...rowMembers];
  const seenIds = new Set(merged.map((m) => m.id));
  for (const pm of profileMembers) {
    if (!seenIds.has(pm.id)) {
      seenIds.add(pm.id);
      merged.push(pm);
    }
  }
  return merged;
}

async function fetchAdminHouseholdsFallback(
  client: SupabaseClient
): Promise<AdminHouseholdSummary[]> {
  let rows: Array<Record<string, unknown>> = [];

  const primary = await client
    .from('households')
    .select('id, invite_code, last_updated_at, last_updated_by, created_at, members')
    .order('last_updated_at', { ascending: false, nullsFirst: false });

  if (primary.error && isMissingColumnError(primary.error)) {
    const compat = await client
      .from('households')
      .select('id, invite_code, last_updated_at, last_updated_by, created_at')
      .order('last_updated_at', { ascending: false, nullsFirst: false });
    if (compat.error) {
      throw new Error(compat.error.message);
    }
    rows = (compat.data || []) as Array<Record<string, unknown>>;
  } else if (primary.error) {
    throw new Error(primary.error.message);
  } else {
    rows = (primary.data || []) as Array<Record<string, unknown>>;
  }

  const householdIds = rows
    .map((r) => String(r.id || ''))
    .filter((id) => id.length > 0);
  const profilesMap = await fetchProfilesForHouseholds(client, householdIds);

  const summaries = await Promise.all(
    rows.map(async (row) => {
      const id = String(row.id);
      const [itemsCountRes, historyCountRes] = await Promise.all([
        client
          .from('items')
          .select('id', { count: 'exact', head: true })
          .eq('household_id', id),
        client
          .from('purchase_history')
          .select('id', { count: 'exact', head: true })
          .eq('household_id', id),
      ]);

      const rowMembers = normalizeMembersList(row.members);
      const profileMembers = profilesMap.get(id) || [];

      return {
        id,
        inviteCode: String(row.invite_code || ''),
        lastUpdatedAt:
          typeof row.last_updated_at === 'string' ? row.last_updated_at : null,
        lastUpdatedBy:
          typeof row.last_updated_by === 'string' ? row.last_updated_by : null,
        createdAt: typeof row.created_at === 'string' ? row.created_at : null,
        itemsCount: itemsCountRes.count ?? 0,
        purchaseHistoryCount: historyCountRes.count ?? 0,
        members: mergeMembersLists(rowMembers, profileMembers),
      };
    })
  );

  return summaries;
}

function getConfiguredViteAdminSecret(): string | null {
  const raw = String(import.meta.env.VITE_ADMIN_SECRET || '').trim();
  if (!raw || raw === 'MY_ADMIN_SECRET') return null;
  return raw;
}

function isVerifiedByViteAdminSecret(secret: string): boolean {
  const configured = getConfiguredViteAdminSecret();
  return Boolean(configured && secret.trim() === configured);
}

export async function verifyAdminAndFetchHouseholds(
  adminSecret: string
): Promise<AdminHouseholdSummary[]> {
  const secret = adminSecret.trim();
  if (!secret) {
    throw new Error('Informe a senha mestra (admin_secret).');
  }

  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  const configuredViteSecret = getConfiguredViteAdminSecret();
  if (configuredViteSecret && secret !== configuredViteSecret) {
    throw new Error('Senha mestra incorreta.');
  }
  const clientEnvVerified =
    Boolean(configuredViteSecret) && secret === configuredViteSecret;

  // Optional server-side ADMIN_SECRET check (when configured in process.env)
  let serverVerified = false;
  try {
    const resp = await fetch('/api/admin/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminSecret: secret }),
    });
    const payload = (await resp.json().catch(() => null)) as {
      verified?: boolean;
      serverConfigured?: boolean;
      message?: string;
    } | null;

    if (payload?.serverConfigured) {
      if (!resp.ok || !payload.verified) {
        throw new Error(payload.message || 'Senha mestra incorreta.');
      }
      serverVerified = true;
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'Senha mestra incorreta.') {
      throw err;
    }
    // Static hosting without Node /api/admin/verify falls through to VITE_ADMIN_SECRET / Supabase RPC verification
  }

  // Primary: Supabase RPC admin_list_households
  const { data: rpcRows, error: rpcErr } = await client.rpc(
    'admin_list_households',
    { admin_secret: secret }
  );

  if (!rpcErr && Array.isArray(rpcRows)) {
    const ids = rpcRows
      .map((r: Record<string, unknown>) => String(r.id || ''))
      .filter((id: string) => id.length > 0);
    const profilesMap = await fetchProfilesForHouseholds(client, ids);

    return rpcRows.map((row: Record<string, unknown>) => {
      const id = String(row.id);
      const rowMembers = normalizeMembersList(row.members);
      const profileMembers = profilesMap.get(id) || [];
      return {
        id,
        inviteCode: String(row.invite_code || ''),
        lastUpdatedAt:
          typeof row.last_updated_at === 'string' ? row.last_updated_at : null,
        lastUpdatedBy:
          typeof row.last_updated_by === 'string' ? row.last_updated_by : null,
        createdAt: typeof row.created_at === 'string' ? row.created_at : null,
        itemsCount: Number(row.items_count ?? 0) || 0,
        purchaseHistoryCount: Number(row.purchase_history_count ?? 0) || 0,
        members: mergeMembersLists(rowMembers, profileMembers),
      };
    });
  }

  if (clientEnvVerified || serverVerified) {
    return fetchAdminHouseholdsFallback(client);
  }

  if (rpcErr && isAuthRpcError(rpcErr)) {
    throw new Error('Senha mestra incorreta.');
  }

  if (rpcErr && !isMissingRpcError(rpcErr)) {
    throw new Error(rpcErr.message);
  }

  // Fallback: verify admin_secret via admin_update_invite_code probe if neither env secret was configured
  const { error: probeErr } = await client.rpc('admin_update_invite_code', {
    target_household_id: '00000000-0000-0000-0000-000000000000',
    new_invite_code: '__VERIFY__',
    admin_secret: secret,
  });

  if (probeErr && isAuthRpcError(probeErr)) {
    throw new Error('Senha mestra incorreta.');
  }

  if (probeErr && isMissingRpcError(probeErr)) {
    throw new Error(
      'As funções RPC de administrador ainda não existem no Supabase e VITE_ADMIN_SECRET não está configurada. Configure VITE_ADMIN_SECRET ou execute o SQL de Super Admin antes de acessar.'
    );
  }

  return fetchAdminHouseholdsFallback(client);
}

export async function adminUpdateInviteCode(params: {
  targetHouseholdId: string;
  newInviteCode: string;
  adminSecret: string;
}): Promise<string> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  const secret = params.adminSecret.trim();
  const configuredViteSecret = getConfiguredViteAdminSecret();
  if (configuredViteSecret && secret !== configuredViteSecret) {
    throw new Error('Senha mestra incorreta.');
  }

  const normalized = normalizeInviteCode(params.newInviteCode);
  if (!normalized || normalized.length < 3) {
    throw new Error('Informe um novo código de casa válido.');
  }

  const { error } = await client.rpc('admin_update_invite_code', {
    target_household_id: params.targetHouseholdId,
    new_invite_code: normalized,
    admin_secret: secret,
  });

  if (error) {
    if (
      isVerifiedByViteAdminSecret(secret) &&
      (isMissingRpcError(error) || isAuthRpcError(error))
    ) {
      const { error: updateErr } = await client
        .from('households')
        .update({
          invite_code: normalized,
          last_updated_at: new Date().toISOString(),
        })
        .eq('id', params.targetHouseholdId);

      if (updateErr) {
        throw new Error(
          updateErr.message || 'Falha ao atualizar código da casa.'
        );
      }
      return normalized;
    }
    if (isAuthRpcError(error)) {
      throw new Error('Senha mestra incorreta.');
    }
    throw new Error(error.message || 'Falha ao atualizar código da casa.');
  }

  return normalized;
}

export async function adminResetHousehold(params: {
  targetHouseholdId: string;
  targetInviteCode?: string;
  adminSecret: string;
}): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  const secret = params.adminSecret.trim();
  const configuredViteSecret = getConfiguredViteAdminSecret();
  if (configuredViteSecret && secret !== configuredViteSecret) {
    throw new Error('Senha mestra incorreta.');
  }

  let effectiveInviteCode = params.targetInviteCode
    ? normalizeInviteCode(params.targetInviteCode)
    : '';
  if (!effectiveInviteCode) {
    const { data: row } = await client
      .from('households')
      .select('invite_code')
      .eq('id', params.targetHouseholdId)
      .maybeSingle();
    effectiveInviteCode = normalizeInviteCode(String(row?.invite_code || ''));
  }

  if (effectiveInviteCode === PROTECTED_ADMIN_HOUSEHOLD_CODE) {
    throw new Error(
      `A casa ${PROTECTED_ADMIN_HOUSEHOLD_CODE} é protegida e não pode ser resetada.`
    );
  }

  const { error } = await client.rpc('admin_reset_household', {
    target_household_id: params.targetHouseholdId,
    admin_secret: secret,
  });

  if (error) {
    if (
      isVerifiedByViteAdminSecret(secret) &&
      (isMissingRpcError(error) || isAuthRpcError(error))
    ) {
      await Promise.all([
        client
          .from('purchase_history')
          .delete()
          .eq('household_id', params.targetHouseholdId),
        client
          .from('price_records')
          .delete()
          .eq('household_id', params.targetHouseholdId),
        client
          .from('ignored_items')
          .delete()
          .eq('household_id', params.targetHouseholdId),
        client
          .from('items')
          .delete()
          .eq('household_id', params.targetHouseholdId),
      ]);

      const { error: resetUpdateErr } = await client
        .from('households')
        .update({
          extra_items: [],
          casual_expenses: [],
          fuel_records: [],
          vehicles: [],
          vehicle_maintenances: [],
          vehicle_documents: [],
          imported_receipt_keys: [],
          last_updated_at: new Date().toISOString(),
          last_updated_by: 'Super Admin',
        })
        .eq('id', params.targetHouseholdId);

      if (resetUpdateErr) {
        throw new Error(
          resetUpdateErr.message || 'Falha ao resetar os dados da casa.'
        );
      }
      return;
    }

    if (isAuthRpcError(error)) {
      throw new Error('Senha mestra incorreta.');
    }
    throw new Error(error.message || 'Falha ao resetar os dados da casa.');
  }
}

export async function adminDeleteHousehold(params: {
  targetHouseholdId: string;
  targetInviteCode: string;
  adminSecret: string;
}): Promise<void> {
  if (
    normalizeInviteCode(params.targetInviteCode) ===
    PROTECTED_ADMIN_HOUSEHOLD_CODE
  ) {
    throw new Error(
      `A casa ${PROTECTED_ADMIN_HOUSEHOLD_CODE} é protegida e não pode ser excluída.`
    );
  }

  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  const secret = params.adminSecret.trim();
  const configuredViteSecret = getConfiguredViteAdminSecret();
  if (configuredViteSecret && secret !== configuredViteSecret) {
    throw new Error('Senha mestra incorreta.');
  }

  const { error } = await client.rpc('admin_delete_household', {
    target_household_id: params.targetHouseholdId,
    admin_secret: secret,
  });

  if (error) {
    if (
      isVerifiedByViteAdminSecret(secret) &&
      (isMissingRpcError(error) || isAuthRpcError(error))
    ) {
      await Promise.all([
        client
          .from('purchase_history')
          .delete()
          .eq('household_id', params.targetHouseholdId),
        client
          .from('price_records')
          .delete()
          .eq('household_id', params.targetHouseholdId),
        client
          .from('ignored_items')
          .delete()
          .eq('household_id', params.targetHouseholdId),
        client
          .from('items')
          .delete()
          .eq('household_id', params.targetHouseholdId),
      ]);

      const { error: deleteErr } = await client
        .from('households')
        .delete()
        .eq('id', params.targetHouseholdId);

      if (deleteErr) {
        throw new Error(deleteErr.message || 'Falha ao excluir a casa.');
      }
      return;
    }

    if (isAuthRpcError(error)) {
      throw new Error('Senha mestra incorreta.');
    }
    throw new Error(error.message || 'Falha ao excluir a casa.');
  }
}

export async function adminRemoveHouseholdMember(params: {
  targetHouseholdId: string;
  member: HouseholdMember;
  adminSecret: string;
}): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  const { targetHouseholdId, member, adminSecret } = params;
  const secret = adminSecret.trim();
  const configuredViteSecret = getConfiguredViteAdminSecret();
  if (configuredViteSecret && secret !== configuredViteSecret) {
    throw new Error('Senha mestra incorreta.');
  }

  if (member.source === 'profiles') {
    const { error: profErr } = await client
      .from('profiles')
      .delete()
      .eq('household_id', targetHouseholdId)
      .eq('id', member.id);

    if (profErr) {
      throw new Error(
        profErr.message || 'Falha ao remover usuário da tabela profiles.'
      );
    }
    return;
  }

  const { error: rpcErr } = await client.rpc('admin_remove_household_member', {
    target_household_id: targetHouseholdId,
    target_member_id: member.id,
    admin_secret: secret,
  });

  if (!rpcErr) {
    return;
  }

  if (
    !isMissingRpcError(rpcErr) &&
    !(isVerifiedByViteAdminSecret(secret) && isAuthRpcError(rpcErr))
  ) {
    if (isAuthRpcError(rpcErr)) {
      throw new Error('Senha mestra incorreta.');
    }
    throw new Error(rpcErr.message || 'Falha ao remover membro da casa.');
  }

  // Fallback: direct update on households.members
  const { data, error: fetchErr } = await client
    .from('households')
    .select('members')
    .eq('id', targetHouseholdId)
    .single();

  if (fetchErr) {
    throw new Error(
      fetchErr.message || 'Não foi possível ler os membros desta casa.'
    );
  }

  const currentMembers = normalizeMembersList(data?.members);
  const nextMembers = currentMembers
    .filter(
      (m) =>
        m.id !== member.id &&
        m.name.toLowerCase() !== member.name.toLowerCase()
    )
    .map((m) => ({
      id: m.id,
      name: m.name,
      joinedAt: m.joinedAt ?? null,
      lastSeenAt: m.lastSeenAt ?? null,
      role: m.role ?? 'Membro',
    }));

  const { error: updateErr } = await client
    .from('households')
    .update({
      members: nextMembers,
      last_updated_at: new Date().toISOString(),
    })
    .eq('id', targetHouseholdId);

  if (updateErr) {
    throw new Error(
      updateErr.message || 'Falha ao atualizar lista de membros no Supabase.'
    );
  }
}

export async function adminCreateHousehold(params: {
  adminSecret: string;
  inviteCode?: string;
}): Promise<{ id: string; inviteCode: string }> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase não configurado neste ambiente.');
  }

  const secret = params.adminSecret.trim();
  const configuredViteSecret = getConfiguredViteAdminSecret();
  if (configuredViteSecret && secret !== configuredViteSecret) {
    throw new Error('Senha mestra incorreta.');
  }

  let authorized = Boolean(configuredViteSecret) && secret === configuredViteSecret;
  if (!authorized) {
    try {
      const resp = await fetch('/api/admin/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminSecret: secret }),
      });
      const payload = (await resp.json().catch(() => null)) as {
        verified?: boolean;
        serverConfigured?: boolean;
      } | null;
      if (payload?.serverConfigured) {
        if (!resp.ok || !payload.verified) {
          throw new Error('Senha mestra incorreta.');
        }
        authorized = true;
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'Senha mestra incorreta.') {
        throw err;
      }
    }
  }

  if (!authorized) {
    const { error: probeErr } = await client.rpc('admin_update_invite_code', {
      target_household_id: '00000000-0000-0000-0000-000000000000',
      new_invite_code: '__VERIFY__',
      admin_secret: secret,
    });
    if (probeErr && isAuthRpcError(probeErr)) {
      throw new Error('Senha mestra incorreta.');
    }
    if (probeErr && isMissingRpcError(probeErr)) {
      throw new Error(
        'Autenticação de Super Admin não configurada no servidor/Supabase.'
      );
    }
  }

  const code = params.inviteCode?.trim()
    ? normalizeInviteCode(params.inviteCode)
    : generateInviteCode();

  if (!code || code.length < 3) {
    throw new Error('Informe um código de casa válido.');
  }

  const { data: existing } = await client
    .from('households')
    .select('id')
    .eq('invite_code', code)
    .maybeSingle();

  if (existing?.id) {
    throw new Error(`O código ${code} já está em uso. Gere outro código.`);
  }

  const nowISO = new Date().toISOString();
  const fullPayload = {
    invite_code: code,
    access_pin: DEFAULT_INITIAL_PIN,
    last_updated_by: 'Super Admin',
    last_updated_at: nowISO,
    extra_items: [],
    casual_expenses: [],
    fuel_records: [],
    fuel_reference_prices: {},
    vehicles: [],
    vehicle_maintenances: [],
    vehicle_documents: [],
    categories: [],
    imported_receipt_keys: [],
    members: [],
  };

  let created: { id: string } | null = null;
  let createErr: { code?: string; message?: string } | null = null;

  const firstAttempt = await client
    .from('households')
    .insert(fullPayload)
    .select('id')
    .single();
  created = firstAttempt.data;
  createErr = firstAttempt.error;

  if (createErr && isMissingColumnError(createErr)) {
    const fallbackAttempt = await client
      .from('households')
      .insert({
        invite_code: code,
        access_pin: DEFAULT_INITIAL_PIN,
        last_updated_by: 'Super Admin',
        last_updated_at: nowISO,
        extra_items: [],
        casual_expenses: [],
      })
      .select('id')
      .single();
    created = fallbackAttempt.data;
    createErr = fallbackAttempt.error;
  }

  if (createErr || !created?.id) {
    throw new Error(
      createErr?.message || 'Não foi possível criar a nova casa no Supabase.'
    );
  }

  return {
    id: String(created.id),
    inviteCode: code,
  };
}
