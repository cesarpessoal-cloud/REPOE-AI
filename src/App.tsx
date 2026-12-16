import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchiveRestore,
  Car,
  Check,
  ChevronDown,
  Cloud,
  Crown,
  HardDrive,
  Home,
  KeyRound,
  LayoutGrid,
  LogIn,
  Package,
  Plus,
  ShoppingCart,
  Undo2,
  Users,
  Wallet,
} from 'lucide-react';
import {
  AppTab,
  BackupPayload,
  CasualExpense,
  Category,
  ExtraShoppingItem,
  FuelRecord,
  FuelReferencePrices,
  FuelType,
  HouseholdSyncState,
  IgnoredItem,
  ImportedReceiptEntry,
  LinkedHousehold,
  MaintenanceType,
  NfceReceiptDraft,
  PantryItem,
  PriceRecord,
  Unit,
  Vehicle,
  VehicleDocument,
  VehicleMaintenance,
} from './types';
import {
  canonicalizeCategory,
  inferCategoryFromName,
  mergeAvailableCategories,
} from './utils/categories';
import { getTodayISO } from './utils/dates';
import { calculateForecast } from './utils/forecast';
import {
  findDuplicateReceipt,
  inferFuelTypeFromName,
  isFuelProductLine,
  isFuelReceiptDraft,
  isVehicleServiceReceiptDraft,
  normalizeProductName,
  resolveReceiptIdentity,
} from './utils/nfce';
import {
  createSeedItems,
  createSeedPriceRecords,
  createUniqueHouseholdSeedBundle,
} from './data/seedData';
import {
  authenticateHouseholdForConnect,
  clearAllHouseholdRealtimeChannels,
  clearHouseholdSessionCredentials,
  completeHouseholdConnectAndFetchSnapshot,
  DEFAULT_INITIAL_PIN,
  deleteRemoteIgnoredItem,
  deleteRemoteItem,
  deleteRemotePriceRecord,
  deleteRemotePurchaseHistoryRecord,
  fetchHouseholdSnapshot,
  isDefaultInitialPin,
  isSupabaseConfigured,
  isValidPersonalFourDigitPin,
  isValidPin,
  normalizeInviteCode,
  pinsMatch,
  pushFullStateToSupabase,
  readSavedHouseholdCredentials,
  sanitizePinInput,
  saveHouseholdSessionCredentials,
  subscribeHouseholdRealtime,
  updateHouseholdPin,
  verifyHouseholdAccess,
} from './services/syncService';
import { DashboardView } from './views/DashboardView';
import { ShoppingListView } from './views/ShoppingListView';
import { PantryView } from './views/PantryView';
import { FuelView } from './views/FuelView';
import { MetricsView } from './views/MetricsView';
import { RestockModal } from './components/RestockModal';
import { ItemFormModal, ItemFormValues } from './components/ItemFormModal';
import { ItemDetailModal } from './components/ItemDetailModal';
import { BackupModal } from './components/BackupModal';
import { ForcePinChangeModal } from './components/ForcePinChangeModal';
import { HouseholdLoginScreen } from './components/HouseholdLoginScreen';
import { HouseholdSyncModal } from './components/HouseholdSyncModal';
import { NfceScannerModal } from './components/NfceScannerModal';
import {
  PremiumBillingCycle,
  PremiumPlanModal,
  PremiumTriggerReason,
} from './components/PremiumPlanModal';
import { useSubscription } from './hooks/useSubscription';
import { AdminMutationEvent, SuperAdminModal } from './components/SuperAdminModal';
import { SupportContactSection } from './components/SupportContactSection';
import {
  OfflineBanner,
  PWAInstallBanner,
  PWAInstallHeaderButton,
} from './components/PWAInstallPrompt';
import {
  getNotificationStatus,
  NotificationStatus,
  notifyUrgentPantryItems,
  requestPantryNotificationPermission,
} from './utils/pantryNotifications';
import {
  collectUrgentVehicleAlerts,
  getLatestVehicleOdometer,
  inferMaintenanceTypeFromText,
  matchVehicleFromHints,
  suggestNextMaintenanceDue,
} from './utils/vehicles';

import {
  clearActiveHouseholdSessionOnly,
  clearAllHouseholdScopedStorage,
  isLocalModeOptedIn,
  loadHouseholdScopedStorage,
  persistHouseholdScopedStorage,
  readActiveHouseholdId,
  readHousePin,
  readLinkedHouseholds,
  removeHousePin,
  removeHouseholdScopedStorage,
  removeLegacyUnscopedStorage,
  removeLinkedHousehold,
  renameLinkedHousehold,
  saveActiveHouseholdId,
  saveHousePin,
  sanitizeLinkedHouseholdsForSession,
  setLocalModeOptIn,
  upsertLinkedHousehold,
} from './utils/householdStorage';

interface StoredState {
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

interface ToastState {
  id: number;
  message: string;
  undoSnapshot?: StoredState;
}

function buildCleanEmptyState(
  memberName: string,
  syncOverrides?: Partial<HouseholdSyncState>
): StoredState {
  return {
    items: [],
    extraItems: [],
    priceRecords: [],
    ignoredItems: [],
    casualExpenses: [],
    fuelRecords: [],
    fuelReferencePrices: {},
    vehicles: [],
    vehicleMaintenances: [],
    vehicleDocuments: [],
    categories: mergeAvailableCategories([]),
    importedReceiptKeys: [],
    checkedPantryIds: [],
    pantryQuantities: {},
    sync: {
      inviteCode: null,
      householdId: null,
      accessPin: null,
      memberName: memberName.trim() || 'Você',
      lastUpdatedBy: null,
      lastUpdatedAt: null,
      ...syncOverrides,
    },
  };
}

function hydrateScopedStorageState(
  parsed: Partial<StoredState>,
  todayISO: string,
  syncOverrides?: Partial<HouseholdSyncState>
): StoredState {
  const defaultSync: HouseholdSyncState = {
    inviteCode: null,
    householdId: null,
    accessPin: null,
    memberName: 'Você',
    lastUpdatedBy: null,
    lastUpdatedAt: null,
  };

  const resolvedPrices = Array.isArray(parsed.priceRecords)
    ? parsed.priceRecords
    : [];
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];

  const hydratedItems = rawItems.map((item) => {
    if (
      item.referencePrice !== undefined ||
      item.lastPaidPrice !== undefined
    ) {
      return item;
    }
    const recs = resolvedPrices
      .filter((r) => r.itemId === item.id && r.unitPrice > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (recs.length === 0) return item;
    const minPrice = Math.min(...recs.map((r) => r.unitPrice));
    const latestPrice = recs[recs.length - 1].unitPrice;
    return {
      ...item,
      referencePrice: minPrice,
      lastPaidPrice: latestPrice,
    };
  });

  const parsedExtras = Array.isArray(parsed.extraItems)
    ? parsed.extraItems
    : [];
  const parsedIgnored = Array.isArray(parsed.ignoredItems)
    ? parsed.ignoredItems
    : [];
  const parsedCasual = Array.isArray(parsed.casualExpenses)
    ? parsed.casualExpenses
    : [];
  const rawSync =
    parsed.sync && typeof parsed.sync === 'object'
      ? { ...defaultSync, ...parsed.sync }
      : defaultSync;

  void todayISO;

  return {
    items: hydratedItems,
    extraItems: parsedExtras,
    priceRecords: resolvedPrices,
    ignoredItems: parsedIgnored,
    casualExpenses: parsedCasual,
    fuelRecords: Array.isArray(parsed.fuelRecords) ? parsed.fuelRecords : [],
    fuelReferencePrices:
      parsed.fuelReferencePrices &&
      typeof parsed.fuelReferencePrices === 'object'
        ? parsed.fuelReferencePrices
        : {},
    vehicles: Array.isArray(parsed.vehicles) ? parsed.vehicles : [],
    vehicleMaintenances: Array.isArray(parsed.vehicleMaintenances)
      ? parsed.vehicleMaintenances
      : [],
    vehicleDocuments: Array.isArray(parsed.vehicleDocuments)
      ? parsed.vehicleDocuments
      : [],
    categories: mergeAvailableCategories(
      Array.isArray(parsed.categories) ? parsed.categories : [],
      hydratedItems.map((i) => i.category),
      parsedExtras.map((e) => e.category),
      parsedCasual.map((c) => c.category),
      parsedIgnored.map((ig) => ig.category)
    ),
    importedReceiptKeys: Array.isArray(parsed.importedReceiptKeys)
      ? parsed.importedReceiptKeys
      : [],
    checkedPantryIds: Array.isArray(parsed.checkedPantryIds)
      ? parsed.checkedPantryIds
      : [],
    pantryQuantities:
      parsed.pantryQuantities && typeof parsed.pantryQuantities === 'object'
        ? parsed.pantryQuantities
        : {},
    sync: {
      ...rawSync,
      ...syncOverrides,
    },
  };
}

function loadInitialState(): StoredState {
  const todayISO = getTodayISO();
  const supabaseEnabled = isSupabaseConfigured();
  const savedCreds = readSavedHouseholdCredentials();
  const activeHouseholdId = readActiveHouseholdId();

  if (supabaseEnabled) {
    const validatedLinks = sanitizeLinkedHouseholdsForSession({
      supabaseEnabled: true,
      localModeOptIn: isLocalModeOptedIn(),
      activeHouseholdId,
      activePin: savedCreds.pin,
    });

    const activeLink =
      activeHouseholdId && savedCreds.code && savedCreds.pin
        ? validatedLinks.find(
            (h) =>
              h.id === activeHouseholdId &&
              h.invite_code === savedCreds.code &&
              !h.id.startsWith('local-')
          )
        : undefined;

    // On a fresh Supabase session, ALWAYS start with clean empty in-memory arrays
    // until Supabase validates the household ID + invite_code + PIN and fetches that household's rows.
    if (activeLink && savedCreds.code && savedCreds.pin) {
      return buildCleanEmptyState('Você', {
        householdId: activeLink.id,
        inviteCode: savedCreds.code,
        accessPin: savedCreds.pin,
      });
    }

    if (isLocalModeOptedIn()) {
      const localScope = savedCreds.code ? `local-${savedCreds.code}` : 'local';
      const localScoped = loadHouseholdScopedStorage(localScope);
      if (localScoped) {
        return hydrateScopedStorageState(localScoped, todayISO, {
          householdId: null,
          inviteCode: savedCreds.code,
          accessPin: savedCreds.pin,
        });
      }
      const seedItems = createSeedItems(todayISO);
      return {
        items: seedItems,
        extraItems: [],
        priceRecords: createSeedPriceRecords(todayISO),
        ignoredItems: [],
        casualExpenses: [],
        fuelRecords: [],
        fuelReferencePrices: {},
        vehicles: [],
        vehicleMaintenances: [],
        vehicleDocuments: [],
        categories: mergeAvailableCategories(seedItems.map((i) => i.category)),
        importedReceiptKeys: [],
        checkedPantryIds: [],
        pantryQuantities: {},
        sync: {
          inviteCode: savedCreds.code,
          householdId: null,
          accessPin: savedCreds.pin,
          memberName: 'Você',
          lastUpdatedBy: null,
          lastUpdatedAt: null,
        },
      };
    }

    // No valid active Supabase household session and local mode not chosen:
    // clear active session & unscoped legacy keys while preserving linked houses for multi-house switcher.
    clearActiveHouseholdSessionOnly();
    return buildCleanEmptyState('Você');
  }

  // Offline mode (Supabase env not configured): strictly use 'local' scoped storage
  const localScoped = loadHouseholdScopedStorage('local');
  if (localScoped) {
    return hydrateScopedStorageState(localScoped, todayISO, {
      householdId: null,
      inviteCode: savedCreds.code,
      accessPin: savedCreds.pin,
    });
  }

  const seedItems = createSeedItems(todayISO);
  return {
    items: seedItems,
    extraItems: [],
    priceRecords: createSeedPriceRecords(todayISO),
    ignoredItems: [],
    casualExpenses: [],
    fuelRecords: [],
    fuelReferencePrices: {},
    vehicles: [],
    vehicleMaintenances: [],
    vehicleDocuments: [],
    categories: mergeAvailableCategories(seedItems.map((i) => i.category)),
    importedReceiptKeys: [],
    checkedPantryIds: [],
    pantryQuantities: {},
    sync: {
      inviteCode: savedCreds.code,
      householdId: null,
      accessPin: savedCreds.pin,
      memberName: 'Você',
      lastUpdatedBy: null,
      lastUpdatedAt: null,
    },
  };
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

function clearAllLocalHouseholdStorage(): void {
  clearAllHouseholdScopedStorage();
}

function pruneImportedReceiptKeysByDeletedRecord(
  entries: ImportedReceiptEntry[],
  deleted: {
    kind: 'price' | 'casual' | 'fuel';
    id: string;
    marketName?: string;
    date?: string;
  }
): ImportedReceiptEntry[] {
  const targetMarket = (deleted.marketName || '').trim().toLowerCase();
  const targetDate = deleted.date || '';

  return entries
    .map((entry) => {
      const priceIds = entry.priceRecordIds ?? [];
      const casualIds = entry.casualExpenseIds ?? [];
      const fuelIds = entry.fuelRecordIds ?? [];
      const hadTrackedIds =
        priceIds.length + casualIds.length + fuelIds.length > 0;

      if (!hadTrackedIds) {
        if (
          targetMarket &&
          targetDate &&
          entry.date === targetDate &&
          entry.marketName.trim().toLowerCase() === targetMarket
        ) {
          return null;
        }
        return entry;
      }

      const nextPriceIds =
        deleted.kind === 'price'
          ? priceIds.filter((id) => id !== deleted.id)
          : priceIds;
      const nextCasualIds =
        deleted.kind === 'casual'
          ? casualIds.filter((id) => id !== deleted.id)
          : casualIds;
      const nextFuelIds =
        deleted.kind === 'fuel'
          ? fuelIds.filter((id) => id !== deleted.id)
          : fuelIds;

      if (
        nextPriceIds.length + nextCasualIds.length + nextFuelIds.length ===
        0
      ) {
        return null;
      }

      return {
        ...entry,
        priceRecordIds: nextPriceIds,
        casualExpenseIds: nextCasualIds,
        fuelRecordIds: nextFuelIds,
      };
    })
    .filter((entry): entry is ImportedReceiptEntry => entry !== null);
}

export default function App() {
  const [state, setState] = useState<StoredState>(() => loadInitialState());
  const [linkedHouseholds, setLinkedHouseholds] = useState<LinkedHousehold[]>(
    () =>
      sanitizeLinkedHouseholdsForSession({
        supabaseEnabled: isSupabaseConfigured(),
        localModeOptIn: isLocalModeOptedIn(),
        activeHouseholdId: state.sync.householdId,
        activePin: state.sync.accessPin ?? null,
      })
  );
  const latestStateRef = useRef<StoredState>(state);
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  const householdSessionEpochRef = useRef<number>(0);
  const initialPendingRemoteLoad = Boolean(
    isSupabaseConfigured() && state.sync.householdId
  );
  const [isLoadingHousehold, setIsLoadingHousehold] = useState<boolean>(
    initialPendingRemoteLoad
  );
  const isLoadingHouseholdRef = useRef<boolean>(initialPendingRemoteLoad);
  const isHouseholdConfirmedRef = useRef<boolean>(!initialPendingRemoteLoad);
  const [activeTab, setActiveTab] = useState<AppTab>('painel');

  // Session gate state
  const [sessionStatus, setSessionStatus] = useState<
    'checking' | 'ready' | 'login_required' | 'pin_change_required'
  >(() => {
    if (!isSupabaseConfigured()) {
      return isDefaultInitialPin(state.sync.accessPin)
        ? 'pin_change_required'
        : 'ready';
    }
    if (state.sync.householdId) return 'checking';
    return isLocalModeOptedIn()
      ? isDefaultInitialPin(state.sync.accessPin)
        ? 'pin_change_required'
        : 'ready'
      : 'login_required';
  });
  const [loginReasonMessage, setLoginReasonMessage] = useState<string | null>(
    null
  );
  const [loginPromptCode, setLoginPromptCode] = useState<string | null>(null);

  // Modals & header quick switcher
  const [restockTarget, setRestockTarget] = useState<PantryItem | null>(null);
  const [detailTarget, setDetailTarget] = useState<PantryItem | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PantryItem | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncInitialAddMode, setSyncInitialAddMode] = useState<
    'join' | 'create' | null
  >(null);
  const [headerSwitcherOpen, setHeaderSwitcherOpen] = useState(false);
  const mobileSwitcherRef = useRef<HTMLDivElement>(null);
  const desktopSwitcherRef = useRef<HTMLDivElement>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const {
    isPremium,
    freeHouseholdLimit,
  } = useSubscription();
  const [premiumOpen, setPremiumOpen] = useState(false);
  const [premiumInitialCycle, setPremiumInitialCycle] =
    useState<PremiumBillingCycle>('annual');
  const [premiumTriggerReason, setPremiumTriggerReason] =
    useState<PremiumTriggerReason>('general');
  const openPremiumModal = useCallback(
    (
      cycle: PremiumBillingCycle = 'annual',
      reason: PremiumTriggerReason = 'general'
    ) => {
      setPremiumInitialCycle(cycle);
      setPremiumTriggerReason(reason);
      setPremiumOpen(true);
    },
    []
  );
  const [focusedReceiptEntry, setFocusedReceiptEntry] =
    useState<ImportedReceiptEntry | null>(null);
  const [financesScope, setFinancesScope] = useState<string>(() =>
    state.sync.householdId ||
    (state.sync.inviteCode ? `local-${state.sync.inviteCode}` : 'local')
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);

  const activeHouseholdScopeId =
    state.sync.householdId ||
    (state.sync.inviteCode ? `local-${state.sync.inviteCode}` : 'local');

  useEffect(() => {
    setFinancesScope(activeHouseholdScopeId);
  }, [activeHouseholdScopeId]);

  useEffect(() => {
    if (!headerSwitcherOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        mobileSwitcherRef.current?.contains(target) ||
        desktopSwitcherRef.current?.contains(target)
      ) {
        return;
      }
      setHeaderSwitcherOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHeaderSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [headerSwitcherOpen]);

  // Toast feedback
  const [toast, setToast] = useState<ToastState | null>(null);
  const [notificationStatus, setNotificationStatus] =
    useState<NotificationStatus>(() => getNotificationStatus());

  const supabaseEnabled = isSupabaseConfigured();
  const isRealtimeConnected = Boolean(
    supabaseEnabled && state.sync.householdId
  );

  // Persist strictly to household-prefixed localStorage keys ONLY when confirmed AND still linked
  // Never auto-add households back into linkedHouseholds from useEffect, auto-sync, or Realtime
  useEffect(() => {
    latestStateRef.current = state;
    removeLegacyUnscopedStorage();
    if (state.sync.householdId) {
      if (
        !isLoadingHouseholdRef.current &&
        isHouseholdConfirmedRef.current &&
        readLinkedHouseholds().some((h) => h.id === state.sync.householdId)
      ) {
        saveActiveHouseholdId(state.sync.householdId);
        persistHouseholdScopedStorage(state.sync.householdId, state);
        if (state.sync.accessPin) {
          saveHousePin(state.sync.householdId, state.sync.accessPin);
        }
      }
      return;
    }
    if (!supabaseEnabled || isLocalModeOptedIn()) {
      const localScope = state.sync.inviteCode
        ? `local-${state.sync.inviteCode}`
        : 'local';
      persistHouseholdScopedStorage(localScope, state);
    }
  }, [state, supabaseEnabled]);

  // Toast auto-dismiss
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast(null);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showToast = useCallback(
    (message: string, undoSnapshot?: StoredState) => {
      setToast({ id: Date.now(), message, undoSnapshot });
    },
    []
  );

  const updateLocalState = useCallback(
    (updater: (prev: StoredState) => StoredState): StoredState => {
      const next = updater(latestStateRef.current);
      latestStateRef.current = next;
      setState(next);
      return next;
    },
    []
  );

  const availableCategories = useMemo(
    () =>
      mergeAvailableCategories(
        state.categories,
        state.items.map((i) => i.category),
        state.extraItems.map((e) => e.category),
        state.casualExpenses.map((c) => c.category),
        state.ignoredItems.map((ig) => ig.category)
      ),
    [
      state.categories,
      state.items,
      state.extraItems,
      state.casualExpenses,
      state.ignoredItems,
    ]
  );

  // Helper to commit state + serialized Supabase push outside React's setState updater
  const commitState = useCallback(
    (updater: (prev: StoredState) => StoredState, skipRemotePush = false) => {
      const next = updater(latestStateRef.current);
      const nowISO = new Date().toISOString();
      const mergedCategories = mergeAvailableCategories(
        next.categories,
        next.items.map((i) => i.category),
        next.extraItems.map((e) => e.category),
        next.casualExpenses.map((c) => c.category),
        next.ignoredItems.map((ig) => ig.category)
      );
      const enriched: StoredState = {
        ...next,
        categories: mergedCategories,
        sync: {
          ...next.sync,
          lastUpdatedBy: next.sync.memberName || 'Você',
          lastUpdatedAt: nowISO,
        },
      };

      latestStateRef.current = enriched;
      setState(enriched);

      if (
        !skipRemotePush &&
        isSupabaseConfigured() &&
        enriched.sync.householdId &&
        !isLoadingHouseholdRef.current &&
        isHouseholdConfirmedRef.current
      ) {
        const householdId = enriched.sync.householdId;
        const pushEpoch = householdSessionEpochRef.current;
        const snapshotToPush = enriched;
        syncChainRef.current = syncChainRef.current
          .catch(() => {})
          .then(async () => {
            if (
              householdSessionEpochRef.current !== pushEpoch ||
              isLoadingHouseholdRef.current ||
              !isHouseholdConfirmedRef.current ||
              latestStateRef.current.sync.householdId !== householdId
            ) {
              return;
            }
            try {
              const result = await pushFullStateToSupabase({
                householdId,
                memberName: snapshotToPush.sync.memberName || 'Você',
                items: snapshotToPush.items,
                extraItems: snapshotToPush.extraItems,
                priceRecords: snapshotToPush.priceRecords,
                ignoredItems: snapshotToPush.ignoredItems,
                casualExpenses: snapshotToPush.casualExpenses,
                fuelRecords: snapshotToPush.fuelRecords,
                fuelReferencePrices: snapshotToPush.fuelReferencePrices,
                vehicles: snapshotToPush.vehicles,
                vehicleMaintenances: snapshotToPush.vehicleMaintenances,
                vehicleDocuments: snapshotToPush.vehicleDocuments,
                categories: snapshotToPush.categories,
                importedReceiptKeys: snapshotToPush.importedReceiptKeys,
              });
              if (
                householdSessionEpochRef.current !== pushEpoch ||
                latestStateRef.current.sync.householdId !== householdId
              ) {
                return;
              }
              if (!result.ok) {
                const msg =
                  result.error ||
                  'Erro ao sincronizar alteração com o Supabase.';
                console.error(
                  '[Repõe Aí / Sync] Falha ao salvar no Supabase:',
                  msg
                );
                setSyncError(msg);
                showToast(`Erro ao sincronizar com a casa: ${msg}`);
              } else {
                setSyncError(null);
                setSyncWarning(result.schemaWarning ?? null);
              }
            } catch (err) {
              if (
                householdSessionEpochRef.current !== pushEpoch ||
                latestStateRef.current.sync.householdId !== householdId
              ) {
                return;
              }
              const msg =
                err instanceof Error
                  ? err.message
                  : 'Falha inesperada ao sincronizar com o Supabase.';
              console.error('[Repõe Aí / Sync] Exceção ao salvar:', err);
              setSyncError(msg);
              showToast(`Erro ao sincronizar com a casa: ${msg}`);
            }
          });
      }
    },
    [showToast]
  );

  const resetTransientUiForHouseholdSwitch = useCallback(() => {
    setRestockTarget(null);
    setDetailTarget(null);
    setFormOpen(false);
    setEditingItem(null);
    setBackupOpen(false);
    setSyncOpen(false);
    setSyncInitialAddMode(null);
    setHeaderSwitcherOpen(false);
    setScannerOpen(false);
    setFocusedReceiptEntry(null);
    setSyncError(null);
    setSyncWarning(null);
    setToast(null);
  }, []);

  const invalidateHouseholdSession = useCallback(
    (reason: string, suggestedCode?: string | null) => {
      const invalidHouseholdId = latestStateRef.current.sync.householdId;
      householdSessionEpochRef.current += 1;
      isLoadingHouseholdRef.current = false;
      setIsLoadingHousehold(false);
      isHouseholdConfirmedRef.current = false;
      void clearAllHouseholdRealtimeChannels();

      if (invalidHouseholdId) {
        setLinkedHouseholds(removeLinkedHousehold(invalidHouseholdId));
        removeHousePin(invalidHouseholdId);
        removeHouseholdScopedStorage(invalidHouseholdId);
      }
      clearHouseholdSessionCredentials();
      saveActiveHouseholdId(null);
      resetTransientUiForHouseholdSwitch();
      setFinancesScope('local');

      updateLocalState((prev) => buildCleanEmptyState(prev.sync.memberName));

      setLoginPromptCode(suggestedCode ?? null);
      setLoginReasonMessage(reason);
      setSessionStatus('login_required');
    },
    [resetTransientUiForHouseholdSwitch, updateLocalState]
  );

  const refreshFromRemote = useCallback(async () => {
    const householdId = latestStateRef.current.sync.householdId;
    if (!supabaseEnabled || !householdId) {
      isLoadingHouseholdRef.current = false;
      setIsLoadingHousehold(false);
      setSessionStatus((prev) => (prev === 'checking' ? 'ready' : prev));
      return;
    }

    if (!readLinkedHouseholds().some((h) => h.id === householdId)) {
      invalidateHouseholdSession(
        'Esta casa foi desvinculada deste aparelho. Entre novamente com o Código da Casa e o PIN.',
        latestStateRef.current.sync.inviteCode
      );
      return;
    }

    const requestEpoch = householdSessionEpochRef.current;
    const isInitialUnconfirmedLoad = !isHouseholdConfirmedRef.current;
    if (isInitialUnconfirmedLoad) {
      isLoadingHouseholdRef.current = true;
      setIsLoadingHousehold(true);
    }
    setIsSyncing(true);
    try {
      // Wait for any pending local write of the SAME session epoch to land before reading back
      await syncChainRef.current.catch(() => {});
      if (
        householdSessionEpochRef.current !== requestEpoch ||
        latestStateRef.current.sync.householdId !== householdId ||
        !readLinkedHouseholds().some((h) => h.id === householdId)
      ) {
        return;
      }

      const expectedCode =
        latestStateRef.current.sync.inviteCode ||
        readSavedHouseholdCredentials().code;
      const accessCheck = await verifyHouseholdAccess(householdId, expectedCode);
      if (
        householdSessionEpochRef.current !== requestEpoch ||
        latestStateRef.current.sync.householdId !== householdId ||
        !readLinkedHouseholds().some((h) => h.id === householdId)
      ) {
        return;
      }

      if (accessCheck.status === 'not_found') {
        invalidateHouseholdSession(
          'Esta casa não foi encontrada. Entre novamente com o Código da Casa e o PIN.',
          latestStateRef.current.sync.inviteCode
        );
        return;
      }

      if (accessCheck.status === 'network_error') {
        setSyncError(accessCheck.error);
        const saved = readSavedHouseholdCredentials();
        if (saved.pin) {
          if (!isHouseholdConfirmedRef.current) {
            const offlineScoped = loadHouseholdScopedStorage(householdId);
            if (offlineScoped) {
              updateLocalState((prev) =>
                hydrateScopedStorageState(offlineScoped, getTodayISO(), {
                  ...prev.sync,
                  householdId,
                  inviteCode: saved.code || prev.sync.inviteCode,
                  accessPin: saved.pin,
                })
              );
            }
          }
          isLoadingHouseholdRef.current = false;
          setIsLoadingHousehold(false);
          setSessionStatus(
            isDefaultInitialPin(saved.pin) ? 'pin_change_required' : 'ready'
          );
        } else {
          invalidateHouseholdSession(
            'Não foi possível validar o acesso à casa. Informe o Código da Casa e o PIN atual para continuar.',
            latestStateRef.current.sync.inviteCode
          );
        }
        return;
      }

      if (accessCheck.status === 'ok') {
        const savedCreds = readSavedHouseholdCredentials();
        const savedPin = savedCreds.pin || '';

        if (
          !accessCheck.accessPin ||
          !savedPin ||
          !pinsMatch(accessCheck.accessPin, savedPin)
        ) {
          invalidateHouseholdSession(
            'Acesso desconectado: o PIN da casa foi alterado ou este aparelho não possui um PIN válido salvo. Informe o Código da Casa e o PIN atual para continuar.',
            accessCheck.inviteCode
          );
          return;
        }
      }

      const snapshot = await fetchHouseholdSnapshot(householdId);
      if (
        householdSessionEpochRef.current !== requestEpoch ||
        latestStateRef.current.sync.householdId !== householdId ||
        !readLinkedHouseholds().some((h) => h.id === householdId)
      ) {
        return;
      }

      if (snapshot) {
        const latestSavedCreds = readSavedHouseholdCredentials();
        const latestSavedPin = latestSavedCreds.pin || '';
        if (
          snapshot.accessPin &&
          (!latestSavedPin || !pinsMatch(snapshot.accessPin, latestSavedPin))
        ) {
          invalidateHouseholdSession(
            'Acesso desconectado: o PIN da casa foi alterado ou não confere com este dispositivo.',
            snapshot.inviteCode
          );
          return;
        }

        const effectivePin = snapshot.accessPin || latestSavedPin || null;
        if (snapshot.accessPin && latestSavedPin) {
          saveHouseholdSessionCredentials(snapshot.inviteCode, latestSavedPin);
        }
        saveActiveHouseholdId(snapshot.householdId);

        isHouseholdConfirmedRef.current = true;
        isLoadingHouseholdRef.current = false;
        setIsLoadingHousehold(false);
        setSyncError(null);
        updateLocalState((prev) => ({
          items: snapshot.items,
          extraItems: snapshot.extraItems,
          priceRecords: snapshot.priceRecords,
          ignoredItems: snapshot.ignoredItems,
          casualExpenses: snapshot.casualExpenses,
          fuelRecords: Array.isArray(snapshot.fuelRecords)
            ? snapshot.fuelRecords
            : [],
          fuelReferencePrices: snapshot.fuelReferencePrices ?? {},
          vehicles: Array.isArray(snapshot.vehicles) ? snapshot.vehicles : [],
          vehicleMaintenances: Array.isArray(snapshot.vehicleMaintenances)
            ? snapshot.vehicleMaintenances
            : [],
          vehicleDocuments: Array.isArray(snapshot.vehicleDocuments)
            ? snapshot.vehicleDocuments
            : [],
          categories: mergeAvailableCategories(
            snapshot.categories,
            snapshot.items.map((i) => i.category),
            snapshot.extraItems.map((e) => e.category),
            snapshot.casualExpenses.map((c) => c.category),
            snapshot.ignoredItems.map((ig) => ig.category)
          ),
          importedReceiptKeys: Array.isArray(snapshot.importedReceiptKeys)
            ? snapshot.importedReceiptKeys
            : [],
          checkedPantryIds:
            prev.sync.householdId === snapshot.householdId
              ? prev.checkedPantryIds
              : [],
          pantryQuantities:
            prev.sync.householdId === snapshot.householdId
              ? prev.pantryQuantities
              : {},
          sync: {
            ...prev.sync,
            householdId: snapshot.householdId,
            inviteCode: snapshot.inviteCode,
            accessPin: latestSavedPin || null,
            lastUpdatedBy: snapshot.lastUpdatedBy,
            lastUpdatedAt: snapshot.lastUpdatedAt,
          },
        }));
        setSessionStatus(
          isDefaultInitialPin(effectivePin) ? 'pin_change_required' : 'ready'
        );
      }
    } catch (err) {
      if (householdSessionEpochRef.current !== requestEpoch) {
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao atualizar dados da casa no Supabase.';
      console.error('[Repõe Aí / Sync] Erro ao atualizar dados remotos:', err);
      setSyncError(msg);
      const saved = readSavedHouseholdCredentials();
      if (saved.pin) {
        if (!isHouseholdConfirmedRef.current) {
          const offlineScoped = loadHouseholdScopedStorage(householdId);
          if (offlineScoped) {
            updateLocalState((prev) =>
              hydrateScopedStorageState(offlineScoped, getTodayISO(), {
                ...prev.sync,
                householdId,
                inviteCode: saved.code || prev.sync.inviteCode,
                accessPin: saved.pin,
              })
            );
          }
        }
        isLoadingHouseholdRef.current = false;
        setIsLoadingHousehold(false);
        setSessionStatus(
          isDefaultInitialPin(saved.pin) ? 'pin_change_required' : 'ready'
        );
      } else {
        invalidateHouseholdSession(
          'Não foi possível validar o PIN salvo neste dispositivo. Informe o Código da Casa e o PIN atual para continuar.',
          latestStateRef.current.sync.inviteCode
        );
      }
    } finally {
      if (householdSessionEpochRef.current === requestEpoch) {
        setIsSyncing(false);
        if (!isHouseholdConfirmedRef.current) {
          isLoadingHouseholdRef.current = false;
          setIsLoadingHousehold(false);
        }
      }
    }
  }, [supabaseEnabled, updateLocalState, invalidateHouseholdSession]);

  // Pull latest household state on startup and subscribe strictly to active household Realtime channel
  useEffect(() => {
    const subscribedId = state.sync.householdId;
    if (!supabaseEnabled || !subscribedId) {
      void clearAllHouseholdRealtimeChannels();
      setSessionStatus((prev) => (prev === 'checking' ? 'ready' : prev));
      return;
    }

    void refreshFromRemote();
    const unsubscribe = subscribeHouseholdRealtime(subscribedId, () => {
      if (
        isLoadingHouseholdRef.current ||
        !isHouseholdConfirmedRef.current ||
        latestStateRef.current.sync.householdId !== subscribedId
      ) {
        return;
      }
      void refreshFromRemote();
    });

    const handleVisibilityOrFocus = () => {
      if (
        document.visibilityState === 'visible' &&
        !isLoadingHouseholdRef.current &&
        latestStateRef.current.sync.householdId === subscribedId
      ) {
        void refreshFromRemote();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      unsubscribe();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [supabaseEnabled, state.sync.householdId, refreshFromRemote]);

  // Automatic pantry & vehicle alerts on app open, Supabase sync, or status transition (deduplicated per day)
  useEffect(() => {
    if (sessionStatus !== 'ready' || notificationStatus !== 'granted') return;
    void notifyUrgentPantryItems(state.items, {
      vehicles: state.vehicles,
      fuelRecords: state.fuelRecords,
      maintenances: state.vehicleMaintenances,
      documents: state.vehicleDocuments,
    });
  }, [
    state.items,
    state.vehicles,
    state.fuelRecords,
    state.vehicleMaintenances,
    state.vehicleDocuments,
    notificationStatus,
    sessionStatus,
  ]);

  const handleEnablePantryAlerts = useCallback(async () => {
    const currentStatus = getNotificationStatus();
    if (currentStatus === 'unsupported') {
      setNotificationStatus('unsupported');
      showToast(
        'Notificações indisponíveis neste navegador. No iPhone, adicione o app à Tela de Início pelo Safari.'
      );
      return;
    }

    const nextStatus = await requestPantryNotificationPermission();
    setNotificationStatus(nextStatus);

    if (nextStatus === 'granted') {
      const current = latestStateRef.current;
      const res = await notifyUrgentPantryItems(current.items, {
        force: true,
        vehicles: current.vehicles,
        fuelRecords: current.fuelRecords,
        maintenances: current.vehicleMaintenances,
        documents: current.vehicleDocuments,
      });
      if (res.criticalCount + res.warningCount > 0) {
        showToast(
          `Alertas ativados! ${res.criticalCount + res.warningCount} alerta(s) da despensa/veículos notificado(s).`
        );
      } else {
        showToast('Alertas da despensa e veículos ativados!');
      }
    } else if (nextStatus === 'denied') {
      showToast(
        'Permissão negada. Libere as notificações nas configurações do navegador.'
      );
    }
  }, [showToast]);

  const handleTestPantryAlerts = useCallback(async () => {
    const current = latestStateRef.current;
    const res = await notifyUrgentPantryItems(current.items, {
      force: true,
      vehicles: current.vehicles,
      fuelRecords: current.fuelRecords,
      maintenances: current.vehicleMaintenances,
      documents: current.vehicleDocuments,
    });
    if (res.notified) {
      showToast(
        res.criticalCount + res.warningCount > 0
          ? 'Notificação de reposição e veículos enviada.'
          : 'Notificação de confirmação enviada.'
      );
    } else {
      showToast('Não foi possível exibir a notificação neste dispositivo.');
    }
  }, [showToast]);

  const todayISO = getTodayISO();

  // Compute shopping list & vehicle alert counts for badges
  const autoShoppingItems = state.items.filter((item) => {
    const f = calculateForecast(item, todayISO);
    return f.status === 'critical' || f.status === 'warning';
  });
  const shoppingCount = autoShoppingItems.length + state.extraItems.length;

  const urgentVehicleAlerts = useMemo(
    () =>
      collectUrgentVehicleAlerts({
        vehicles: state.vehicles,
        fuelRecords: state.fuelRecords,
        maintenances: state.vehicleMaintenances,
        documents: state.vehicleDocuments,
        todayISO,
      }),
    [
      state.vehicles,
      state.fuelRecords,
      state.vehicleMaintenances,
      state.vehicleDocuments,
      todayISO,
    ]
  );

  // Household sync actions
  const handleConnectHousehold = async (params: {
    inviteCode: string;
    accessPin: string;
    memberName: string;
    label?: string;
    mode: 'join' | 'create';
  }) => {
    const code = normalizeInviteCode(params.inviteCode);
    const pin =
      params.mode === 'create'
        ? DEFAULT_INITIAL_PIN
        : sanitizePinInput(params.accessPin);
    const memberName = params.memberName.trim() || 'Você';
    const customLabel = params.label?.trim() || undefined;

    if (!code) {
      throw new Error('Informe o código da casa.');
    }
    if (params.mode === 'join' && !isValidPin(pin)) {
      throw new Error('Informe um PIN numérico de 4 a 6 dígitos.');
    }

    const alreadyLinked = linkedHouseholds.some((h) => h.invite_code === code);
    if (
      !isPremium &&
      ((params.mode === 'create' &&
        linkedHouseholds.length >= freeHouseholdLimit) ||
        (params.mode === 'join' &&
          !alreadyLinked &&
          linkedHouseholds.length >= freeHouseholdLimit))
    ) {
      openPremiumModal('annual', 'multi_house');
      throw new Error(
        `Plano Grátis limitado a ${freeHouseholdLimit} casa/residência. Assine o Premium para casas compartilhadas ilimitadas.`
      );
    }

    if (!supabaseEnabled) {
      householdSessionEpochRef.current += 1;
      isLoadingHouseholdRef.current = true;
      setIsLoadingHousehold(true);
      isHouseholdConfirmedRef.current = false;
      removeLegacyUnscopedStorage();
      resetTransientUiForHouseholdSwitch();
      updateLocalState(() => buildCleanEmptyState(memberName));

      const uniqueSeed = createUniqueHouseholdSeedBundle(todayISO);
      const localHouseId = `local-${code}`;
      saveHouseholdSessionCredentials(code, pin);
      saveActiveHouseholdId(localHouseId);
      saveHousePin(localHouseId, pin);
      setLocalModeOptIn(true);
      const updatedLinks = upsertLinkedHousehold({
        id: localHouseId,
        invite_code: code,
        label: customLabel,
      });
      setLinkedHouseholds(updatedLinks);
      isHouseholdConfirmedRef.current = true;
      isLoadingHouseholdRef.current = false;
      setIsLoadingHousehold(false);
      updateLocalState(() => ({
        items: uniqueSeed.items,
        extraItems: [],
        priceRecords: uniqueSeed.priceRecords,
        ignoredItems: [],
        casualExpenses: [],
        fuelRecords: uniqueSeed.fuelRecords,
        fuelReferencePrices: uniqueSeed.fuelReferencePrices,
        vehicles: uniqueSeed.vehicles,
        vehicleMaintenances: [],
        vehicleDocuments: [],
        categories: mergeAvailableCategories(
          uniqueSeed.items.map((i) => i.category)
        ),
        importedReceiptKeys: [],
        checkedPantryIds: [],
        pantryQuantities: {},
        sync: {
          inviteCode: code,
          householdId: null,
          accessPin: pin,
          memberName,
          lastUpdatedBy: memberName,
          lastUpdatedAt: new Date().toISOString(),
        },
      }));
      const needsPinSetup = params.mode === 'create' || isDefaultInitialPin(pin);
      setFinancesScope(localHouseId);
      setSessionStatus(needsPinSetup ? 'pin_change_required' : 'ready');
      setLoginReasonMessage(null);
      setLoginPromptCode(null);
      showToast(`Casa "${customLabel || code}" configurada em modo local.`);
      return;
    }

    // Step 1: Validate invite_code + access_pin ONLY (no data fetched) so a wrong PIN never leaks or saves
    const requestEpochSnapshot = householdSessionEpochRef.current;
    setIsSyncing(true);
    setSyncError(null);
    let didClearCurrentSession = false;
    try {
      const auth = await authenticateHouseholdForConnect({
        inviteCode: code,
        accessPin: pin,
        mode: params.mode,
      });

      if (householdSessionEpochRef.current !== requestEpochSnapshot) {
        return;
      }

      if (!auth) {
        throw new Error(
          'Não foi possível validar o Código e o PIN no Supabase. Tente novamente.'
        );
      }

      // Step 2: Immediately clear ALL in-memory React states & Realtime channels BEFORE fetching household data
      didClearCurrentSession = true;
      householdSessionEpochRef.current += 1;
      const connectEpoch = householdSessionEpochRef.current;
      isLoadingHouseholdRef.current = true;
      setIsLoadingHousehold(true);
      isHouseholdConfirmedRef.current = false;
      await clearAllHouseholdRealtimeChannels();
      removeLegacyUnscopedStorage();
      resetTransientUiForHouseholdSwitch();
      updateLocalState(() => buildCleanEmptyState(memberName));

      const seedBundle =
        params.mode === 'create'
          ? createUniqueHouseholdSeedBundle(todayISO)
          : null;

      // Step 3: Fetch/create the authenticated household snapshot strictly filtered by household_id
      const snapshot = await completeHouseholdConnectAndFetchSnapshot({
        auth,
        memberName,
        localItems: seedBundle ? seedBundle.items : [],
        localExtraItems: [],
        localPriceRecords: [],
        localIgnoredItems: [],
        localCasualExpenses: [],
        localFuelRecords: [],
        localFuelReferencePrices: {},
        localVehicles: [],
        localVehicleMaintenances: [],
        localVehicleDocuments: [],
        localCategories: mergeAvailableCategories(
          seedBundle ? seedBundle.items.map((i) => i.category) : []
        ),
        localImportedReceiptKeys: [],
      });

      if (householdSessionEpochRef.current !== connectEpoch) {
        return;
      }

      if (!snapshot) {
        throw new Error(
          'Não foi possível carregar os dados da casa no Supabase. Tente novamente.'
        );
      }

      const verifiedPin = snapshot.accessPin ?? pin;
      setLocalModeOptIn(false);
      saveActiveHouseholdId(snapshot.householdId);
      saveHouseholdSessionCredentials(snapshot.inviteCode, verifiedPin);
      saveHousePin(snapshot.householdId, verifiedPin);
      setLinkedHouseholds(
        upsertLinkedHousehold({
          id: snapshot.householdId,
          invite_code: snapshot.inviteCode,
          label: customLabel,
        })
      );

      // Step 4: Mark confirmed BEFORE hydrating state so persistence/sync works strictly for the new house
      isHouseholdConfirmedRef.current = true;
      isLoadingHouseholdRef.current = false;
      setIsLoadingHousehold(false);

      updateLocalState(() => ({
        items: snapshot.items,
        extraItems: snapshot.extraItems,
        priceRecords: snapshot.priceRecords,
        ignoredItems: snapshot.ignoredItems,
        casualExpenses: snapshot.casualExpenses,
        fuelRecords: Array.isArray(snapshot.fuelRecords)
          ? snapshot.fuelRecords
          : [],
        fuelReferencePrices: snapshot.fuelReferencePrices ?? {},
        vehicles: Array.isArray(snapshot.vehicles) ? snapshot.vehicles : [],
        vehicleMaintenances: Array.isArray(snapshot.vehicleMaintenances)
          ? snapshot.vehicleMaintenances
          : [],
        vehicleDocuments: Array.isArray(snapshot.vehicleDocuments)
          ? snapshot.vehicleDocuments
          : [],
        categories: mergeAvailableCategories(
          snapshot.categories,
          snapshot.items.map((i) => i.category),
          snapshot.extraItems.map((e) => e.category),
          snapshot.casualExpenses.map((c) => c.category),
          snapshot.ignoredItems.map((ig) => ig.category)
        ),
        importedReceiptKeys: Array.isArray(snapshot.importedReceiptKeys)
          ? snapshot.importedReceiptKeys
          : [],
        checkedPantryIds: [],
        pantryQuantities: {},
        sync: {
          inviteCode: snapshot.inviteCode,
          householdId: snapshot.householdId,
          accessPin: verifiedPin,
          memberName,
          lastUpdatedBy: snapshot.lastUpdatedBy,
          lastUpdatedAt: snapshot.lastUpdatedAt,
        },
      }));

      const requiresPersonalPin =
        params.mode === 'create' || isDefaultInitialPin(verifiedPin);
      setFinancesScope(snapshot.householdId);
      setSessionStatus(requiresPersonalPin ? 'pin_change_required' : 'ready');
      setLoginReasonMessage(null);
      setLoginPromptCode(null);

      if (snapshot.fuelRecords === null) {
        setSyncWarning(
          'Execute o SQL atualizado no Supabase para sincronizar também a aba Veículos entre celulares.'
        );
      } else if (snapshot.vehicleMaintenances === null) {
        setSyncWarning(
          'Execute o SQL atualizado no Supabase para sincronizar também Manutenções e Documentos dos veículos.'
        );
      } else {
        setSyncWarning(null);
      }
      const displayHouseName = customLabel || snapshot.inviteCode;
      showToast(
        requiresPersonalPin
          ? `Casa ${displayHouseName} criada! Defina agora seu PIN pessoal.`
          : `Conectado à casa ${displayHouseName} em tempo real!`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao conectar à casa compartilhada no Supabase.';
      console.error('[Repõe Aí / Sync] Erro ao conectar casa:', msg);
      if (didClearCurrentSession) {
        isLoadingHouseholdRef.current = false;
        setIsLoadingHousehold(false);
        isHouseholdConfirmedRef.current = false;
        clearHouseholdSessionCredentials();
        saveActiveHouseholdId(null);
        setLoginPromptCode(code);
        setLoginReasonMessage(msg);
        setSessionStatus('login_required');
      }
      setSyncError(msg);
      throw err;
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSwitchLinkedHousehold = useCallback(
    async (target: LinkedHousehold) => {
      setHeaderSwitcherOpen(false);
      const currentId = latestStateRef.current.sync.householdId;
      const currentCode = latestStateRef.current.sync.inviteCode;
      if (
        (currentId && currentId === target.id) ||
        (!currentId && currentCode && `local-${currentCode}` === target.id)
      ) {
        return;
      }

      const memberName = latestStateRef.current.sync.memberName || 'Você';
      householdSessionEpochRef.current += 1;
      const switchEpoch = householdSessionEpochRef.current;
      isLoadingHouseholdRef.current = true;
      setIsLoadingHousehold(true);
      isHouseholdConfirmedRef.current = false;

      removeLegacyUnscopedStorage();
      resetTransientUiForHouseholdSwitch();

      // Zero in-memory React state & close previous Realtime channel immediately before loading target house
      updateLocalState(() => buildCleanEmptyState(memberName));
      await clearAllHouseholdRealtimeChannels();

      if (householdSessionEpochRef.current !== switchEpoch) {
        return;
      }

      const savedPin = readHousePin(target.id);

      if (supabaseEnabled && !target.id.startsWith('local-')) {
        if (!savedPin) {
          isLoadingHouseholdRef.current = false;
          setIsLoadingHousehold(false);
          clearHouseholdSessionCredentials();
          saveActiveHouseholdId(null);
          setLoginPromptCode(target.invite_code);
          setLoginReasonMessage(
            `Informe o PIN atual de "${target.label}" (${target.invite_code}) para alternar para esta casa.`
          );
          setSessionStatus('login_required');
          return;
        }

        // Hold UI on checking gate until Supabase confirms saved PIN still matches current PIN
        setSessionStatus('checking');
        setIsSyncing(true);
        try {
          const accessCheck = await verifyHouseholdAccess(
            target.id,
            target.invite_code
          );
          if (householdSessionEpochRef.current !== switchEpoch) {
            return;
          }

          if (accessCheck.status === 'not_found') {
            isLoadingHouseholdRef.current = false;
            setIsLoadingHousehold(false);
            setLinkedHouseholds(removeLinkedHousehold(target.id));
            removeHousePin(target.id);
            removeHouseholdScopedStorage(target.id);
            clearHouseholdSessionCredentials();
            saveActiveHouseholdId(null);
            setLoginPromptCode(target.invite_code);
            setLoginReasonMessage(
              `A casa "${target.label}" (${target.invite_code}) não foi encontrada. Entre novamente com o Código e o PIN.`
            );
            setSessionStatus('login_required');
            return;
          }

          if (accessCheck.status !== 'ok') {
            isLoadingHouseholdRef.current = false;
            setIsLoadingHousehold(false);
            clearHouseholdSessionCredentials();
            saveActiveHouseholdId(null);
            setLoginPromptCode(target.invite_code);
            setLoginReasonMessage(
              `Não foi possível validar o PIN atual de "${target.label}" (${target.invite_code}) no Supabase. Informe o Código e o PIN atual para continuar.`
            );
            setSessionStatus('login_required');
            return;
          }

          if (
            !accessCheck.accessPin ||
            !pinsMatch(accessCheck.accessPin, savedPin)
          ) {
            isLoadingHouseholdRef.current = false;
            setIsLoadingHousehold(false);
            // Owner changed the PIN on another device: unlink stale entry, purge cached PIN/data and demand new PIN
            setLinkedHouseholds(removeLinkedHousehold(target.id));
            removeHousePin(target.id);
            removeHouseholdScopedStorage(target.id);
            clearHouseholdSessionCredentials();
            saveActiveHouseholdId(null);
            setLoginPromptCode(accessCheck.inviteCode || target.invite_code);
            setLoginReasonMessage(
              `O PIN da casa "${target.label}" (${target.invite_code}) foi alterado em outro aparelho. Informe o novo PIN para acessar os dados.`
            );
            setSessionStatus('login_required');
            return;
          }

          // Supabase confirmed PIN: keep isLoadingHousehold=true & isHouseholdConfirmed=false until refreshFromRemote loads snapshot
          saveActiveHouseholdId(target.id);
          saveHouseholdSessionCredentials(target.invite_code, savedPin);
          setFinancesScope(target.id);
          updateLocalState(() =>
            buildCleanEmptyState(memberName, {
              householdId: target.id,
              inviteCode: target.invite_code,
              accessPin: savedPin,
            })
          );
          showToast(`Casa alternada para ${target.label}.`);
        } finally {
          if (householdSessionEpochRef.current === switchEpoch) {
            setIsSyncing(false);
          }
        }
        return;
      }

      // Offline/local multi-house fallback
      saveActiveHouseholdId(target.id);
      if (savedPin) {
        saveHouseholdSessionCredentials(target.invite_code, savedPin);
      }
      setFinancesScope(target.id);
      isHouseholdConfirmedRef.current = true;
      isLoadingHouseholdRef.current = false;
      setIsLoadingHousehold(false);
      const localScoped = loadHouseholdScopedStorage(target.id);
      if (localScoped) {
        updateLocalState(() =>
          hydrateScopedStorageState(localScoped, getTodayISO(), {
            householdId: null,
            inviteCode: target.invite_code,
            accessPin: savedPin,
            memberName,
          })
        );
      } else {
        updateLocalState(() =>
          buildCleanEmptyState(memberName, {
            householdId: null,
            inviteCode: target.invite_code,
            accessPin: savedPin,
          })
        );
      }
      setSessionStatus(
        isDefaultInitialPin(savedPin) ? 'pin_change_required' : 'ready'
      );
      showToast(`Casa alternada para ${target.label}.`);
    },
    [resetTransientUiForHouseholdSwitch, showToast, supabaseEnabled, updateLocalState]
  );

  const handleRenameLinkedHousehold = useCallback(
    (householdId: string, newLabel: string) => {
      const updated = renameLinkedHousehold(householdId, newLabel);
      setLinkedHouseholds(updated);
      showToast('Apelido da casa atualizado!');
    },
    [showToast]
  );

  const handleUnlinkLinkedHousehold = useCallback(
    (householdId: string) => {
      const nextLinks = removeLinkedHousehold(householdId);
      setLinkedHouseholds(nextLinks);
      removeHousePin(householdId);
      removeHouseholdScopedStorage(householdId);

      const activeId = latestStateRef.current.sync.householdId;
      const activeCode = latestStateRef.current.sync.inviteCode;
      const isRemovingActive =
        activeId === householdId ||
        (!activeId && activeCode && `local-${activeCode}` === householdId);

      if (!isRemovingActive) {
        showToast('Casa removida deste aparelho.');
        return;
      }

      householdSessionEpochRef.current += 1;
      isLoadingHouseholdRef.current = false;
      setIsLoadingHousehold(false);
      isHouseholdConfirmedRef.current = false;
      void clearAllHouseholdRealtimeChannels();

      if (nextLinks.length > 0) {
        void handleSwitchLinkedHousehold(nextLinks[0]);
        return;
      }

      const memberName = latestStateRef.current.sync.memberName || 'Você';
      clearActiveHouseholdSessionOnly();
      resetTransientUiForHouseholdSwitch();
      setFinancesScope('local');
      updateLocalState(() => buildCleanEmptyState(memberName));

      if (supabaseEnabled) {
        setLoginReasonMessage(null);
        setLoginPromptCode(null);
        setSessionStatus('login_required');
      } else {
        showToast('Casa compartilhada desvinculada.');
      }
    },
    [
      handleSwitchLinkedHousehold,
      resetTransientUiForHouseholdSwitch,
      showToast,
      supabaseEnabled,
      updateLocalState,
    ]
  );

  const handleUpdateHouseholdPin = async (newPin: string) => {
    const cleanPin = sanitizePinInput(newPin);
    if (!isValidPin(cleanPin)) {
      throw new Error('O PIN deve ter entre 4 e 6 dígitos numéricos.');
    }

    const currentCode = latestStateRef.current.sync.inviteCode || '';
    const householdId = latestStateRef.current.sync.householdId;
    const memberName = latestStateRef.current.sync.memberName || 'Você';
    const previousSaved = readSavedHouseholdCredentials();
    const previousStatePin = latestStateRef.current.sync.accessPin ?? null;

    // Update ONLY this device's local credentials before pushing so Realtime echoes do not lock this device out
    if (currentCode) {
      saveHouseholdSessionCredentials(currentCode, cleanPin);
    }
    if (householdId) {
      saveHousePin(householdId, cleanPin);
    }
    updateLocalState((prev) => ({
      ...prev,
      sync: {
        ...prev.sync,
        accessPin: cleanPin,
        lastUpdatedBy: memberName,
        lastUpdatedAt: new Date().toISOString(),
      },
    }));

    if (supabaseEnabled && householdId) {
      const res = await updateHouseholdPin({
        householdId,
        newPin: cleanPin,
        memberName,
      });
      if (!res.ok) {
        // Rollback local credential on remote failure
        if (previousSaved.code && previousSaved.pin) {
          saveHouseholdSessionCredentials(previousSaved.code, previousSaved.pin);
          if (householdId) saveHousePin(householdId, previousSaved.pin);
        } else {
          clearHouseholdSessionCredentials();
        }
        updateLocalState((prev) => ({
          ...prev,
          sync: {
            ...prev.sync,
            accessPin: previousStatePin,
          },
        }));
        throw new Error(res.error || 'Erro ao atualizar PIN no Supabase.');
      }
    }

    showToast(
      'PIN atualizado! Outros dispositivos conectados precisarão entrar com o novo PIN.'
    );
  };

  const handleSaveForcedPersonalPin = async (newPin: string) => {
    if (!isValidPersonalFourDigitPin(newPin)) {
      throw new Error(
        `Escolha um PIN pessoal de 4 dígitos diferente de ${DEFAULT_INITIAL_PIN}.`
      );
    }
    setSyncError(null);
    await handleUpdateHouseholdPin(newPin);
    setSessionStatus('ready');
  };

  const handleDisconnectHousehold = () => {
    const memberName = latestStateRef.current.sync.memberName || 'Você';
    householdSessionEpochRef.current += 1;
    isLoadingHouseholdRef.current = false;
    setIsLoadingHousehold(false);
    isHouseholdConfirmedRef.current = false;
    void clearAllHouseholdRealtimeChannels();
    clearAllHouseholdScopedStorage();
    setLinkedHouseholds([]);
    resetTransientUiForHouseholdSwitch();
    setFinancesScope('local');
    updateLocalState(() => buildCleanEmptyState(memberName));

    if (supabaseEnabled) {
      setLoginReasonMessage(null);
      setLoginPromptCode(null);
      setSessionStatus('login_required');
      return;
    }

    showToast('Sessão encerrada. Informe Código e PIN ou adicione uma casa para continuar.');
  };

  const handleAdminHouseholdMutated = useCallback(
    (event: AdminMutationEvent) => {
      if (event.kind === 'delete') {
        setLinkedHouseholds(removeLinkedHousehold(event.householdId));
        removeHousePin(event.householdId);
        removeHouseholdScopedStorage(event.householdId);
      } else if (event.kind === 'rename') {
        setLinkedHouseholds((prev) => {
          const existing = prev.find((h) => h.id === event.householdId);
          if (!existing) return prev;
          const preservedLabel =
            existing.label === existing.invite_code
              ? event.newInviteCode
              : existing.label;
          return upsertLinkedHousehold({
            id: event.householdId,
            invite_code: event.newInviteCode,
            label: preservedLabel,
          });
        });
      }

      const activeId = latestStateRef.current.sync.householdId;
      if (!activeId || event.householdId !== activeId) return;

      if (event.kind === 'delete') {
        invalidateHouseholdSession(
          'Esta casa foi removida no Painel Super Admin.'
        );
        return;
      }

      if (event.kind === 'reset') {
        updateLocalState((prev) => ({
          ...buildCleanEmptyState(prev.sync.memberName, prev.sync),
        }));
        void refreshFromRemote();
        showToast('Os dados desta casa foram resetados pelo Super Admin.');
        return;
      }

      if (event.kind === 'rename') {
        const activePin =
          latestStateRef.current.sync.accessPin ||
          readSavedHouseholdCredentials().pin;
        if (activePin) {
          saveHouseholdSessionCredentials(event.newInviteCode, activePin);
        }
        updateLocalState((prev) => ({
          ...prev,
          sync: {
            ...prev.sync,
            inviteCode: event.newInviteCode,
          },
        }));
        showToast(
          `Código desta casa atualizado para ${event.newInviteCode}.`
        );
      }
    },
    [invalidateHouseholdSession, refreshFromRemote, showToast, updateLocalState]
  );

  const handleContinueLocalFromLogin = () => {
    householdSessionEpochRef.current += 1;
    clearAllLocalHouseholdStorage();
    setLinkedHouseholds([]);
    setLocalModeOptIn(true);
    resetTransientUiForHouseholdSwitch();
    setFinancesScope('local');
    const today = getTodayISO();
    const seedItems = createSeedItems(today);
    updateLocalState((prev) => ({
      ...prev,
      items: seedItems,
      extraItems: [],
      priceRecords: createSeedPriceRecords(today),
      ignoredItems: [],
      casualExpenses: [],
      fuelRecords: [],
      fuelReferencePrices: {},
      vehicles: [],
      vehicleMaintenances: [],
      vehicleDocuments: [],
      categories: mergeAvailableCategories(seedItems.map((i) => i.category)),
      importedReceiptKeys: [],
      checkedPantryIds: [],
      pantryQuantities: {},
      sync: {
        inviteCode: null,
        householdId: null,
        accessPin: null,
        memberName: prev.sync.memberName || 'Você',
        lastUpdatedBy: null,
        lastUpdatedAt: null,
      },
    }));
    setLoginReasonMessage(null);
    setLoginPromptCode(null);
    setSessionStatus('ready');
  };

  // Pantry & Shopping Handlers
  const handleMarkFinished = (itemId: string) => {
    const previousSnapshot = state;
    const target = state.items.find((i) => i.id === itemId);
    if (!target) return;

    commitState((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== itemId) return item;
        const alreadyFinishedToday = item.history.some(
          (h) => h.type === 'finished' && h.date === todayISO
        );
        return {
          ...item,
          currentQuantity: 0,
          manuallyOutOfStock: true,
          history: alreadyFinishedToday
            ? item.history
            : [
                ...item.history,
                {
                  id: generateId('fin'),
                  date: todayISO,
                  quantity: 0,
                  type: 'finished',
                },
              ],
        };
      }),
    }));

    showToast(
      `"${target.name}" marcado como acabou e enviado para a Lista de Compras.`,
      previousSnapshot
    );
  };

  const handleConfirmRestock = (
    itemId: string,
    quantity: number,
    dateISO: string
  ) => {
    const target = state.items.find((i) => i.id === itemId);
    commitState((prev) => {
      const nextQuantities = { ...prev.pantryQuantities };
      delete nextQuantities[itemId];

      return {
        ...prev,
        items: prev.items.map((item) => {
          if (item.id !== itemId) return item;
          const nextLastDate =
            dateISO >= item.lastPurchaseDate ? dateISO : item.lastPurchaseDate;
          return {
            ...item,
            currentQuantity: quantity,
            lastPurchaseQuantity: quantity,
            lastPurchaseDate: nextLastDate,
            manuallyOutOfStock: false,
            history: [
              ...item.history,
              {
                id: generateId('pur'),
                date: dateISO,
                quantity,
                type: 'purchase',
              },
            ],
          };
        }),
        checkedPantryIds: prev.checkedPantryIds.filter((id) => id !== itemId),
        pantryQuantities: nextQuantities,
      };
    });

    if (target) {
      showToast(`"${target.name}" reposto no estoque.`);
    }
  };

  const handleSaveItem = (values: ItemFormValues, editingId?: string) => {
    if (editingId) {
      commitState((prev) => {
        const resolvedCat = canonicalizeCategory(
          values.category || inferCategoryFromName(values.name, '', prev.categories),
          prev.categories
        );
        return {
          ...prev,
          categories: mergeAvailableCategories(prev.categories, [resolvedCat]),
          items: prev.items.map((item) => {
            if (item.id !== editingId) return item;
            const isRestored = values.currentQuantity > 0;
            return {
              ...item,
              name: values.name,
              category: resolvedCat,
              currentQuantity: values.currentQuantity,
              lastPurchaseQuantity:
                values.currentQuantity > 0
                  ? values.currentQuantity
                  : item.lastPurchaseQuantity,
              unit: values.unit,
              lastPurchaseDate: values.lastPurchaseDate,
              warningMarginDays: values.warningMarginDays,
              initialEstimatedDays: values.initialEstimatedDays,
              manuallyOutOfStock: isRestored ? false : item.manuallyOutOfStock,
              referencePrice: values.referencePrice,
              lastPaidPrice: values.lastPaidPrice,
            };
          }),
        };
      });
      showToast(`"${values.name}" atualizado.`);
    } else {
      commitState((prev) => {
        const resolvedCat = canonicalizeCategory(
          values.category || inferCategoryFromName(values.name, '', prev.categories),
          prev.categories
        );
        const newItem: PantryItem = {
          id: generateId('item'),
          name: values.name,
          category: resolvedCat,
          currentQuantity: values.currentQuantity,
          lastPurchaseQuantity:
            values.currentQuantity > 0 ? values.currentQuantity : 1,
          unit: values.unit,
          lastPurchaseDate: values.lastPurchaseDate,
          warningMarginDays: values.warningMarginDays,
          initialEstimatedDays: values.initialEstimatedDays,
          manuallyOutOfStock: values.currentQuantity <= 0,
          referencePrice: values.referencePrice,
          lastPaidPrice: values.lastPaidPrice,
          history: [
            {
              id: generateId('pur'),
              date: values.lastPurchaseDate,
              quantity: values.currentQuantity > 0 ? values.currentQuantity : 1,
              type: 'purchase',
            },
          ],
        };

        return {
          ...prev,
          categories: mergeAvailableCategories(prev.categories, [resolvedCat]),
          items: [newItem, ...prev.items],
        };
      });
      showToast(`"${values.name}" adicionado à despensa.`);
    }
  };

  const handleDeleteItem = (itemId: string) => {
    const target = state.items.find((i) => i.id === itemId);
    const householdId = state.sync.householdId;
    const memberName = state.sync.memberName || 'Você';

    commitState((prev) => {
      const nextQuantities = { ...prev.pantryQuantities };
      delete nextQuantities[itemId];
      return {
        ...prev,
        items: prev.items.filter((i) => i.id !== itemId),
        priceRecords: prev.priceRecords.filter((p) => p.itemId !== itemId),
        checkedPantryIds: prev.checkedPantryIds.filter((id) => id !== itemId),
        pantryQuantities: nextQuantities,
      };
    });

    if (
      supabaseEnabled &&
      householdId &&
      !isLoadingHouseholdRef.current &&
      isHouseholdConfirmedRef.current
    ) {
      deleteRemoteItem(householdId, itemId, memberName).catch(() => {});
    }

    if (target) {
      showToast(`"${target.name}" removido da despensa.`);
    }
  };

  // Move registered pantry item out of routine into ignored_items
  const handleMoveToIgnored = (item: PantryItem) => {
    const previousSnapshot = state;
    const householdId = state.sync.householdId;
    const memberName = state.sync.memberName || 'Você';
    const norm = normalizeProductName(item.name);

    commitState((prev) => {
      const nextQuantities = { ...prev.pantryQuantities };
      delete nextQuantities[item.id];

      const alreadyIgnored = prev.ignoredItems.some(
        (ig) => ig.normalizedName === norm
      );

      const nextIgnored: IgnoredItem[] = alreadyIgnored
        ? prev.ignoredItems
        : [
            {
              id: generateId('ign'),
              name: item.name,
              normalizedName: norm,
              category: item.category,
              unit: item.unit,
              ignoredAt: todayISO,
            },
            ...prev.ignoredItems,
          ];

      return {
        ...prev,
        items: prev.items.filter((i) => i.id !== item.id),
        priceRecords: prev.priceRecords.filter((p) => p.itemId !== item.id),
        checkedPantryIds: prev.checkedPantryIds.filter((id) => id !== item.id),
        pantryQuantities: nextQuantities,
        ignoredItems: nextIgnored,
      };
    });

    if (
      supabaseEnabled &&
      householdId &&
      !isLoadingHouseholdRef.current &&
      isHouseholdConfirmedRef.current
    ) {
      deleteRemoteItem(householdId, item.id, memberName).catch(() => {});
    }

    showToast(
      `"${item.name}" movido para Itens Ignorados (fora da rotina).`,
      previousSnapshot
    );
  };

  // Restore an ignored item back into active pantry routine
  const handleRestoreIgnoredItem = (ignoredId: string) => {
    const target = state.ignoredItems.find((ig) => ig.id === ignoredId);
    if (!target) return;

    const householdId = state.sync.householdId;
    const memberName = state.sync.memberName || 'Você';

    const restoredItem: PantryItem = {
      id: generateId('item'),
      name: target.name,
      category: target.category,
      currentQuantity: 1,
      lastPurchaseQuantity: 1,
      unit: target.unit,
      lastPurchaseDate: todayISO,
      warningMarginDays: 3,
      initialEstimatedDays: 15,
      manuallyOutOfStock: false,
      history: [
        {
          id: generateId('pur'),
          date: todayISO,
          quantity: 1,
          type: 'purchase',
        },
      ],
    };

    commitState((prev) => ({
      ...prev,
      ignoredItems: prev.ignoredItems.filter((ig) => ig.id !== ignoredId),
      items: [restoredItem, ...prev.items],
    }));

    if (
      supabaseEnabled &&
      householdId &&
      !isLoadingHouseholdRef.current &&
      isHouseholdConfirmedRef.current
    ) {
      deleteRemoteIgnoredItem(householdId, ignoredId, memberName).catch(() => {});
    }

    showToast(`"${target.name}" restaurado para a Despensa.`);
  };

  // Shopping list handlers
  const handleTogglePantryCheck = (itemId: string) => {
    updateLocalState((prev) => {
      const exists = prev.checkedPantryIds.includes(itemId);
      return {
        ...prev,
        checkedPantryIds: exists
          ? prev.checkedPantryIds.filter((id) => id !== itemId)
          : [...prev.checkedPantryIds, itemId],
      };
    });
  };

  const handleChangePantryQty = (itemId: string, qty: number) => {
    updateLocalState((prev) => ({
      ...prev,
      pantryQuantities: {
        ...prev.pantryQuantities,
        [itemId]: qty,
      },
    }));
  };

  const handleUpdateItemPrice = (
    itemId: string,
    lastPaidPrice: number | null
  ) => {
    commitState((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === itemId ? { ...item, lastPaidPrice } : item
      ),
    }));
  };

  const handleAddExtraItem = (payload: {
    name: string;
    category: Category;
    quantity: number;
    unit: Unit;
    unitPrice?: number | null;
  }) => {
    commitState((prev) => {
      const resolvedCat = canonicalizeCategory(
        payload.category || inferCategoryFromName(payload.name, '', prev.categories),
        prev.categories
      );
      const extra: ExtraShoppingItem = {
        id: generateId('extra'),
        name: payload.name,
        category: resolvedCat,
        quantity: payload.quantity,
        unit: payload.unit,
        unitPrice:
          payload.unitPrice != null && payload.unitPrice > 0
            ? payload.unitPrice
            : null,
        checked: false,
        addedAt: todayISO,
        addedBy: prev.sync.memberName || 'Você',
      };
      return {
        ...prev,
        categories: mergeAvailableCategories(prev.categories, [resolvedCat]),
        extraItems: [...prev.extraItems, extra],
      };
    });
    showToast(`"${payload.name}" incluído na lista.`);
  };

  const handleToggleExtraCheck = (extraId: string) => {
    commitState((prev) => ({
      ...prev,
      extraItems: prev.extraItems.map((e) =>
        e.id === extraId ? { ...e, checked: !e.checked } : e
      ),
    }));
  };

  const handleChangeExtraQty = (extraId: string, qty: number) => {
    commitState((prev) => ({
      ...prev,
      extraItems: prev.extraItems.map((e) =>
        e.id === extraId ? { ...e, quantity: qty } : e
      ),
    }));
  };

  const handleUpdateExtraItem = (
    extraId: string,
    patch: Partial<Omit<ExtraShoppingItem, 'id'>>
  ) => {
    commitState((prev) => {
      const normalizedPatch =
        patch.category !== undefined
          ? {
              ...patch,
              category: canonicalizeCategory(patch.category, prev.categories),
            }
          : patch;
      return {
        ...prev,
        categories:
          normalizedPatch.category !== undefined
            ? mergeAvailableCategories(prev.categories, [normalizedPatch.category])
            : prev.categories,
        extraItems: prev.extraItems.map((e) =>
          e.id === extraId ? { ...e, ...normalizedPatch } : e
        ),
      };
    });
    showToast('Item avulso atualizado e sincronizado.');
  };

  const handleRemoveExtraItem = (extraId: string) => {
    const previousSnapshot = state;
    const target = state.extraItems.find((e) => e.id === extraId);
    commitState((prev) => ({
      ...prev,
      extraItems: prev.extraItems.filter((e) => e.id !== extraId),
    }));
    showToast(
      target ? `"${target.name}" removido.` : 'Item avulso removido.',
      previousSnapshot
    );
  };

  const handleAddCasualExpense = (
    payload: Omit<CasualExpense, 'id' | 'addedBy'>
  ) => {
    commitState((prev) => {
      const resolvedCat = canonicalizeCategory(
        payload.category ||
          inferCategoryFromName(payload.name, payload.marketName, prev.categories),
        prev.categories
      );
      const entry: CasualExpense = {
        ...payload,
        category: resolvedCat,
        id: generateId('cas'),
        addedBy: prev.sync.memberName || 'Você',
      };
      return {
        ...prev,
        categories: mergeAvailableCategories(prev.categories, [resolvedCat]),
        casualExpenses: [entry, ...prev.casualExpenses],
      };
    });
    showToast(`Gasto avulso "${payload.name}" salvo e sincronizado.`);
  };

  const handleUpdateCasualExpense = (
    id: string,
    patch: Partial<Omit<CasualExpense, 'id'>>
  ) => {
    commitState((prev) => {
      const normalizedPatch =
        patch.category !== undefined
          ? {
              ...patch,
              category: canonicalizeCategory(patch.category, prev.categories),
            }
          : patch;
      return {
        ...prev,
        categories:
          normalizedPatch.category !== undefined
            ? mergeAvailableCategories(prev.categories, [normalizedPatch.category])
            : prev.categories,
        casualExpenses: prev.casualExpenses.map((ce) =>
          ce.id === id ? { ...ce, ...normalizedPatch } : ce
        ),
      };
    });
    showToast('Gasto avulso atualizado e sincronizado.');
  };

  const handleDeleteCasualExpense = (id: string) => {
    const previousSnapshot = state;
    const target = state.casualExpenses.find((ce) => ce.id === id);
    commitState((prev) => ({
      ...prev,
      casualExpenses: prev.casualExpenses.filter((ce) => ce.id !== id),
      importedReceiptKeys: pruneImportedReceiptKeysByDeletedRecord(
        prev.importedReceiptKeys,
        {
          kind: 'casual',
          id,
          marketName: target?.marketName,
          date: target?.date,
        }
      ),
    }));
    showToast(
      target ? `"${target.name}" excluído.` : 'Gasto avulso excluído.',
      previousSnapshot
    );
  };

  const handleConvertExtraToCasual = (
    extraId: string,
    payload: {
      name: string;
      category: Category;
      quantity: number;
      unit: Unit;
      marketName: string;
      unitPrice: number;
      date: string;
    }
  ) => {
    commitState((prev) => {
      const resolvedCat = canonicalizeCategory(
        payload.category ||
          inferCategoryFromName(payload.name, payload.marketName, prev.categories),
        prev.categories
      );
      const entry: CasualExpense = {
        id: generateId('cas'),
        name: payload.name,
        category: resolvedCat,
        marketName: payload.marketName,
        quantity: payload.quantity,
        unit: payload.unit,
        unitPrice: payload.unitPrice,
        totalPrice: Math.round(payload.quantity * payload.unitPrice * 100) / 100,
        date: payload.date,
        addedBy: prev.sync.memberName || 'Você',
      };
      return {
        ...prev,
        categories: mergeAvailableCategories(prev.categories, [resolvedCat]),
        extraItems: prev.extraItems.filter((e) => e.id !== extraId),
        casualExpenses: [entry, ...prev.casualExpenses],
      };
    });
    showToast(`"${payload.name}" registrado no histórico financeiro.`);
  };

  const handleFinalizePurchase = () => {
    const autoIds = new Set(autoShoppingItems.map((i) => i.id));
    const checkedAutoIds = state.checkedPantryIds.filter((id) =>
      autoIds.has(id)
    );
    const checkedExtrasCount = state.extraItems.filter((e) => e.checked).length;
    const totalFinalized = checkedAutoIds.length + checkedExtrasCount;

    if (totalFinalized === 0) return;

    commitState((prev) => {
      const checkedSet = new Set(checkedAutoIds);
      const nextQuantities = { ...prev.pantryQuantities };
      checkedAutoIds.forEach((id) => delete nextQuantities[id]);
      const member = prev.sync.memberName || 'Você';

      const newPriceRecordsFromList: PriceRecord[] = [];
      const newCasualFromExtras: CasualExpense[] = [];

      const nextItems = prev.items.map((item) => {
        if (!checkedSet.has(item.id)) return item;
        const boughtQty =
          prev.pantryQuantities[item.id] ??
          (item.lastPurchaseQuantity > 0 ? item.lastPurchaseQuantity : 1);

        if (item.lastPaidPrice != null && item.lastPaidPrice > 0) {
          newPriceRecordsFromList.push({
            id: generateId('pr'),
            itemId: item.id,
            marketName: 'Lista de Compras',
            unitPrice: item.lastPaidPrice,
            quantity: boughtQty,
            date: todayISO,
            addedBy: member,
          });
        }

        const nextRefPrice =
          item.lastPaidPrice != null && item.lastPaidPrice > 0
            ? item.referencePrice != null && item.referencePrice > 0
              ? Math.min(item.referencePrice, item.lastPaidPrice)
              : item.lastPaidPrice
            : item.referencePrice ?? null;

        return {
          ...item,
          currentQuantity: boughtQty,
          lastPurchaseQuantity: boughtQty,
          lastPurchaseDate: todayISO,
          manuallyOutOfStock: false,
          referencePrice: nextRefPrice,
          history: [
            ...item.history,
            {
              id: generateId('pur'),
              date: todayISO,
              quantity: boughtQty,
              type: 'purchase' as const,
            },
          ],
        };
      });

      for (const ex of prev.extraItems) {
        if (ex.checked && ex.unitPrice != null && ex.unitPrice > 0) {
          newCasualFromExtras.push({
            id: generateId('cas'),
            name: ex.name,
            category: ex.category,
            marketName: ex.marketName?.trim() || 'Lista de Compras',
            quantity: ex.quantity > 0 ? ex.quantity : 1,
            unit: ex.unit,
            unitPrice: ex.unitPrice,
            totalPrice:
              Math.round((ex.quantity > 0 ? ex.quantity : 1) * ex.unitPrice * 100) /
              100,
            date: todayISO,
            addedBy: ex.addedBy || member,
          });
        }
      }

      return {
        ...prev,
        items: nextItems,
        extraItems: prev.extraItems.filter((e) => !e.checked),
        priceRecords: [...prev.priceRecords, ...newPriceRecordsFromList],
        casualExpenses: [...prev.casualExpenses, ...newCasualFromExtras],
        checkedPantryIds: prev.checkedPantryIds.filter(
          (id) => !checkedSet.has(id)
        ),
        pantryQuantities: nextQuantities,
      };
    });

    showToast(
      `Compra finalizada! ${totalFinalized} ${
        totalFinalized === 1 ? 'item reposto' : 'itens repostos'
      } no estoque.`
    );
  };

  const handleViewExistingReceipt = useCallback(
    (entry: ImportedReceiptEntry) => {
      setFocusedReceiptEntry(entry);
      setScannerOpen(false);
      setActiveTab('metricas');
    },
    []
  );

  // NFC-e Receipt Confirmation with 3-way Triage (restock, add_routine, casual, ignore) + Fuel routing
  const handleConfirmNfceReceipt = (draft: NfceReceiptDraft) => {
    const validLines = draft.items.filter((line) => line.rawName.trim());
    if (validLines.length === 0) return;

    const existingDuplicate = findDuplicateReceipt(
      {
        accessKey: draft.accessKey,
        sourceUrl: draft.sourceUrl,
      },
      latestStateRef.current.importedReceiptKeys
    );
    if (existingDuplicate) {
      showToast('Esta nota fiscal já foi lançada anteriormente nesta casa.');
      return;
    }

    const marketName = draft.marketName.trim() || 'Supermercado';
    const purchaseDate = draft.date || todayISO;
    const receiptIsFuel = isFuelReceiptDraft(draft);
    const hasActiveNonIgnoredLine = validLines.some(
      (l) => l.triageAction !== 'ignore'
    );
    const willCreateMaintenance =
      !receiptIsFuel &&
      hasActiveNonIgnoredLine &&
      (draft.createVehicleMaintenanceRecord ??
        isVehicleServiceReceiptDraft(draft));

    let restockedCount = 0;
    let addedRoutineCount = 0;
    let casualCount = 0;
    let fuelAddedCount = 0;
    let newlyIgnoredCount = 0;

    commitState((prev) => {
      let nextItems = [...prev.items];
      const newPriceRecords: PriceRecord[] = [];
      const newCasualExpenses: CasualExpense[] = [];
      const newFuelRecords: FuelRecord[] = [];
      const nextFuelRefs: FuelReferencePrices = { ...prev.fuelReferencePrices };
      const nextIgnored = [...prev.ignoredItems];
      const restockedIds = new Set<string>();
      const nextQuantities = { ...prev.pantryQuantities };
      const batchCategories = mergeAvailableCategories(
        prev.categories,
        validLines.map((l) => l.category)
      );

      const combinedVehicleSearchText = `${marketName} ${
        draft.detectedVehicleModel || ''
      } ${draft.detectedVehiclePlate || ''} ${validLines
        .filter((l) => l.triageAction !== 'ignore')
        .map((l) => l.rawName)
        .join(' ')}`.trim();

      const fallbackVehicle =
        prev.vehicles.find((v) => v.id === draft.vehicleId) ??
        matchVehicleFromHints(prev.vehicles, {
          plate: draft.detectedVehiclePlate || combinedVehicleSearchText,
          model: draft.detectedVehicleModel || combinedVehicleSearchText,
        }) ??
        prev.vehicles[0] ??
        null;
      const resolvedVehicleId = draft.vehicleId || fallbackVehicle?.id;
      const resolvedVehicleName = draft.vehicleName || fallbackVehicle?.name;

      for (const line of validLines) {
        const qty = Math.max(0.01, Number(line.quantity) || 1);
        const rawUnitPrice = Number(line.unitPrice);
        const parsedUnitPrice = Number.isFinite(rawUnitPrice) ? rawUnitPrice : 0;
        const unitPrice =
          line.triageAction === 'casual'
            ? parsedUnitPrice
            : Math.max(0, parsedUnitPrice);
        const resolvedCat = canonicalizeCategory(
          line.category ||
            inferCategoryFromName(line.rawName, marketName, batchCategories),
          batchCategories
        );

        if (
          receiptIsFuel &&
          line.triageAction !== 'ignore' &&
          isFuelProductLine(line.rawName, resolvedCat)
        ) {
          fuelAddedCount++;
          const fuelType = inferFuelTypeFromName(line.rawName);
          const totalAmount = Math.round(qty * unitPrice * 100) / 100;
          newFuelRecords.push({
            id: generateId('fuel'),
            date: purchaseDate,
            stationName: marketName,
            fuelType,
            pricePerLiter: unitPrice,
            liters: qty,
            totalAmount,
            odometerKm:
              draft.odometerKm != null && draft.odometerKm > 0
                ? Math.round(draft.odometerKm)
                : 0,
            vehicleId: resolvedVehicleId,
            vehicleName: resolvedVehicleName,
            createdAt: new Date().toISOString(),
          });

          const currentRef = nextFuelRefs[fuelType];
          if (
            unitPrice > 0 &&
            (currentRef == null || currentRef <= 0 || unitPrice < currentRef)
          ) {
            nextFuelRefs[fuelType] = unitPrice;
          }
          continue;
        }

        if (line.triageAction === 'restock' && line.matchedItemId) {
          const targetId = line.matchedItemId;
          restockedIds.add(targetId);
          delete nextQuantities[targetId];
          restockedCount++;

          nextItems = nextItems.map((item) => {
            if (item.id !== targetId) return item;
            const nextDate =
              purchaseDate >= item.lastPurchaseDate
                ? purchaseDate
                : item.lastPurchaseDate;

            const updatedLastPaid =
              unitPrice > 0 ? unitPrice : item.lastPaidPrice ?? null;
            const updatedRef =
              unitPrice > 0
                ? item.referencePrice != null && item.referencePrice > 0
                  ? Math.min(item.referencePrice, unitPrice)
                  : unitPrice
                : item.referencePrice ?? null;

            return {
              ...item,
              category: resolvedCat,
              currentQuantity: qty,
              lastPurchaseQuantity: qty,
              lastPurchaseDate: nextDate,
              manuallyOutOfStock: false,
              lastPaidPrice: updatedLastPaid,
              referencePrice: updatedRef,
              history: [
                ...item.history,
                {
                  id: generateId('nfce'),
                  date: purchaseDate,
                  quantity: qty,
                  type: 'purchase',
                },
              ],
            };
          });

          if (unitPrice > 0) {
            newPriceRecords.push({
              id: generateId('pr'),
              itemId: targetId,
              marketName,
              unitPrice,
              quantity: qty,
              date: purchaseDate,
              addedBy: prev.sync.memberName || 'Você',
            });
          }
        } else if (line.triageAction === 'add_routine') {
          const newId = generateId('item');
          restockedIds.add(newId);
          addedRoutineCount++;

          const formattedName =
            line.rawName.charAt(0).toUpperCase() +
            line.rawName.slice(1).toLowerCase();

          nextItems.unshift({
            id: newId,
            name: formattedName,
            category: resolvedCat,
            currentQuantity: qty,
            lastPurchaseQuantity: qty,
            unit: line.unit,
            lastPurchaseDate: purchaseDate,
            warningMarginDays: 3,
            initialEstimatedDays: 15,
            manuallyOutOfStock: false,
            referencePrice: unitPrice > 0 ? unitPrice : null,
            lastPaidPrice: unitPrice > 0 ? unitPrice : null,
            history: [
              {
                id: generateId('nfce'),
                date: purchaseDate,
                quantity: qty,
                type: 'purchase',
              },
            ],
          });

          if (unitPrice > 0) {
            newPriceRecords.push({
              id: generateId('pr'),
              itemId: newId,
              marketName,
              unitPrice,
              quantity: qty,
              date: purchaseDate,
              addedBy: prev.sync.memberName || 'Você',
            });
          }
        } else if (line.triageAction === 'casual') {
          casualCount++;
          const formattedName =
            line.rawName.charAt(0).toUpperCase() +
            line.rawName.slice(1).toLowerCase();

          newCasualExpenses.push({
            id: generateId('cas'),
            name: formattedName,
            category: resolvedCat,
            marketName,
            quantity: qty,
            unit: line.unit,
            unitPrice,
            totalPrice: Math.round(qty * unitPrice * 100) / 100,
            date: purchaseDate,
            addedBy: prev.sync.memberName || 'Você',
          });
        } else if (line.triageAction === 'ignore') {
          const norm = normalizeProductName(line.rawName);
          const exists = nextIgnored.some((ig) => ig.normalizedName === norm);
          if (!exists && norm) {
            newlyIgnoredCount++;
            const formattedName =
              line.rawName.charAt(0).toUpperCase() +
              line.rawName.slice(1).toLowerCase();
            nextIgnored.unshift({
              id: generateId('ign'),
              name: formattedName,
              normalizedName: norm,
              category: resolvedCat,
              unit: line.unit,
              ignoredAt: todayISO,
            });
          }
        }
      }

      // Remove matching extra shopping list items only for restocked/routine lines
      const stockedNamesLower = validLines
        .filter(
          (l) => l.triageAction === 'restock' || l.triageAction === 'add_routine'
        )
        .map((l) => l.rawName.toLowerCase());

      const nextExtras = prev.extraItems.filter(
        (ex) =>
          !stockedNamesLower.some((ln) => ln.includes(ex.name.toLowerCase()))
      );

      const identity = resolveReceiptIdentity({
        accessKey: draft.accessKey,
        sourceUrl: draft.sourceUrl,
      });

      const computedTotal =
        Math.round(
          validLines.reduce((acc, line) => {
            if (line.triageAction === 'ignore') return acc;
            const qty = Math.max(0.01, Number(line.quantity) || 1);
            const rawUnitPrice = Number(line.unitPrice);
            const parsedUnitPrice = Number.isFinite(rawUnitPrice)
              ? rawUnitPrice
              : 0;
            const unitPrice =
              line.triageAction === 'casual'
                ? parsedUnitPrice
                : Math.max(0, parsedUnitPrice);
            return acc + qty * unitPrice;
          }, 0) * 100
        ) / 100;

      const nextImportedReceiptKeys = identity.canonicalKey
        ? [
            {
              key: identity.canonicalKey,
              accessKey: identity.accessKey,
              normalizedUrl: identity.normalizedUrl,
              marketName,
              date: purchaseDate,
              totalAmount: computedTotal,
              importedAt: new Date().toISOString(),
              importedBy: prev.sync.memberName || 'Você',
              priceRecordIds: newPriceRecords.map((p) => p.id),
              casualExpenseIds: newCasualExpenses.map((c) => c.id),
              fuelRecordIds: newFuelRecords.map((f) => f.id),
            },
            ...prev.importedReceiptKeys.filter(
              (entry) => entry.key !== identity.canonicalKey
            ),
          ]
        : prev.importedReceiptKeys;

      const nfceOdo =
        draft.odometerKm != null && draft.odometerKm > 0
          ? Math.round(draft.odometerKm)
          : 0;
      const shouldUpdateOdo =
        nfceOdo > 0 &&
        !!resolvedVehicleId &&
        (newFuelRecords.length > 0 ||
          Boolean(draft.isVehicleService) ||
          Boolean(draft.createVehicleMaintenanceRecord));

      const nextVehiclesFromNfce = shouldUpdateOdo
        ? prev.vehicles.map((v) =>
            v.id === resolvedVehicleId && nfceOdo > (v.odometerKm ?? 0)
              ? { ...v, odometerKm: nfceOdo }
              : v
          )
        : prev.vehicles;

      let nextVehicleMaintenances = prev.vehicleMaintenances;
      if (willCreateMaintenance && resolvedVehicleId) {
        const activeLines = validLines.filter((l) => l.triageAction !== 'ignore');
        const combinedLineNames = activeLines.map((l) => l.rawName).join(' · ');
        const inferredType = inferMaintenanceTypeFromText(
          `${marketName} ${combinedLineNames}`
        );
        const effectiveOdo =
          nfceOdo > 0
            ? nfceOdo
            : getLatestVehicleOdometer(
                resolvedVehicleId,
                nextVehiclesFromNfce,
                [...newFuelRecords, ...prev.fuelRecords],
                prev.vehicleMaintenances
              );
        const suggestedDue = suggestNextMaintenanceDue(
          inferredType,
          purchaseDate,
          effectiveOdo
        );
        const sourceExpenseIds = [
          ...newCasualExpenses.map((c) => c.id),
          ...newPriceRecords.map((p) => p.id),
        ];

        const maintenanceEntry: VehicleMaintenance = {
          id: generateId('vmaint'),
          vehicleId: resolvedVehicleId,
          vehicleName: resolvedVehicleName,
          type: inferredType,
          date: purchaseDate,
          odometerKm: effectiveOdo,
          nextDueKm: suggestedDue.nextDueKm,
          nextDueDate: suggestedDue.nextDueDate,
          workshop: marketName,
          notes: combinedLineNames.slice(0, 220),
          amount: computedTotal,
          skipFinanceTotal: true,
          sourceExpenseIds:
            sourceExpenseIds.length > 0 ? sourceExpenseIds : undefined,
          createdAt: new Date().toISOString(),
        };
        nextVehicleMaintenances = [maintenanceEntry, ...prev.vehicleMaintenances];
      }

      return {
        ...prev,
        categories: mergeAvailableCategories(
          batchCategories,
          nextItems.map((i) => i.category),
          newCasualExpenses.map((c) => c.category),
          nextIgnored.map((ig) => ig.category)
        ),
        items: nextItems,
        extraItems: nextExtras,
        priceRecords: [...prev.priceRecords, ...newPriceRecords],
        casualExpenses: [...prev.casualExpenses, ...newCasualExpenses],
        fuelRecords: [...newFuelRecords, ...prev.fuelRecords],
        fuelReferencePrices: nextFuelRefs,
        vehicles: nextVehiclesFromNfce,
        vehicleMaintenances: nextVehicleMaintenances,
        ignoredItems: nextIgnored,
        importedReceiptKeys: nextImportedReceiptKeys,
        checkedPantryIds: prev.checkedPantryIds.filter(
          (id) => !restockedIds.has(id)
        ),
        pantryQuantities: nextQuantities,
      };
    });

    const summaryParts: string[] = [];
    if (fuelAddedCount > 0) {
      summaryParts.push(
        `${fuelAddedCount} abastecimento${fuelAddedCount > 1 ? 's' : ''}`
      );
    }
    if (willCreateMaintenance) {
      summaryParts.push('1 manutenção em Veículos');
    }
    if (restockedCount > 0) summaryParts.push(`${restockedCount} reposto(s)`);
    if (addedRoutineCount > 0)
      summaryParts.push(`${addedRoutineCount} na rotina`);
    if (casualCount > 0) summaryParts.push(`${casualCount} avulso(s)`);
    if (newlyIgnoredCount > 0)
      summaryParts.push(`${newlyIgnoredCount} ignorado(s)`);

    showToast(
      `Nota "${marketName}" salva: ${
        summaryParts.join(', ') || 'concluída'
      }.`
    );
  };

  // Fuel handlers
  const handleAddFuelRecord = (
    payload: Omit<FuelRecord, 'id' | 'createdAt'>,
    receiptIdentity?: {
      accessKey?: string | null;
      sourceUrl?: string | null;
    } | null
  ) => {
    if (receiptIdentity) {
      const dup = findDuplicateReceipt(
        receiptIdentity,
        latestStateRef.current.importedReceiptKeys
      );
      if (dup) {
        showToast('Esta nota fiscal já foi lançada anteriormente nesta casa.');
        return;
      }
    }

    const newRecord: FuelRecord = {
      ...payload,
      id: generateId('fuel'),
      createdAt: new Date().toISOString(),
    };

    commitState((prev) => {
      const currentRef = prev.fuelReferencePrices[payload.fuelType];
      const nextRef =
        currentRef == null ||
        currentRef <= 0 ||
        payload.pricePerLiter < currentRef
          ? payload.pricePerLiter
          : currentRef;

      const resolved = receiptIdentity
        ? resolveReceiptIdentity(receiptIdentity)
        : { canonicalKey: null, accessKey: null, normalizedUrl: null };

      const nextImportedReceiptKeys = resolved.canonicalKey
        ? [
            {
              key: resolved.canonicalKey,
              accessKey: resolved.accessKey,
              normalizedUrl: resolved.normalizedUrl,
              marketName: payload.stationName,
              date: payload.date,
              totalAmount: payload.totalAmount,
              importedAt: new Date().toISOString(),
              importedBy: prev.sync.memberName || 'Você',
              priceRecordIds: [],
              casualExpenseIds: [],
              fuelRecordIds: [newRecord.id],
            },
            ...prev.importedReceiptKeys.filter(
              (entry) => entry.key !== resolved.canonicalKey
            ),
          ]
        : prev.importedReceiptKeys;

      const recordOdo = payload.odometerKm > 0 ? Math.round(payload.odometerKm) : 0;
      const nextVehicles =
        recordOdo > 0 && payload.vehicleId
          ? prev.vehicles.map((v) =>
              v.id === payload.vehicleId && recordOdo > (v.odometerKm ?? 0)
                ? { ...v, odometerKm: recordOdo }
                : v
            )
          : prev.vehicles;

      return {
        ...prev,
        fuelRecords: [newRecord, ...prev.fuelRecords],
        fuelReferencePrices: {
          ...prev.fuelReferencePrices,
          [payload.fuelType]: nextRef,
        },
        vehicles: nextVehicles,
        importedReceiptKeys: nextImportedReceiptKeys,
      };
    });

    showToast(
      `Abastecimento de ${payload.fuelType} registrado (${payload.liters.toFixed(
        1
      )} L).`
    );
  };

  const handleDeleteFuelRecord = (recordId: string) => {
    const previousSnapshot = state;
    const target = state.fuelRecords.find((r) => r.id === recordId);

    commitState((prev) => {
      const nextFuelRecords = prev.fuelRecords.filter((r) => r.id !== recordId);
      const nextRefs = { ...prev.fuelReferencePrices };

      if (target) {
        const currentRef = nextRefs[target.fuelType];
        if (
          currentRef != null &&
          Math.abs(currentRef - target.pricePerLiter) < 0.001
        ) {
          const sameTypePrices = nextFuelRecords
            .filter((r) => r.fuelType === target.fuelType && r.pricePerLiter > 0)
            .map((r) => r.pricePerLiter);
          if (sameTypePrices.length > 0) {
            nextRefs[target.fuelType] = Math.min(...sameTypePrices);
          } else {
            delete nextRefs[target.fuelType];
          }
        }
      }

      return {
        ...prev,
        fuelRecords: nextFuelRecords,
        fuelReferencePrices: nextRefs,
        importedReceiptKeys: pruneImportedReceiptKeysByDeletedRecord(
          prev.importedReceiptKeys,
          {
            kind: 'fuel',
            id: recordId,
            marketName: target?.stationName,
            date: target?.date,
          }
        ),
      };
    });

    showToast(
      target
        ? `Abastecimento em "${target.stationName}" excluído.`
        : 'Registro de abastecimento excluído.',
      previousSnapshot
    );
  };

  const handleDeletePriceRecord = (priceRecordId: string) => {
    const previousSnapshot = state;
    const target = state.priceRecords.find((p) => p.id === priceRecordId);
    if (!target) return;

    const householdId = state.sync.householdId;
    const memberName = state.sync.memberName || 'Você';

    commitState((prev) => {
      const nextPriceRecords = prev.priceRecords.filter(
        (p) => p.id !== priceRecordId
      );
      const remainingForItem = nextPriceRecords
        .filter((p) => p.itemId === target.itemId && p.unitPrice > 0)
        .sort((a, b) => a.date.localeCompare(b.date));

      const nextLastPaid =
        remainingForItem.length > 0
          ? remainingForItem[remainingForItem.length - 1].unitPrice
          : null;
      const nextRef =
        remainingForItem.length > 0
          ? Math.min(...remainingForItem.map((r) => r.unitPrice))
          : null;

      return {
        ...prev,
        priceRecords: nextPriceRecords,
        items: prev.items.map((item) =>
          item.id === target.itemId
            ? {
                ...item,
                lastPaidPrice: nextLastPaid,
                referencePrice: nextRef,
              }
            : item
        ),
        importedReceiptKeys: pruneImportedReceiptKeysByDeletedRecord(
          prev.importedReceiptKeys,
          {
            kind: 'price',
            id: priceRecordId,
            marketName: target.marketName,
            date: target.date,
          }
        ),
      };
    });

    if (
      supabaseEnabled &&
      householdId &&
      !isLoadingHouseholdRef.current &&
      isHouseholdConfirmedRef.current
    ) {
      const delEpoch = householdSessionEpochRef.current;
      syncChainRef.current = syncChainRef.current
        .catch(() => {})
        .then(async () => {
          if (
            householdSessionEpochRef.current !== delEpoch ||
            latestStateRef.current.sync.householdId !== householdId
          ) {
            return;
          }
          const res = await deleteRemotePriceRecord(
            householdId,
            priceRecordId,
            memberName
          );
          if (!res.ok && res.error) {
            setSyncError(res.error);
            showToast(res.error);
          }
        });
    }

    const itemName = state.items.find((i) => i.id === target.itemId)?.name;
    showToast(
      itemName
        ? `Lançamento de "${itemName}" (${target.marketName}) excluído.`
        : 'Lançamento de compra excluído.',
      previousSnapshot
    );
  };

  const handleDeletePurchaseGroup = (payload: {
    establishment: string;
    date: string;
    priceRecordIds: string[];
    casualExpenseIds: string[];
    fuelRecordIds: string[];
    maintenanceIds?: string[];
    documentIds?: string[];
  }) => {
    const previousSnapshot = state;
    const priceSet = new Set(payload.priceRecordIds);
    const casualSet = new Set(payload.casualExpenseIds);
    const fuelSet = new Set(payload.fuelRecordIds);
    const maintenanceSet = new Set(payload.maintenanceIds ?? []);
    const documentSet = new Set(payload.documentIds ?? []);
    const targetMarketNorm = payload.establishment.trim().toLowerCase();

    const householdId = state.sync.householdId;
    const memberName = state.sync.memberName || 'Você';

    commitState((prev) => {
      const affectedItemIds = new Set(
        prev.priceRecords
          .filter((p) => priceSet.has(p.id))
          .map((p) => p.itemId)
      );
      const nextPriceRecords = prev.priceRecords.filter(
        (p) => !priceSet.has(p.id)
      );
      const nextCasualExpenses = prev.casualExpenses.filter(
        (c) => !casualSet.has(c.id)
      );
      const nextFuelRecords = prev.fuelRecords.filter(
        (f) => !fuelSet.has(f.id)
      );
      const nextMaintenances = prev.vehicleMaintenances.filter(
        (m) => !maintenanceSet.has(m.id)
      );
      const nextDocuments = prev.vehicleDocuments.filter(
        (d) => !documentSet.has(d.id)
      );

      const nextItems = prev.items.map((item) => {
        if (!affectedItemIds.has(item.id)) return item;
        const remainingForItem = nextPriceRecords
          .filter((p) => p.itemId === item.id && p.unitPrice > 0)
          .sort((a, b) => a.date.localeCompare(b.date));
        return {
          ...item,
          lastPaidPrice:
            remainingForItem.length > 0
              ? remainingForItem[remainingForItem.length - 1].unitPrice
              : null,
          referencePrice:
            remainingForItem.length > 0
              ? Math.min(...remainingForItem.map((r) => r.unitPrice))
              : null,
        };
      });

      const nextFuelRefs = { ...prev.fuelReferencePrices };
      const affectedFuelTypes = new Set(
        prev.fuelRecords
          .filter((f) => fuelSet.has(f.id))
          .map((f) => f.fuelType)
      );
      for (const fType of affectedFuelTypes) {
        const prices = nextFuelRecords
          .filter((r) => r.fuelType === fType && r.pricePerLiter > 0)
          .map((r) => r.pricePerLiter);
        if (prices.length > 0) {
          nextFuelRefs[fType] = Math.min(...prices);
        } else {
          delete nextFuelRefs[fType];
        }
      }

      const nextImportedReceiptKeys = prev.importedReceiptKeys.filter((entry) => {
        const hasPriceMatch = (entry.priceRecordIds ?? []).some((id) =>
          priceSet.has(id)
        );
        const hasCasualMatch = (entry.casualExpenseIds ?? []).some((id) =>
          casualSet.has(id)
        );
        const hasFuelMatch = (entry.fuelRecordIds ?? []).some((id) =>
          fuelSet.has(id)
        );
        const hasMetadataMatch =
          entry.date === payload.date &&
          entry.marketName.trim().toLowerCase() === targetMarketNorm;

        return !(
          hasPriceMatch ||
          hasCasualMatch ||
          hasFuelMatch ||
          hasMetadataMatch
        );
      });

      return {
        ...prev,
        items: nextItems,
        priceRecords: nextPriceRecords,
        casualExpenses: nextCasualExpenses,
        fuelRecords: nextFuelRecords,
        vehicleMaintenances: nextMaintenances,
        vehicleDocuments: nextDocuments,
        fuelReferencePrices: nextFuelRefs,
        importedReceiptKeys: nextImportedReceiptKeys,
      };
    });

    if (
      supabaseEnabled &&
      householdId &&
      payload.priceRecordIds.length > 0 &&
      !isLoadingHouseholdRef.current &&
      isHouseholdConfirmedRef.current
    ) {
      const delEpoch = householdSessionEpochRef.current;
      syncChainRef.current = syncChainRef.current
        .catch(() => {})
        .then(async () => {
          if (
            householdSessionEpochRef.current !== delEpoch ||
            latestStateRef.current.sync.householdId !== householdId
          ) {
            return;
          }
          for (const prId of payload.priceRecordIds) {
            await deleteRemotePriceRecord(householdId, prId, memberName);
          }
        });
    }

    if (
      focusedReceiptEntry &&
      focusedReceiptEntry.date === payload.date &&
      focusedReceiptEntry.marketName.trim().toLowerCase() === targetMarketNorm
    ) {
      setFocusedReceiptEntry(null);
    }

    showToast(
      `Compra em "${payload.establishment}" excluída e chave da nota liberada.`,
      previousSnapshot
    );
  };

  const handleDeleteHistoryRecord = (itemId: string, historyId: string) => {
    const previousSnapshot = state;
    const targetItem = state.items.find((i) => i.id === itemId);
    if (!targetItem) return;

    const householdId = state.sync.householdId;
    const memberName = state.sync.memberName || 'Você';

    commitState((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== itemId) return item;
        const nextHistory = item.history.filter((h) => h.id !== historyId);
        const remainingPurchases = nextHistory
          .filter((h) => h.type === 'purchase')
          .sort((a, b) => a.date.localeCompare(b.date));
        const latestPurchase =
          remainingPurchases.length > 0
            ? remainingPurchases[remainingPurchases.length - 1]
            : null;

        return {
          ...item,
          lastPurchaseDate: latestPurchase
            ? latestPurchase.date
            : item.lastPurchaseDate,
          lastPurchaseQuantity:
            latestPurchase && latestPurchase.quantity > 0
              ? latestPurchase.quantity
              : item.lastPurchaseQuantity,
          history: nextHistory,
        };
      }),
    }));

    if (
      supabaseEnabled &&
      householdId &&
      !isLoadingHouseholdRef.current &&
      isHouseholdConfirmedRef.current
    ) {
      const delEpoch = householdSessionEpochRef.current;
      syncChainRef.current = syncChainRef.current
        .catch(() => {})
        .then(async () => {
          if (
            householdSessionEpochRef.current !== delEpoch ||
            latestStateRef.current.sync.householdId !== householdId
          ) {
            return;
          }
          const res = await deleteRemotePurchaseHistoryRecord(
            householdId,
            historyId,
            memberName
          );
          if (!res.ok && res.error) {
            setSyncError(res.error);
            showToast(res.error);
          }
        });
    }

    showToast(
      `Registro do histórico de "${targetItem.name}" excluído.`,
      previousSnapshot
    );
  };

  const handleUpdateFuelReferencePrice = (
    fuelType: FuelType,
    price: number | null
  ) => {
    commitState((prev) => ({
      ...prev,
      fuelReferencePrices: {
        ...prev.fuelReferencePrices,
        [fuelType]: price,
      },
    }));
    showToast(`Preço de referência (${fuelType}) atualizado.`);
  };

  const handleUpdateFuelRecordOdometer = (
    recordId: string,
    odometerKm: number
  ) => {
    const cleanOdo = Math.max(0, Math.round(odometerKm));
    commitState((prev) => {
      const targetRecord = prev.fuelRecords.find((r) => r.id === recordId);
      const nextVehicles =
        cleanOdo > 0 && targetRecord?.vehicleId
          ? prev.vehicles.map((v) =>
              v.id === targetRecord.vehicleId && cleanOdo > (v.odometerKm ?? 0)
                ? { ...v, odometerKm: cleanOdo }
                : v
            )
          : prev.vehicles;

      return {
        ...prev,
        fuelRecords: prev.fuelRecords.map((r) =>
          r.id === recordId ? { ...r, odometerKm: cleanOdo } : r
        ),
        vehicles: nextVehicles,
      };
    });
    showToast('Odômetro atualizado e consumo recalculado.');
  };

  const handleSaveVehicles = (nextVehicles: Vehicle[]) => {
    const cleaned: Vehicle[] = nextVehicles
      .map((v) => ({
        id: v.id,
        name: v.name.trim(),
        plate: v.plate?.trim() ? v.plate.trim().toUpperCase() : undefined,
        year: v.year?.trim() ? v.year.trim() : undefined,
        odometerKm:
          v.odometerKm != null && v.odometerKm > 0
            ? Math.round(v.odometerKm)
            : undefined,
      }))
      .filter((v) => v.name.length > 0);
    const finalVehicles = cleaned;

    commitState((prev) => {
      const byId = new Map(finalVehicles.map((v) => [v.id, v]));
      return {
        ...prev,
        vehicles: finalVehicles,
        fuelRecords: prev.fuelRecords.map((r) => {
          if (!r.vehicleId) return r;
          const updated = byId.get(r.vehicleId);
          return updated ? { ...r, vehicleName: updated.name } : r;
        }),
        vehicleMaintenances: prev.vehicleMaintenances.map((m) => {
          const updated = byId.get(m.vehicleId);
          return updated ? { ...m, vehicleName: updated.name } : m;
        }),
        vehicleDocuments: prev.vehicleDocuments.map((d) => {
          if (!d.vehicleId) return d;
          const updated = byId.get(d.vehicleId);
          return updated ? { ...d, vehicleName: updated.name } : d;
        }),
      };
    });
    showToast('Veículos da casa atualizados e sincronizados.');
  };

  // Vehicle maintenance & document handlers
  const handleAddVehicleMaintenance = (
    payload: Omit<VehicleMaintenance, 'id' | 'createdAt'>
  ) => {
    const newMaintenance: VehicleMaintenance = {
      ...payload,
      id: generateId('maint'),
      createdAt: new Date().toISOString(),
    };

    commitState((prev) => {
      const maintOdo = payload.odometerKm > 0 ? Math.round(payload.odometerKm) : 0;
      const nextVehicles =
        maintOdo > 0
          ? prev.vehicles.map((v) =>
              v.id === payload.vehicleId && maintOdo > (v.odometerKm ?? 0)
                ? { ...v, odometerKm: maintOdo }
                : v
            )
          : prev.vehicles;

      return {
        ...prev,
        vehicleMaintenances: [newMaintenance, ...prev.vehicleMaintenances],
        vehicles: nextVehicles,
      };
    });

    showToast(
      `${payload.type} (${payload.vehicleName || 'Veículo'}) registrado e sincronizado.`
    );
  };

  const handleDeleteVehicleMaintenance = (maintenanceId: string) => {
    const previousSnapshot = state;
    const target = state.vehicleMaintenances.find((m) => m.id === maintenanceId);
    commitState((prev) => ({
      ...prev,
      vehicleMaintenances: prev.vehicleMaintenances.filter(
        (m) => m.id !== maintenanceId
      ),
    }));
    showToast(
      target
        ? `Manutenção "${target.type}" (${target.vehicleName || 'Veículo'}) excluída.`
        : 'Manutenção excluída.',
      previousSnapshot
    );
  };

  const handleAddVehicleDocument = (
    payload: Omit<VehicleDocument, 'id' | 'createdAt'>
  ) => {
    const newDoc: VehicleDocument = {
      ...payload,
      id: generateId('vdoc'),
      createdAt: new Date().toISOString(),
    };
    commitState((prev) => ({
      ...prev,
      vehicleDocuments: [newDoc, ...prev.vehicleDocuments],
    }));
    showToast(
      `${payload.docType} (${payload.vehicleName || 'Motorista'}) salvo.`
    );
  };

  const handleUpdateVehicleDocument = (
    docId: string,
    patch: Partial<Omit<VehicleDocument, 'id'>>
  ) => {
    commitState((prev) => ({
      ...prev,
      vehicleDocuments: prev.vehicleDocuments.map((d) =>
        d.id === docId ? { ...d, ...patch } : d
      ),
    }));
    if (patch.paid !== undefined) {
      showToast(
        patch.paid
          ? 'Obrigação marcada como paga.'
          : 'Obrigação reaberta para acompanhamento.'
      );
    }
  };

  const handleDeleteVehicleDocument = (docId: string) => {
    const previousSnapshot = state;
    const target = state.vehicleDocuments.find((d) => d.id === docId);
    commitState((prev) => ({
      ...prev,
      vehicleDocuments: prev.vehicleDocuments.filter((d) => d.id !== docId),
    }));
    showToast(
      target
        ? `${target.docType} (${target.vehicleName || 'Motorista'}) excluído.`
        : 'Documento excluído.',
      previousSnapshot
    );
  };

  // Backup handlers
  const handleExportBackup = (): BackupPayload => ({
    version: 6,
    exportedAt: new Date().toISOString(),
    items: state.items,
    extraItems: state.extraItems,
    priceRecords: state.priceRecords,
    ignoredItems: state.ignoredItems,
    casualExpenses: state.casualExpenses,
    fuelRecords: state.fuelRecords,
    fuelReferencePrices: state.fuelReferencePrices,
    vehicles: state.vehicles,
    vehicleMaintenances: state.vehicleMaintenances,
    vehicleDocuments: state.vehicleDocuments,
    categories: availableCategories,
    importedReceiptKeys: state.importedReceiptKeys,
  });

  const handleImportBackup = (payload: BackupPayload) => {
    const nextExtras = Array.isArray(payload.extraItems)
      ? payload.extraItems
      : [];
    const nextIgnored = Array.isArray(payload.ignoredItems)
      ? payload.ignoredItems
      : state.ignoredItems;
    const nextCasual = Array.isArray(payload.casualExpenses)
      ? payload.casualExpenses
      : state.casualExpenses;

    commitState((prev) => ({
      ...prev,
      items: payload.items,
      extraItems: nextExtras,
      priceRecords: Array.isArray(payload.priceRecords)
        ? payload.priceRecords
        : prev.priceRecords,
      ignoredItems: nextIgnored,
      casualExpenses: nextCasual,
      fuelRecords: Array.isArray(payload.fuelRecords)
        ? payload.fuelRecords
        : prev.fuelRecords,
      fuelReferencePrices:
        payload.fuelReferencePrices &&
        typeof payload.fuelReferencePrices === 'object'
          ? { ...prev.fuelReferencePrices, ...payload.fuelReferencePrices }
          : prev.fuelReferencePrices,
      vehicles:
        Array.isArray(payload.vehicles)
          ? payload.vehicles
          : prev.vehicles,
      vehicleMaintenances: Array.isArray(payload.vehicleMaintenances)
        ? payload.vehicleMaintenances
        : prev.vehicleMaintenances,
      vehicleDocuments: Array.isArray(payload.vehicleDocuments)
        ? payload.vehicleDocuments
        : prev.vehicleDocuments,
      categories: mergeAvailableCategories(
        Array.isArray(payload.categories) ? payload.categories : [],
        payload.items.map((i) => i.category),
        nextExtras.map((e) => e.category),
        nextCasual.map((c) => c.category),
        nextIgnored.map((ig) => ig.category)
      ),
      importedReceiptKeys: Array.isArray(payload.importedReceiptKeys)
        ? payload.importedReceiptKeys
        : prev.importedReceiptKeys,
      checkedPantryIds: [],
      pantryQuantities: {},
    }));
    showToast(`Backup restaurado (${payload.items.length} itens).`);
  };

  const handleResetDemo = () => {
    const today = getTodayISO();
    const uniqueSuffix = `${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 7)}`;
    const itemIdMap = new Map<string, string>();
    const seedItems = createSeedItems(today).map((item) => {
      const nextId = `${item.id}-${uniqueSuffix}`;
      itemIdMap.set(item.id, nextId);
      return {
        ...item,
        id: nextId,
        history: item.history.map((h) => ({
          ...h,
          id: `${h.id}-${uniqueSuffix}`,
        })),
      };
    });
    const seedPrices = createSeedPriceRecords(today).map((pr) => ({
      ...pr,
      id: `${pr.id}-${uniqueSuffix}`,
      itemId: itemIdMap.get(pr.itemId) || pr.itemId,
    }));
    commitState((prev) => ({
      ...prev,
      items: seedItems,
      extraItems: [],
      priceRecords: seedPrices,
      ignoredItems: [],
      casualExpenses: [],
      fuelRecords: [],
      fuelReferencePrices: {},
      vehicles: [],
      vehicleMaintenances: [],
      vehicleDocuments: [],
      categories: mergeAvailableCategories(seedItems.map((i) => i.category)),
      importedReceiptKeys: [],
      checkedPantryIds: [],
      pantryQuantities: {},
    }));
    showToast('Itens iniciais e comparativo de preços restaurados.');
  };

  const navItems: Array<{
    id: AppTab;
    label: string;
    shortLabel: string;
    icon: typeof LayoutGrid;
    badge?: number;
  }> = [
    { id: 'painel', label: 'Painel', shortLabel: 'Painel', icon: LayoutGrid },
    {
      id: 'compras',
      label: 'Lista de Compras',
      shortLabel: 'Compras',
      icon: ShoppingCart,
      badge: shoppingCount,
    },
    { id: 'despensa', label: 'Despensa', shortLabel: 'Despensa', icon: Package },
    {
      id: 'combustivel',
      label: 'Veículos',
      shortLabel: 'Veículos',
      icon: Car,
      badge:
        urgentVehicleAlerts.length > 0 ? urgentVehicleAlerts.length : undefined,
    },
    { id: 'metricas', label: 'Finanças', shortLabel: 'Finanças', icon: Wallet },
  ];

  if (sessionStatus === 'checking') {
    return (
      <div className="min-h-dvh w-full max-w-full overflow-x-hidden bg-[#F8FAFC] flex items-center justify-center px-4">
        <div className="p-6 rounded-2xl bg-white border border-slate-200/80 shadow-xs text-center space-y-2 max-w-xs w-full">
          <div className="w-8 h-8 border-2 border-[#059669] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-bold text-slate-900">
            Verificando acesso à casa...
          </p>
          <p className="text-xs text-slate-500">
            Validando código e PIN salvos neste dispositivo.
          </p>
        </div>
      </div>
    );
  }

  const activeLinkedHouse = linkedHouseholds.find(
    (h) =>
      (state.sync.householdId && h.id === state.sync.householdId) ||
      (!state.sync.householdId &&
        state.sync.inviteCode &&
        h.invite_code === state.sync.inviteCode)
  );
  const activeHouseDisplayName =
    activeLinkedHouse?.label || state.sync.inviteCode || 'Escolher Casa';

  const openSyncWithMode = (mode: 'join' | 'create' | null) => {
    setHeaderSwitcherOpen(false);
    if (!isPremium) {
      if (mode === 'create') {
        openPremiumModal('annual', 'multi_house');
        return;
      }
      if (mode === 'join' && linkedHouseholds.length >= freeHouseholdLimit) {
        openPremiumModal('annual', 'multi_house');
        return;
      }
    }
    setSyncInitialAddMode(mode);
    setSyncOpen(true);
  };

  if (sessionStatus === 'pin_change_required') {
    return (
      <ForcePinChangeModal
        open={true}
        inviteCode={state.sync.inviteCode}
        houseLabel={activeHouseDisplayName}
        isSaving={isSyncing}
        onSaveNewPin={handleSaveForcedPersonalPin}
      />
    );
  }

  if (sessionStatus === 'login_required') {
    return (
      <>
        <HouseholdLoginScreen
          initialMemberName={state.sync.memberName}
          initialInviteCode={loginPromptCode}
          reasonMessage={loginReasonMessage}
          isSubmitting={isSyncing}
          isPremium={isPremium}
          linkedHouseholdsCount={linkedHouseholds.length}
          onOpenPremium={() => openPremiumModal('annual', 'multi_house')}
          onConnectHousehold={handleConnectHousehold}
          onContinueLocal={handleContinueLocalFromLogin}
          onOpenAdmin={() => setAdminOpen(true)}
        />
        <SuperAdminModal
          open={adminOpen}
          onClose={() => setAdminOpen(false)}
          activeHouseholdId={state.sync.householdId}
          onHouseholdMutated={handleAdminHouseholdMutated}
        />
      </>
    );
  }

  const renderQuickHouseDropdown = (align: 'left' | 'right') => (
    <div
      className={`absolute top-full mt-2 w-72 rounded-2xl bg-white border border-slate-200 shadow-xl p-2 space-y-1.5 z-50 ${
        align === 'right' ? 'right-0' : 'left-0'
      }`}
    >
      <div className="px-2.5 py-1 flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
          Minhas Casas neste Aparelho
        </span>
        <span className="text-[11px] font-mono text-slate-400">
          {linkedHouseholds.length}
        </span>
      </div>

      {linkedHouseholds.length > 0 ? (
        <div className="max-h-52 overflow-y-auto space-y-1">
          {linkedHouseholds.map((house) => {
            const isActive =
              state.sync.householdId === house.id ||
              (!state.sync.householdId &&
                state.sync.inviteCode === house.invite_code);
            return (
              <button
                key={house.id}
                type="button"
                disabled={isSyncing}
                onClick={() => void handleSwitchLinkedHousehold(house)}
                className={`w-full px-2.5 py-2 rounded-xl text-left flex items-center justify-between gap-2 transition-colors ${
                  isActive
                    ? 'bg-emerald-50 text-[#059669] border border-emerald-200'
                    : 'hover:bg-slate-50 text-slate-800 border border-transparent'
                }`}
              >
                <div className="min-w-0">
                  <span className="block text-xs font-bold truncate">
                    {house.label}
                  </span>
                  {house.label !== house.invite_code && (
                    <span className="block text-[10px] font-mono text-slate-500">
                      {house.invite_code}
                    </span>
                  )}
                </div>
                {isActive && <Check className="w-4 h-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="px-2.5 py-1.5 text-xs text-slate-500">
          Nenhuma casa conectada neste aparelho ainda.
        </p>
      )}

      <div className="border-t border-slate-100 pt-1.5 space-y-1">
        <button
          type="button"
          onClick={() => openSyncWithMode('join')}
          className="w-full min-h-[38px] px-2.5 rounded-xl text-xs font-semibold text-slate-800 hover:bg-slate-50 flex items-center gap-2 transition-colors"
        >
          <LogIn className="w-3.5 h-3.5 text-[#059669] shrink-0" />
          <span>+ Entrar em Outra Casa (Código + PIN)</span>
        </button>
        <button
          type="button"
          onClick={() => openSyncWithMode('create')}
          className="w-full min-h-[38px] px-2.5 rounded-xl text-xs font-semibold text-[#059669] hover:bg-emerald-50 flex items-center gap-2 transition-colors"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>+ Criar Nova Casa</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setHeaderSwitcherOpen(false);
            setSyncInitialAddMode(null);
            setSyncOpen(true);
          }}
          className="w-full min-h-[36px] px-2.5 rounded-xl text-[11px] font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-50 flex items-center gap-2 transition-colors"
        >
          <KeyRound className="w-3.5 h-3.5 shrink-0" />
          <span>
            {isPremium
              ? 'Gerenciar casas e PIN de acesso'
              : 'Gerenciar PIN e sessão desta casa'}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-hidden flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* Mobile Header */}
      <header className="md:hidden sticky top-0 z-30 w-full max-w-full flex items-center justify-between gap-2 px-3 sm:px-4 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          Repõe Aí
        </span>
        <div className="flex items-center justify-end gap-1 min-w-0 flex-1">
          <div ref={mobileSwitcherRef} className="relative min-w-0">
            <button
              type="button"
              aria-expanded={headerSwitcherOpen}
              aria-haspopup="menu"
              onClick={() => setHeaderSwitcherOpen((prev) => !prev)}
              className="min-h-[40px] px-2.5 rounded-xl text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200/70 flex items-center gap-1.5 transition-colors whitespace-nowrap min-w-0 max-w-[165px] sm:max-w-[210px]"
            >
              {isRealtimeConnected ? (
                <Cloud className="w-3.5 h-3.5 text-[#059669] shrink-0" />
              ) : (
                <HardDrive className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              )}
              <span className="truncate">{activeHouseDisplayName}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${
                  headerSwitcherOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {headerSwitcherOpen && renderQuickHouseDropdown('right')}
          </div>
          <button
            type="button"
            onClick={() => setBackupOpen(true)}
            aria-label="Configurações e backup"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0"
          >
            <ArchiveRestore className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Desktop Top Bar */}
      <header className="hidden md:block sticky top-0 z-30 w-full max-w-full bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('painel')}
              className="font-display text-xl font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#10B981] rounded-md"
            >
              Repõe Aí
            </button>

            <div ref={desktopSwitcherRef} className="relative">
              <button
                type="button"
                aria-expanded={headerSwitcherOpen}
                aria-haspopup="menu"
                onClick={() => setHeaderSwitcherOpen((prev) => !prev)}
                className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 flex items-center gap-1.5 transition-colors whitespace-nowrap max-w-[210px]"
              >
                {isRealtimeConnected ? (
                  <Cloud className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                ) : (
                  <HardDrive className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                )}
                <span className="truncate">{activeHouseDisplayName}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${
                    headerSwitcherOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {headerSwitcherOpen && renderQuickHouseDropdown('left')}
            </div>
          </div>

          <nav
            aria-label="Navegação principal"
            className="flex items-center gap-5 lg:gap-7"
          >
            {navItems.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative py-2 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'text-[#059669]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span className="ml-1.5 font-mono text-xs tabular-nums text-[#059669]">
                      ({tab.badge})
                    </span>
                  )}
                  {isActive && (
                    <span className="absolute left-0 right-0 -bottom-[17px] h-0.5 bg-[#059669] rounded-full" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setFormOpen(true);
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#059669] text-white text-sm font-semibold flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Item</span>
            </button>
          </div>
        </div>
      </header>

      {/* Household Sync Status Strip + Quick Multi-House Switcher */}
      <div className="w-full max-w-6xl min-w-0 mx-auto px-3 sm:px-6 pt-3 space-y-2">
        <div className="w-full max-w-full px-3 sm:px-3.5 py-2.5 rounded-xl bg-white border border-slate-200/80 text-xs space-y-2 min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0 w-full">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-600 min-w-0 max-w-full">
              {isRealtimeConnected ? (
                <Cloud className="w-3.5 h-3.5 text-[#059669] shrink-0" />
              ) : (
                <HardDrive className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              )}
              <span className="font-semibold text-slate-800 truncate">
                {isRealtimeConnected
                  ? 'Sincronizado em tempo real'
                  : 'Modo local'}
              </span>
              {state.sync.inviteCode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-slate-700 truncate">
                    {state.sync.inviteCode}
                  </span>
                </>
              )}
              {state.sync.lastUpdatedBy && (
                <>
                  <span aria-hidden="true" className="hidden sm:inline">
                    ·
                  </span>
                  <span className="hidden sm:inline text-slate-500 truncate">
                    Última alteração por {state.sync.lastUpdatedBy}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 min-w-0 w-full sm:w-auto max-w-full">
              <button
                type="button"
                onClick={() => openPremiumModal('annual', 'general')}
                className={`text-xs font-semibold inline-flex items-center gap-1 min-w-0 max-w-full px-2 py-1 rounded-lg transition-colors ${
                  isPremium
                    ? 'text-emerald-900 bg-emerald-100 hover:bg-emerald-200/80'
                    : 'text-emerald-700 hover:text-emerald-900 bg-emerald-50/70 hover:bg-emerald-100/80'
                }`}
              >
                <Crown className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                <span className="truncate">
                  {isPremium ? 'Premium Ativo' : 'Premium'}
                </span>
              </button>
              <PWAInstallHeaderButton
                onInstalledToast={(msg) => showToast(msg)}
              />
              <button
                type="button"
                onClick={() => {
                  if (!isPremium) {
                    openPremiumModal('annual', 'shared_sync');
                    return;
                  }
                  openSyncWithMode(null);
                }}
                className="text-xs font-semibold text-[#059669] hover:text-emerald-800 inline-flex items-center gap-1 min-w-0 max-w-full px-2 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 transition-colors"
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Casa Compartilhada / Sincronizar</span>
              </button>
            </div>
          </div>

          {linkedHouseholds.length > 0 && (
            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 mr-1 shrink-0">
                <Home className="w-3 h-3" />
                <span>Minhas Casas:</span>
              </span>
              {linkedHouseholds.map((house) => {
                const isActive =
                  state.sync.householdId === house.id ||
                  (!state.sync.householdId &&
                    state.sync.inviteCode === house.invite_code);
                return (
                  <button
                    key={house.id}
                    type="button"
                    disabled={isSyncing}
                    onClick={() => handleSwitchLinkedHousehold(house)}
                    className={`min-h-[30px] max-w-full min-w-0 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1.5 border ${
                      isActive
                        ? 'bg-emerald-50 border-emerald-300 text-[#059669]'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="truncate max-w-[140px]">{house.label}</span>
                    {house.label !== house.invite_code && (
                      <span className="hidden sm:inline font-mono text-[10px] opacity-70 shrink-0">
                        {house.invite_code}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => openSyncWithMode('join')}
                className="min-h-[30px] max-w-full min-w-0 px-2.5 py-1 rounded-lg border border-dashed border-slate-300 text-[11px] font-semibold text-slate-700 hover:text-[#059669] hover:border-emerald-300 hover:bg-emerald-50/40 inline-flex items-center gap-1 transition-colors"
              >
                <LogIn className="w-3 h-3 shrink-0" />
                <span className="truncate">+ Entrar em Outra Casa</span>
              </button>
              <button
                type="button"
                onClick={() => openSyncWithMode('create')}
                className="min-h-[30px] max-w-full min-w-0 px-2.5 py-1 rounded-lg border border-dashed border-emerald-300 text-[11px] font-semibold text-[#059669] hover:bg-emerald-50 inline-flex items-center gap-1 transition-colors"
              >
                <Plus className="w-3 h-3 shrink-0" />
                <span className="truncate">+ Criar Nova Casa</span>
              </button>
            </div>
          )}
        </div>

        <OfflineBanner />
        <PWAInstallBanner onInstalledToast={(msg) => showToast(msg)} />
      </div>

      {/* Main Content Canvas */}
      <main className="flex-1 w-full max-w-6xl min-w-0 mx-auto px-3 sm:px-6 pt-4 pb-6 md:pb-10">
        {activeTab === 'painel' && (
          <DashboardView
            key={
              state.sync.householdId ||
              (state.sync.inviteCode ? `local-${state.sync.inviteCode}` : 'local')
            }
            items={state.items}
            vehicleAlertCount={urgentVehicleAlerts.length}
            vehicleAlerts={urgentVehicleAlerts}
            notificationStatus={notificationStatus}
            onEnablePantryAlerts={handleEnablePantryAlerts}
            onTestPantryAlerts={handleTestPantryAlerts}
            onOpenVehicles={() => setActiveTab('combustivel')}
            onOpenPremium={openPremiumModal}
            onMarkFinished={handleMarkFinished}
            onOpenRestock={(item) => setRestockTarget(item)}
            onSelectItem={(item) => setDetailTarget(item)}
            onOpenNewItem={() => {
              setEditingItem(null);
              setFormOpen(true);
            }}
            onOpenScanner={() => setScannerOpen(true)}
          />
        )}

        {activeTab === 'compras' && (
          <ShoppingListView
            key={
              state.sync.householdId ||
              (state.sync.inviteCode ? `local-${state.sync.inviteCode}` : 'local')
            }
            items={state.items}
            extraItems={state.extraItems}
            priceRecords={state.priceRecords}
            availableCategories={availableCategories}
            checkedPantryIds={state.checkedPantryIds}
            pantryQuantities={state.pantryQuantities}
            onTogglePantryCheck={handleTogglePantryCheck}
            onChangePantryQty={handleChangePantryQty}
            onUpdateItemPrice={handleUpdateItemPrice}
            onAddExtraItem={handleAddExtraItem}
            onToggleExtraCheck={handleToggleExtraCheck}
            onChangeExtraQty={handleChangeExtraQty}
            onRemoveExtraItem={handleRemoveExtraItem}
            onFinalizePurchase={handleFinalizePurchase}
            onOpenScanner={() => setScannerOpen(true)}
          />
        )}

        {activeTab === 'despensa' && (
          <PantryView
            key={
              state.sync.householdId ||
              (state.sync.inviteCode ? `local-${state.sync.inviteCode}` : 'local')
            }
            items={state.items}
            ignoredItems={state.ignoredItems}
            onSelectItem={(item) => setDetailTarget(item)}
            onOpenNewItem={() => {
              setEditingItem(null);
              setFormOpen(true);
            }}
            onOpenScanner={() => setScannerOpen(true)}
            onRestoreIgnoredItem={handleRestoreIgnoredItem}
          />
        )}

        {activeTab === 'combustivel' && (
          <FuelView
            key={
              state.sync.householdId ||
              (state.sync.inviteCode ? `local-${state.sync.inviteCode}` : 'local')
            }
            fuelRecords={state.fuelRecords}
            fuelReferencePrices={state.fuelReferencePrices}
            vehicles={state.vehicles}
            vehicleMaintenances={state.vehicleMaintenances}
            vehicleDocuments={state.vehicleDocuments}
            casualExpenses={state.casualExpenses}
            extraItems={state.extraItems}
            availableCategories={availableCategories}
            importedReceiptKeys={state.importedReceiptKeys}
            onAddFuelRecord={handleAddFuelRecord}
            onUpdateFuelRecordOdometer={handleUpdateFuelRecordOdometer}
            onDeleteFuelRecord={handleDeleteFuelRecord}
            onUpdateFuelReferencePrice={handleUpdateFuelReferencePrice}
            onSaveVehicles={handleSaveVehicles}
            onAddVehicleMaintenance={handleAddVehicleMaintenance}
            onDeleteVehicleMaintenance={handleDeleteVehicleMaintenance}
            onAddVehicleDocument={handleAddVehicleDocument}
            onUpdateVehicleDocument={handleUpdateVehicleDocument}
            onDeleteVehicleDocument={handleDeleteVehicleDocument}
            onViewExistingReceipt={handleViewExistingReceipt}
          />
        )}

        {activeTab === 'metricas' && (
          <MetricsView
            key={activeHouseholdScopeId}
            currentHouseholdId={activeHouseholdScopeId}
            isLoadingHousehold={isLoadingHousehold}
            financesScope={financesScope}
            onChangeFinancesScope={setFinancesScope}
            activeHouseholdLabel={
              linkedHouseholds.find(
                (h) =>
                  h.id === state.sync.householdId ||
                  h.invite_code === state.sync.inviteCode
              )?.label ||
              state.sync.inviteCode ||
              'Minha Casa'
            }
            linkedHouseholds={linkedHouseholds}
            supabaseEnabled={supabaseEnabled}
            items={state.items}
            priceRecords={state.priceRecords}
            casualExpenses={state.casualExpenses}
            extraItems={state.extraItems}
            fuelRecords={state.fuelRecords}
            vehicleMaintenances={state.vehicleMaintenances}
            vehicleDocuments={state.vehicleDocuments}
            availableCategories={availableCategories}
            importedReceiptKeys={state.importedReceiptKeys}
            focusedReceiptEntry={focusedReceiptEntry}
            onClearFocusedReceipt={() => setFocusedReceiptEntry(null)}
            lastUpdatedBy={state.sync.lastUpdatedBy || state.sync.memberName}
            onSelectItem={(item) => setDetailTarget(item)}
            onOpenScanner={() => setScannerOpen(true)}
            onSwitchLinkedHousehold={handleSwitchLinkedHousehold}
            onActiveHousePinInvalidated={invalidateHouseholdSession}
            onAddCasualExpense={handleAddCasualExpense}
            onUpdateCasualExpense={handleUpdateCasualExpense}
            onDeleteCasualExpense={handleDeleteCasualExpense}
            onUpdateExtraItem={handleUpdateExtraItem}
            onDeleteExtraItem={handleRemoveExtraItem}
            onDeletePriceRecord={handleDeletePriceRecord}
            onDeleteFuelRecord={handleDeleteFuelRecord}
            onDeleteVehicleMaintenance={handleDeleteVehicleMaintenance}
            onDeleteVehicleDocument={handleDeleteVehicleDocument}
            onDeletePurchaseGroup={handleDeletePurchaseGroup}
            onConvertExtraToCasual={handleConvertExtraToCasual}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200/70 bg-white/60 pb-20 md:pb-0">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 min-w-0">
            <span>
              Repõe Aí ·{' '}
              {isRealtimeConnected
                ? `Sincronização ativa (${state.sync.inviteCode})`
                : 'Armazenamento local no navegador'}
            </span>
            <button
              type="button"
              onClick={() => setBackupOpen(true)}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-700 hover:text-[#059669] transition-colors"
            >
              <ArchiveRestore className="w-3.5 h-3.5" />
              <span>Configurações, Ignorados e Backup (JSON)</span>
            </button>
          </div>
          <div className="pt-2 border-t border-slate-200/60">
            <SupportContactSection variant="footer" />
          </div>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Navegação inferior"
        className="md:hidden fixed bottom-0 left-0 right-0 w-full max-w-full z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe overflow-hidden"
      >
        <div className="grid grid-cols-5 h-[60px] items-center min-w-0">
          {navItems.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative h-full min-w-0 px-0.5 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  isActive
                    ? 'text-[#059669]'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                <div className="relative">
                  <Icon
                    className={`w-[20px] h-[20px] sm:w-[22px] sm:h-[22px] ${
                      isActive ? 'stroke-[2.3]' : 'stroke-[1.8]'
                    }`}
                    aria-hidden="true"
                  />
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-mono font-bold tabular-nums flex items-center justify-center leading-none">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[10px] sm:text-[11px] tracking-tight truncate max-w-full ${
                    isActive ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {tab.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Instant visual toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 md:top-auto md:bottom-6 left-4 right-4 md:left-auto md:right-6 md:max-w-md z-50"
        >
          <div className="px-4 py-3 rounded-2xl bg-slate-900 text-white shadow-xl flex items-center justify-between gap-3">
            <span className="text-xs sm:text-sm font-medium leading-snug">
              {toast.message}
            </span>
            {toast.undoSnapshot && (
              <button
                type="button"
                onClick={() => {
                  if (toast.undoSnapshot) {
                    const snapshot = toast.undoSnapshot;
                    commitState(() => snapshot);
                    setToast(null);
                  }
                }}
                className="min-h-[36px] px-3 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Desfazer</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Modals & Bottom Sheets */}
      <RestockModal
        item={restockTarget}
        onClose={() => setRestockTarget(null)}
        onConfirm={handleConfirmRestock}
      />

      <ItemFormModal
        open={formOpen}
        editingItem={editingItem}
        availableCategories={availableCategories}
        onClose={() => {
          setFormOpen(false);
          setEditingItem(null);
        }}
        onSave={handleSaveItem}
      />

      <ItemDetailModal
        item={
          detailTarget
            ? state.items.find((i) => i.id === detailTarget.id) ?? null
            : null
        }
        priceRecords={state.priceRecords}
        onClose={() => setDetailTarget(null)}
        onEdit={(item) => {
          setEditingItem(item);
          setFormOpen(true);
        }}
        onDelete={handleDeleteItem}
        onDeleteHistoryRecord={handleDeleteHistoryRecord}
        onDeletePriceRecord={handleDeletePriceRecord}
        onMoveToIgnored={handleMoveToIgnored}
        onRestock={(item) => setRestockTarget(item)}
      />

      <BackupModal
        open={backupOpen}
        onClose={() => setBackupOpen(false)}
        ignoredItems={state.ignoredItems}
        onRestoreIgnoredItem={handleRestoreIgnoredItem}
        onExport={handleExportBackup}
        onImport={handleImportBackup}
        onResetDemo={handleResetDemo}
        onOpenAdmin={() => {
          setBackupOpen(false);
          setAdminOpen(true);
        }}
        onOpenPremium={(cycle) => {
          setBackupOpen(false);
          openPremiumModal(cycle);
        }}
      />

      <HouseholdSyncModal
        open={syncOpen}
        onClose={() => {
          setSyncOpen(false);
          setSyncInitialAddMode(null);
        }}
        syncState={state.sync}
        linkedHouseholds={linkedHouseholds}
        initialAddMode={syncInitialAddMode}
        isPremium={isPremium}
        onRequirePremium={(reason) => {
          setSyncOpen(false);
          openPremiumModal('annual', reason);
        }}
        isSyncing={isSyncing}
        syncError={syncError}
        syncWarning={syncWarning}
        notificationStatus={notificationStatus}
        urgentPantryCount={autoShoppingItems.length + urgentVehicleAlerts.length}
        vehicleAlerts={urgentVehicleAlerts}
        onEnablePantryAlerts={handleEnablePantryAlerts}
        onTestPantryAlerts={handleTestPantryAlerts}
        onOpenVehicles={() => setActiveTab('combustivel')}
        onInstalledToast={(msg) => showToast(msg)}
        onConnectHousehold={handleConnectHousehold}
        onSwitchLinkedHousehold={handleSwitchLinkedHousehold}
        onRenameLinkedHousehold={handleRenameLinkedHousehold}
        onUnlinkLinkedHousehold={handleUnlinkLinkedHousehold}
        onUpdateHouseholdPin={handleUpdateHouseholdPin}
        onDisconnectHousehold={handleDisconnectHousehold}
        onForceRefresh={refreshFromRemote}
      />

      <NfceScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        pantryItems={state.items}
        ignoredItems={state.ignoredItems}
        priceRecords={state.priceRecords}
        availableCategories={availableCategories}
        vehicles={state.vehicles}
        importedReceiptKeys={state.importedReceiptKeys}
        onViewExistingReceipt={handleViewExistingReceipt}
        onConfirmReceipt={handleConfirmNfceReceipt}
        onOpenPremium={openPremiumModal}
      />

      <SuperAdminModal
        open={adminOpen}
        onClose={() => setAdminOpen(false)}
        activeHouseholdId={state.sync.householdId}
        onHouseholdMutated={handleAdminHouseholdMutated}
      />

      <PremiumPlanModal
        open={premiumOpen}
        initialCycle={premiumInitialCycle}
        triggerReason={premiumTriggerReason}
        onClose={() => setPremiumOpen(false)}
        onPlanSelected={(msg) => showToast(msg)}
      />
    </div>
  );
}
