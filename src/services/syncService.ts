import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  CasualExpense,
  Category,
  ExtraShoppingItem,
  FuelRecord,
  FuelReferencePrices,
  HistoryRecord,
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

export function sanitizePinInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export function isValidPin(raw: string): boolean {
  return /^\d{4,6}$/.test(raw.trim());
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
create policy "Allow ignored access" on public.ignored_items for all using (true) with check (true);`;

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
  householdId: string
): Promise<VerifyHouseholdAccessResult> {
  const client = getSupabaseClient();
  if (!client) {
    return { status: 'network_error', error: 'Supabase não configurado.' };
  }

  const { data, error } = await client
    .from('households')
    .select('id, invite_code, access_pin')
    .eq('id', householdId)
    .maybeSingle();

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

export async function fetchHouseholdSnapshot(
  householdId: string
): Promise<RemoteSnapshot | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data: household, error: hErr } = await client
    .from('households')
    .select('*')
    .eq('id', householdId)
    .single();

  if (hErr || !household) {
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

  const historyByItem = new Map<string, HistoryRecord[]>();
  for (const row of historyRes.data || []) {
    const list = historyByItem.get(row.item_id) || [];
    list.push({
      id: String(row.id),
      date: String(row.event_date),
      quantity: Number(row.quantity) || 0,
      type: row.event_type === 'finished' ? 'finished' : 'purchase',
    });
    historyByItem.set(row.item_id, list);
  }

  const items: PantryItem[] = (itemsRes.data || []).map((row) => ({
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

  const priceRecords: PriceRecord[] = (pricesRes.data || []).map((row) => ({
    id: String(row.id),
    itemId: String(row.item_id),
    marketName: String(row.market_name),
    unitPrice: Number(row.unit_price) || 0,
    quantity: Number(row.quantity) || 1,
    date: String(row.recorded_date),
  }));

  const ignoredItems: IgnoredItem[] = (ignoredRes.data || []).map((row) => ({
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
  const client = getSupabaseClient();
  if (!client) {
    return null;
  }

  const code = normalizeInviteCode(params.inviteCode);
  const pin = sanitizePinInput(params.accessPin);

  if (!code) {
    throw new Error('Informe o código da casa.');
  }
  if (!isValidPin(pin)) {
    throw new Error('Informe um PIN numérico de 4 a 6 dígitos.');
  }

  const { data: existing, error: findErr } = await client
    .from('households')
    .select('id, access_pin')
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
        'Casa não encontrada com este código. Confira o código ou gere um novo código de casa.'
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

    if (!pinsMatch(storedPin, pin)) {
      throw new Error(
        'PIN incorreto para esta casa. Confira o PIN com quem compartilhou o convite.'
      );
    }

    const snapshot = await fetchHouseholdSnapshot(String(existing.id));
    if (!snapshot) {
      throw new Error('Falha ao carregar os dados da casa.');
    }
    return snapshot;
  }

  // mode === 'create'
  if (existing?.id) {
    throw new Error(
      'Este código de casa já está em uso. Clique em "Gerar outro" para criar um código único.'
    );
  }

  const nowISO = new Date().toISOString();
  const fullInsertPayload = {
    invite_code: code,
    access_pin: pin,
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
        access_pin: pin,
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

  // 2. Upsert pantry items and history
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

    const { error: itemsErr } = await client
      .from('items')
      .upsert(itemRows, { onConflict: 'id' });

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
        const { error: compatErr } = await client
          .from('items')
          .upsert(compatItemRows, { onConflict: 'id' });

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
      const { error: histErr } = await client
        .from('purchase_history')
        .upsert(historyRows, { onConflict: 'id' });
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

    const { error: priceErr } = await client
      .from('price_records')
      .upsert(priceRows, { onConflict: 'id' });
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

    const { error: ignErr } = await client
      .from('ignored_items')
      .upsert(ignoredRows, { onConflict: 'id' });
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

export function subscribeHouseholdRealtime(
  householdId: string,
  onUpdate: () => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channel: RealtimeChannel = client
    .channel(`household-${householdId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'households',
        filter: `id=eq.${householdId}`,
      },
      onUpdate
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'items',
        filter: `household_id=eq.${householdId}`,
      },
      onUpdate
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'purchase_history',
        filter: `household_id=eq.${householdId}`,
      },
      onUpdate
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'price_records',
        filter: `household_id=eq.${householdId}`,
      },
      onUpdate
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'ignored_items',
        filter: `household_id=eq.${householdId}`,
      },
      onUpdate
    )
    .subscribe();

  return () => {
    client.removeChannel(channel);
  };
}
