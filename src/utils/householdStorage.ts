import {
  CasualExpense,
  ExtraShoppingItem,
  FuelRecord,
  FuelReferencePrices,
  HouseholdSyncState,
  IgnoredItem,
  ImportedReceiptEntry,
  LinkedHousehold,
  PantryItem,
  PriceRecord,
  Vehicle,
  VehicleDocument,
  VehicleMaintenance,
} from '../types';
import {
  clearHouseholdSessionCredentials,
  normalizeInviteCode,
  sanitizePinInput,
} from '../services/syncService';

export const LEGACY_UNSCOPED_STORAGE_KEYS = [
  'repoe-ai:state:v1',
  'despensa-viva:state:v1',
  'repoe_finances',
  'repoe-ai:finances',
  'finances',
  'transactions',
  'expenses',
  'repoe_avulsos',
  'repoe-ai:avulsos',
  'avulsos',
  'repoe_casual_expenses',
  'casual_expenses',
  'one_off_expenses',
  'repoe_one_off_expenses',
  'extra_items',
  'repoe_fuel',
  'repoe_vehicles',
  'repoe_maintenances',
  'repoe_documents',
] as const;

export const ACTIVE_HOUSEHOLD_ID_KEY = 'repoe_active_household_id';
export const LOCAL_MODE_OPT_IN_KEY = 'repoe_local_mode_opt_in';
export const LINKED_HOUSEHOLDS_KEY = 'repoe_linked_households';

const SCOPED_PREFIXES = [
  'repoe_vehicles_',
  'repoe_fuel_',
  'repoe_maintenances_',
  'repoe_documents_',
  'repoe_finances_',
  'repoe_avulsos_',
  'repoe_state_',
  'repoe_house_pin_',
] as const;

export function getScopedStorageKeys(householdId: string) {
  const scope = householdId.trim();
  return {
    vehicles: `repoe_vehicles_${scope}`,
    fuel: `repoe_fuel_${scope}`,
    maintenances: `repoe_maintenances_${scope}`,
    documents: `repoe_documents_${scope}`,
    finances: `repoe_finances_${scope}`,
    avulsos: `repoe_avulsos_${scope}`,
    generalState: `repoe_state_${scope}`,
    pin: `repoe_house_pin_${scope}`,
  };
}

export function readLinkedHouseholds(): LinkedHousehold[] {
  try {
    const raw = localStorage.getItem(LINKED_HOUSEHOLDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const normalized: LinkedHousehold[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const id =
        typeof (entry as { id?: unknown }).id === 'string'
          ? (entry as { id: string }).id.trim()
          : '';
      const rawCode =
        typeof (entry as { invite_code?: unknown }).invite_code === 'string'
          ? (entry as { invite_code: string }).invite_code
          : '';
      const invite_code = normalizeInviteCode(rawCode);
      if (!id || !invite_code || seen.has(id)) continue;
      seen.add(id);
      const rawLabel =
        typeof (entry as { label?: unknown }).label === 'string'
          ? (entry as { label: string }).label.trim()
          : '';
      normalized.push({
        id,
        invite_code,
        label: rawLabel || invite_code,
      });
    }
    return normalized;
  } catch {
    return [];
  }
}

export function saveLinkedHouseholds(list: LinkedHousehold[]): LinkedHousehold[] {
  const seen = new Set<string>();
  const clean: LinkedHousehold[] = [];
  for (const item of list) {
    const id = (item.id || '').trim();
    const invite_code = normalizeInviteCode(item.invite_code || '');
    if (!id || !invite_code || seen.has(id)) continue;
    seen.add(id);
    const label = (item.label || '').trim() || invite_code;
    clean.push({ id, invite_code, label });
  }
  try {
    localStorage.setItem(LINKED_HOUSEHOLDS_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

export function upsertLinkedHousehold(entry: {
  id: string;
  invite_code: string;
  label?: string;
}): LinkedHousehold[] {
  const id = entry.id.trim();
  const invite_code = normalizeInviteCode(entry.invite_code);
  if (!id || !invite_code) return readLinkedHouseholds();
  const existing = readLinkedHouseholds();
  const prev = existing.find((h) => h.id === id);
  const nextLabel = (entry.label ?? '').trim() || prev?.label || invite_code;
  const updated: LinkedHousehold = {
    id,
    invite_code,
    label: nextLabel,
  };
  const filtered = existing.filter((h) => h.id !== id);
  return saveLinkedHouseholds([updated, ...filtered]);
}

export function renameLinkedHousehold(
  householdId: string,
  newLabel: string
): LinkedHousehold[] {
  const id = householdId.trim();
  if (!id) return readLinkedHouseholds();
  const existing = readLinkedHouseholds();
  const next = existing.map((h) =>
    h.id === id
      ? {
          ...h,
          label: newLabel.trim() || h.invite_code,
        }
      : h
  );
  return saveLinkedHouseholds(next);
}

export function removeLinkedHousehold(householdId: string): LinkedHousehold[] {
  const id = householdId.trim();
  const existing = readLinkedHouseholds();
  return saveLinkedHouseholds(existing.filter((h) => h.id !== id));
}

export function sanitizeLinkedHouseholdsForSession(params: {
  supabaseEnabled: boolean;
  localModeOptIn: boolean;
  activeHouseholdId: string | null;
  activePin: string | null;
}): LinkedHousehold[] {
  const existing = readLinkedHouseholds();
  const kept: LinkedHousehold[] = [];

  for (const h of existing) {
    const isLocalEntry = h.id.startsWith('local-');
    if (params.supabaseEnabled) {
      if (isLocalEntry) {
        if (params.localModeOptIn) {
          kept.push(h);
        } else {
          removeHousePin(h.id);
          removeHouseholdScopedStorage(h.id);
        }
        continue;
      }

      const savedPin = readHousePin(h.id);
      const matchesActive = Boolean(
        params.activeHouseholdId &&
          params.activeHouseholdId === h.id &&
          params.activePin
      );
      if (savedPin || matchesActive) {
        if (!savedPin && matchesActive && params.activePin) {
          saveHousePin(h.id, params.activePin);
        }
        kept.push(h);
      } else {
        removeHousePin(h.id);
        removeHouseholdScopedStorage(h.id);
      }
    } else {
      kept.push(h);
    }
  }

  return saveLinkedHouseholds(kept);
}

export function saveHousePin(householdId: string, pin: string): void {
  const scope = householdId.trim();
  const cleanPin = sanitizePinInput(pin);
  if (!scope || !cleanPin) return;
  try {
    localStorage.setItem(getScopedStorageKeys(scope).pin, cleanPin);
  } catch {
    // Ignore storage errors
  }
}

export function readHousePin(householdId: string): string | null {
  const scope = householdId.trim();
  if (!scope) return null;
  try {
    const raw = localStorage.getItem(getScopedStorageKeys(scope).pin);
    const clean = raw ? sanitizePinInput(raw) : '';
    return clean || null;
  } catch {
    return null;
  }
}

export function removeHousePin(householdId: string): void {
  const scope = householdId.trim();
  if (!scope) return;
  try {
    localStorage.removeItem(getScopedStorageKeys(scope).pin);
  } catch {
    // Ignore storage errors
  }
}

export function removeHouseholdScopedStorage(householdId: string): void {
  const scope = householdId.trim();
  if (!scope) return;
  const keys = getScopedStorageKeys(scope);
  try {
    Object.values(keys).forEach((k) => {
      localStorage.removeItem(k);
    });
  } catch {
    // Ignore storage errors
  }
}

export function readActiveHouseholdId(): string | null {
  try {
    const val = localStorage.getItem(ACTIVE_HOUSEHOLD_ID_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function saveActiveHouseholdId(householdId: string | null): void {
  try {
    if (householdId && householdId.trim()) {
      localStorage.setItem(ACTIVE_HOUSEHOLD_ID_KEY, householdId.trim());
    } else {
      localStorage.removeItem(ACTIVE_HOUSEHOLD_ID_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function isLocalModeOptedIn(): boolean {
  try {
    return localStorage.getItem(LOCAL_MODE_OPT_IN_KEY) === '1';
  } catch {
    return false;
  }
}

export function setLocalModeOptIn(optedIn: boolean): void {
  try {
    if (optedIn) {
      localStorage.setItem(LOCAL_MODE_OPT_IN_KEY, '1');
    } else {
      localStorage.removeItem(LOCAL_MODE_OPT_IN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export interface HouseholdScopedPayload {
  items: PantryItem[];
  extraItems: ExtraShoppingItem[];
  priceRecords: PriceRecord[];
  ignoredItems: IgnoredItem[];
  casualExpenses: CasualExpense[];
  fuelRecords: FuelRecord[];
  fuelReferencePrices: FuelReferencePrices;
  vehicles: Vehicle[];
  vehicleMaintenances: VehicleMaintenance[];
  vehicleDocuments: VehicleDocument[];
  categories: string[];
  importedReceiptKeys: ImportedReceiptEntry[];
  checkedPantryIds: string[];
  pantryQuantities: Record<string, number>;
  sync: HouseholdSyncState;
}

export function removeLegacyUnscopedStorage(): void {
  try {
    for (const key of LEGACY_UNSCOPED_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearActiveHouseholdSessionOnly(): void {
  removeLegacyUnscopedStorage();
  try {
    localStorage.removeItem(ACTIVE_HOUSEHOLD_ID_KEY);
    localStorage.removeItem(LOCAL_MODE_OPT_IN_KEY);
  } catch {
    // Ignore storage errors
  }
  clearHouseholdSessionCredentials();
}

export function clearAllHouseholdScopedStorage(): void {
  removeLegacyUnscopedStorage();
  try {
    localStorage.removeItem(ACTIVE_HOUSEHOLD_ID_KEY);
    localStorage.removeItem(LOCAL_MODE_OPT_IN_KEY);
    localStorage.removeItem(LINKED_HOUSEHOLDS_KEY);

    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (SCOPED_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
  clearHouseholdSessionCredentials();
}

export function persistHouseholdScopedStorage(
  householdScopeId: string,
  state: HouseholdScopedPayload
): void {
  const scope = householdScopeId.trim();
  if (!scope) return;

  removeLegacyUnscopedStorage();
  const keys = getScopedStorageKeys(scope);

  try {
    localStorage.setItem(
      keys.vehicles,
      JSON.stringify({
        vehicles: state.vehicles,
        fuelReferencePrices: state.fuelReferencePrices,
      })
    );
    localStorage.setItem(keys.fuel, JSON.stringify(state.fuelRecords));
    localStorage.setItem(
      keys.maintenances,
      JSON.stringify(state.vehicleMaintenances)
    );
    localStorage.setItem(
      keys.documents,
      JSON.stringify(state.vehicleDocuments)
    );
    localStorage.setItem(
      keys.finances,
      JSON.stringify({
        priceRecords: state.priceRecords,
      })
    );
    localStorage.setItem(
      keys.avulsos,
      JSON.stringify({
        casualExpenses: state.casualExpenses,
        extraItems: state.extraItems,
      })
    );
    localStorage.setItem(
      keys.generalState,
      JSON.stringify({
        items: state.items,
        ignoredItems: state.ignoredItems,
        categories: state.categories,
        importedReceiptKeys: state.importedReceiptKeys,
        checkedPantryIds: state.checkedPantryIds,
        pantryQuantities: state.pantryQuantities,
        sync: state.sync,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function safeParseJSON<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function loadHouseholdScopedStorage(
  householdScopeId: string
): Partial<HouseholdScopedPayload> | null {
  const scope = householdScopeId.trim();
  if (!scope) return null;

  const keys = getScopedStorageKeys(scope);
  try {
    const vehiclesSlice = safeParseJSON<{
      vehicles?: Vehicle[];
      fuelReferencePrices?: FuelReferencePrices;
    }>(localStorage.getItem(keys.vehicles));
    const fuelSlice = safeParseJSON<FuelRecord[]>(
      localStorage.getItem(keys.fuel)
    );
    const maintenancesSlice = safeParseJSON<VehicleMaintenance[]>(
      localStorage.getItem(keys.maintenances)
    );
    const documentsSlice = safeParseJSON<VehicleDocument[]>(
      localStorage.getItem(keys.documents)
    );
    const financesSlice = safeParseJSON<{
      priceRecords?: PriceRecord[];
    }>(localStorage.getItem(keys.finances));
    const avulsosSlice = safeParseJSON<{
      casualExpenses?: CasualExpense[];
      extraItems?: ExtraShoppingItem[];
    }>(localStorage.getItem(keys.avulsos));
    const generalSlice = safeParseJSON<{
      items?: PantryItem[];
      ignoredItems?: IgnoredItem[];
      categories?: string[];
      importedReceiptKeys?: ImportedReceiptEntry[];
      checkedPantryIds?: string[];
      pantryQuantities?: Record<string, number>;
      sync?: HouseholdSyncState;
    }>(localStorage.getItem(keys.generalState));

    if (
      !vehiclesSlice &&
      !fuelSlice &&
      !maintenancesSlice &&
      !documentsSlice &&
      !financesSlice &&
      !avulsosSlice &&
      !generalSlice
    ) {
      return null;
    }

    return {
      items: Array.isArray(generalSlice?.items) ? generalSlice.items : [],
      ignoredItems: Array.isArray(generalSlice?.ignoredItems)
        ? generalSlice.ignoredItems
        : [],
      categories: Array.isArray(generalSlice?.categories)
        ? generalSlice.categories
        : [],
      importedReceiptKeys: Array.isArray(generalSlice?.importedReceiptKeys)
        ? generalSlice.importedReceiptKeys
        : [],
      checkedPantryIds: Array.isArray(generalSlice?.checkedPantryIds)
        ? generalSlice.checkedPantryIds
        : [],
      pantryQuantities:
        generalSlice?.pantryQuantities &&
        typeof generalSlice.pantryQuantities === 'object'
          ? generalSlice.pantryQuantities
          : {},
      sync: generalSlice?.sync,
      vehicles: Array.isArray(vehiclesSlice?.vehicles)
        ? vehiclesSlice.vehicles
        : [],
      fuelReferencePrices:
        vehiclesSlice?.fuelReferencePrices &&
        typeof vehiclesSlice.fuelReferencePrices === 'object'
          ? vehiclesSlice.fuelReferencePrices
          : {},
      fuelRecords: Array.isArray(fuelSlice) ? fuelSlice : [],
      vehicleMaintenances: Array.isArray(maintenancesSlice)
        ? maintenancesSlice
        : [],
      vehicleDocuments: Array.isArray(documentsSlice) ? documentsSlice : [],
      casualExpenses: Array.isArray(avulsosSlice?.casualExpenses)
        ? avulsosSlice.casualExpenses
        : [],
      extraItems: Array.isArray(avulsosSlice?.extraItems)
        ? avulsosSlice.extraItems
        : [],
      priceRecords: Array.isArray(financesSlice?.priceRecords)
        ? financesSlice.priceRecords
        : [],
    };
  } catch {
    return null;
  }
}
