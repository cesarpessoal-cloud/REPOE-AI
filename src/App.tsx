import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchiveRestore,
  Car,
  Cloud,
  HardDrive,
  LayoutGrid,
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
  createDefaultVehicles,
  createSeedFuelRecords,
  createSeedFuelReferencePrices,
  createSeedItems,
  createSeedPriceRecords,
} from './data/seedData';
import {
  clearHouseholdSessionCredentials,
  deleteRemoteIgnoredItem,
  deleteRemoteItem,
  deleteRemotePriceRecord,
  deleteRemotePurchaseHistoryRecord,
  fetchHouseholdSnapshot,
  isSupabaseConfigured,
  isValidPin,
  joinOrCreateSupabaseHousehold,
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
import { HouseholdLoginScreen } from './components/HouseholdLoginScreen';
import { HouseholdSyncModal } from './components/HouseholdSyncModal';
import { NfceScannerModal } from './components/NfceScannerModal';
import { OfflineBanner, PWAInstallBanner } from './components/PWAInstallPrompt';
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

const STORAGE_KEY = 'repoe-ai:state:v1';
const LEGACY_STORAGE_KEY = 'despensa-viva:state:v1';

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

function loadInitialState(): StoredState {
  const todayISO = getTodayISO();
  const defaultSync: HouseholdSyncState = {
    inviteCode: null,
    householdId: null,
    accessPin: null,
    memberName: 'Você',
    lastUpdatedBy: null,
    lastUpdatedAt: null,
  };

  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredState>;
      if (Array.isArray(parsed.items) && parsed.items.length > 0) {
        const resolvedPrices =
          Array.isArray(parsed.priceRecords) && parsed.priceRecords.length > 0
            ? parsed.priceRecords
            : createSeedPriceRecords(todayISO);

        const hydratedItems = parsed.items.map((item) => {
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

        const defaultFuelRefs = createSeedFuelReferencePrices();
        const parsedFuelRefs =
          parsed.fuelReferencePrices &&
          typeof parsed.fuelReferencePrices === 'object'
            ? { ...defaultFuelRefs, ...parsed.fuelReferencePrices }
            : defaultFuelRefs;

        const parsedExtras = Array.isArray(parsed.extraItems)
          ? parsed.extraItems
          : [];
        const parsedIgnored = Array.isArray(parsed.ignoredItems)
          ? parsed.ignoredItems
          : [];
        const parsedCasual = Array.isArray(parsed.casualExpenses)
          ? parsed.casualExpenses
          : [];

        const savedCreds = readSavedHouseholdCredentials();
        const rawSync =
          parsed.sync && typeof parsed.sync === 'object'
            ? { ...defaultSync, ...parsed.sync }
            : defaultSync;

        const resolvedInviteCode = savedCreds.code || rawSync.inviteCode;
        const resolvedPin = savedCreds.pin;

        return {
          items: hydratedItems,
          extraItems: parsedExtras,
          priceRecords: resolvedPrices,
          ignoredItems: parsedIgnored,
          casualExpenses: parsedCasual,
          fuelRecords: Array.isArray(parsed.fuelRecords)
            ? parsed.fuelRecords
            : createSeedFuelRecords(todayISO),
          fuelReferencePrices: parsedFuelRefs,
          vehicles:
            Array.isArray(parsed.vehicles) && parsed.vehicles.length > 0
              ? parsed.vehicles
              : createDefaultVehicles(),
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
            inviteCode: resolvedInviteCode,
            accessPin: resolvedPin,
          },
        };
      }
    }
  } catch {
    // Fallback to seed data
  }

  const seedItems = createSeedItems(todayISO);

  return {
    items: seedItems,
    extraItems: [],
    priceRecords: createSeedPriceRecords(todayISO),
    ignoredItems: [],
    casualExpenses: [],
    fuelRecords: createSeedFuelRecords(todayISO),
    fuelReferencePrices: createSeedFuelReferencePrices(),
    vehicles: createDefaultVehicles(),
    vehicleMaintenances: [],
    vehicleDocuments: [],
    categories: mergeAvailableCategories(seedItems.map((i) => i.category)),
    importedReceiptKeys: [],
    checkedPantryIds: [],
    pantryQuantities: {},
    sync: defaultSync,
  };
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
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
  const latestStateRef = useRef<StoredState>(state);
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  const [activeTab, setActiveTab] = useState<AppTab>('painel');

  // Session gate state
  const [sessionStatus, setSessionStatus] = useState<
    'checking' | 'ready' | 'login_required'
  >(() =>
    isSupabaseConfigured() && Boolean(state.sync.householdId)
      ? 'checking'
      : 'ready'
  );
  const [loginReasonMessage, setLoginReasonMessage] = useState<string | null>(
    null
  );
  const [loginPromptCode, setLoginPromptCode] = useState<string | null>(null);

  // Modals
  const [restockTarget, setRestockTarget] = useState<PantryItem | null>(null);
  const [detailTarget, setDetailTarget] = useState<PantryItem | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PantryItem | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [focusedReceiptEntry, setFocusedReceiptEntry] =
    useState<ImportedReceiptEntry | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);

  // Toast feedback
  const [toast, setToast] = useState<ToastState | null>(null);
  const [notificationStatus, setNotificationStatus] =
    useState<NotificationStatus>(() => getNotificationStatus());

  const supabaseEnabled = isSupabaseConfigured();
  const isRealtimeConnected = Boolean(
    supabaseEnabled && state.sync.householdId
  );

  // Persist to localStorage
  useEffect(() => {
    latestStateRef.current = state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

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
        enriched.sync.householdId
      ) {
        const householdId = enriched.sync.householdId;
        const snapshotToPush = enriched;
        syncChainRef.current = syncChainRef.current
          .catch(() => {})
          .then(async () => {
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

  const invalidateHouseholdSession = useCallback(
    (reason: string, suggestedCode?: string | null) => {
      clearHouseholdSessionCredentials();

      setRestockTarget(null);
      setDetailTarget(null);
      setFormOpen(false);
      setEditingItem(null);
      setBackupOpen(false);
      setSyncOpen(false);
      setScannerOpen(false);
      setFocusedReceiptEntry(null);
      setSyncError(null);
      setSyncWarning(null);

      updateLocalState((prev) => ({
        ...prev,
        items: [],
        extraItems: [],
        priceRecords: [],
        ignoredItems: [],
        casualExpenses: [],
        fuelRecords: [],
        fuelReferencePrices: {},
        vehicles: createDefaultVehicles(),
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
          memberName: prev.sync.memberName || 'Você',
          lastUpdatedBy: null,
          lastUpdatedAt: null,
        },
      }));

      setLoginPromptCode(suggestedCode ?? null);
      setLoginReasonMessage(reason);
      setSessionStatus('login_required');
    },
    [updateLocalState]
  );

  const refreshFromRemote = useCallback(async () => {
    const householdId = latestStateRef.current.sync.householdId;
    if (!supabaseEnabled || !householdId) {
      setSessionStatus((prev) => (prev === 'checking' ? 'ready' : prev));
      return;
    }

    setIsSyncing(true);
    try {
      // Wait for any pending local write to land before reading back
      await syncChainRef.current.catch(() => {});

      const accessCheck = await verifyHouseholdAccess(householdId);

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
          setSessionStatus('ready');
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
          accessCheck.accessPin &&
          (!savedPin || !pinsMatch(accessCheck.accessPin, savedPin))
        ) {
          invalidateHouseholdSession(
            'Acesso desconectado: o PIN da casa foi alterado ou este aparelho não possui um PIN válido salvo. Informe o Código da Casa e o PIN atual para continuar.',
            accessCheck.inviteCode
          );
          return;
        }
      }

      const snapshot = await fetchHouseholdSnapshot(householdId);
      if (latestStateRef.current.sync.householdId !== householdId) {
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

        if (snapshot.accessPin && latestSavedPin) {
          saveHouseholdSessionCredentials(snapshot.inviteCode, latestSavedPin);
        }

        setSyncError(null);
        updateLocalState((prev) => ({
          ...prev,
          items: snapshot.items,
          extraItems: snapshot.extraItems,
          priceRecords: snapshot.priceRecords,
          ignoredItems: snapshot.ignoredItems,
          casualExpenses: snapshot.casualExpenses,
          fuelRecords:
            snapshot.fuelRecords !== null
              ? snapshot.fuelRecords
              : prev.fuelRecords,
          fuelReferencePrices:
            snapshot.fuelReferencePrices !== null
              ? snapshot.fuelReferencePrices
              : prev.fuelReferencePrices,
          vehicles:
            snapshot.vehicles !== null && snapshot.vehicles.length > 0
              ? snapshot.vehicles
              : prev.vehicles.length > 0
              ? prev.vehicles
              : createDefaultVehicles(),
          vehicleMaintenances:
            snapshot.vehicleMaintenances !== null
              ? snapshot.vehicleMaintenances
              : prev.vehicleMaintenances,
          vehicleDocuments:
            snapshot.vehicleDocuments !== null
              ? snapshot.vehicleDocuments
              : prev.vehicleDocuments,
          categories: mergeAvailableCategories(
            snapshot.categories,
            snapshot.items.map((i) => i.category),
            snapshot.extraItems.map((e) => e.category),
            snapshot.casualExpenses.map((c) => c.category),
            snapshot.ignoredItems.map((ig) => ig.category)
          ),
          importedReceiptKeys:
            snapshot.importedReceiptKeys !== null
              ? snapshot.importedReceiptKeys
              : prev.importedReceiptKeys,
          sync: {
            ...prev.sync,
            householdId: snapshot.householdId,
            inviteCode: snapshot.inviteCode,
            accessPin: latestSavedPin || null,
            lastUpdatedBy: snapshot.lastUpdatedBy,
            lastUpdatedAt: snapshot.lastUpdatedAt,
          },
        }));
        setSessionStatus('ready');
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao atualizar dados da casa no Supabase.';
      console.error('[Repõe Aí / Sync] Erro ao atualizar dados remotos:', err);
      setSyncError(msg);
      const saved = readSavedHouseholdCredentials();
      if (saved.pin) {
        setSessionStatus('ready');
      } else {
        invalidateHouseholdSession(
          'Não foi possível validar o PIN salvo neste dispositivo. Informe o Código da Casa e o PIN atual para continuar.',
          latestStateRef.current.sync.inviteCode
        );
      }
    } finally {
      setIsSyncing(false);
    }
  }, [supabaseEnabled, updateLocalState, invalidateHouseholdSession]);

  // Pull latest household state on startup and subscribe to Supabase Realtime + focus revalidation
  useEffect(() => {
    if (!supabaseEnabled || !state.sync.householdId) {
      setSessionStatus((prev) => (prev === 'checking' ? 'ready' : prev));
      return;
    }
    void refreshFromRemote();
    const unsubscribe = subscribeHouseholdRealtime(
      state.sync.householdId,
      () => {
        void refreshFromRemote();
      }
    );

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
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
    mode: 'join' | 'create';
  }) => {
    const code = normalizeInviteCode(params.inviteCode);
    const pin = sanitizePinInput(params.accessPin);
    const memberName = params.memberName.trim() || 'Você';

    if (!isValidPin(pin)) {
      throw new Error('Informe um PIN numérico de 4 a 6 dígitos.');
    }

    if (!supabaseEnabled) {
      saveHouseholdSessionCredentials(code, pin);
      updateLocalState((prev) => ({
        ...prev,
        sync: {
          inviteCode: code,
          householdId: null,
          accessPin: pin,
          memberName,
          lastUpdatedBy: memberName,
          lastUpdatedAt: new Date().toISOString(),
        },
      }));
      setSessionStatus('ready');
      setLoginReasonMessage(null);
      setLoginPromptCode(null);
      showToast(`Casa "${code}" configurada em modo local.`);
      return;
    }

    setIsSyncing(true);
    setSyncError(null);
    try {
      const current = latestStateRef.current;
      const seedFallback =
        current.items.length > 0 ? current.items : createSeedItems(todayISO);
      const snapshot = await joinOrCreateSupabaseHousehold({
        inviteCode: code,
        accessPin: pin,
        mode: params.mode,
        memberName,
        localItems: seedFallback,
        localExtraItems: current.extraItems,
        localPriceRecords:
          current.items.length > 0
            ? current.priceRecords
            : createSeedPriceRecords(todayISO),
        localIgnoredItems: current.ignoredItems,
        localCasualExpenses: current.casualExpenses,
        localFuelRecords:
          current.items.length > 0
            ? current.fuelRecords
            : createSeedFuelRecords(todayISO),
        localFuelReferencePrices:
          Object.keys(current.fuelReferencePrices).length > 0
            ? current.fuelReferencePrices
            : createSeedFuelReferencePrices(),
        localVehicles:
          current.vehicles.length > 0
            ? current.vehicles
            : createDefaultVehicles(),
        localVehicleMaintenances: current.vehicleMaintenances,
        localVehicleDocuments: current.vehicleDocuments,
        localCategories: mergeAvailableCategories(
          availableCategories,
          seedFallback.map((i) => i.category)
        ),
        localImportedReceiptKeys: current.importedReceiptKeys,
      });

      if (!snapshot) {
        saveHouseholdSessionCredentials(code, pin);
        updateLocalState((prev) => ({
          ...prev,
          sync: {
            inviteCode: code,
            householdId: null,
            accessPin: pin,
            memberName,
            lastUpdatedBy: memberName,
            lastUpdatedAt: new Date().toISOString(),
          },
        }));
        setSessionStatus('ready');
        setLoginReasonMessage(null);
        setLoginPromptCode(null);
        showToast(`Casa "${code}" configurada em modo local.`);
        return;
      }

      const verifiedPin = snapshot.accessPin ?? pin;
      saveHouseholdSessionCredentials(snapshot.inviteCode, verifiedPin);

      updateLocalState((prev) => ({
        ...prev,
        items: snapshot.items,
        extraItems: snapshot.extraItems,
        priceRecords: snapshot.priceRecords,
        ignoredItems: snapshot.ignoredItems,
        casualExpenses: snapshot.casualExpenses,
        fuelRecords:
          snapshot.fuelRecords !== null
            ? snapshot.fuelRecords
            : prev.fuelRecords,
        fuelReferencePrices:
          snapshot.fuelReferencePrices !== null
            ? snapshot.fuelReferencePrices
            : prev.fuelReferencePrices,
        vehicles:
          snapshot.vehicles !== null && snapshot.vehicles.length > 0
            ? snapshot.vehicles
            : prev.vehicles.length > 0
            ? prev.vehicles
            : createDefaultVehicles(),
        vehicleMaintenances:
          snapshot.vehicleMaintenances !== null
            ? snapshot.vehicleMaintenances
            : prev.vehicleMaintenances,
        vehicleDocuments:
          snapshot.vehicleDocuments !== null
            ? snapshot.vehicleDocuments
            : prev.vehicleDocuments,
        categories: mergeAvailableCategories(
          snapshot.categories,
          snapshot.items.map((i) => i.category),
          snapshot.extraItems.map((e) => e.category),
          snapshot.casualExpenses.map((c) => c.category),
          snapshot.ignoredItems.map((ig) => ig.category)
        ),
        importedReceiptKeys:
          snapshot.importedReceiptKeys !== null
            ? snapshot.importedReceiptKeys
            : prev.importedReceiptKeys,
        sync: {
          inviteCode: snapshot.inviteCode,
          householdId: snapshot.householdId,
          accessPin: verifiedPin,
          memberName,
          lastUpdatedBy: snapshot.lastUpdatedBy,
          lastUpdatedAt: snapshot.lastUpdatedAt,
        },
      }));
      setSessionStatus('ready');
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
      showToast(
        params.mode === 'create'
          ? `Casa ${snapshot.inviteCode} criada com PIN e sincronizada!`
          : `Conectado à casa ${snapshot.inviteCode} em tempo real!`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao conectar à casa compartilhada no Supabase.';
      console.error('[Repõe Aí / Sync] Erro ao conectar casa:', msg);
      setSyncError(msg);
      throw err;
    } finally {
      setIsSyncing(false);
    }
  };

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

  const handleDisconnectHousehold = () => {
    clearHouseholdSessionCredentials();
    setSyncError(null);
    setSyncWarning(null);
    updateLocalState((prev) => ({
      ...prev,
      sync: {
        ...prev.sync,
        inviteCode: null,
        householdId: null,
        accessPin: null,
      },
    }));
    showToast('Casa compartilhada desvinculada.');
  };

  const handleContinueLocalFromLogin = () => {
    clearHouseholdSessionCredentials();
    const today = getTodayISO();
    const seedItems = createSeedItems(today);
    updateLocalState((prev) => ({
      ...prev,
      items: seedItems,
      extraItems: [],
      priceRecords: createSeedPriceRecords(today),
      ignoredItems: [],
      casualExpenses: [],
      fuelRecords: createSeedFuelRecords(today),
      fuelReferencePrices: createSeedFuelReferencePrices(),
      vehicles: createDefaultVehicles(),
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

    if (supabaseEnabled && householdId) {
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

    if (supabaseEnabled && householdId) {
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

    if (supabaseEnabled && householdId) {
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
        createDefaultVehicles()[0];
      const resolvedVehicleId = draft.vehicleId || fallbackVehicle?.id;
      const resolvedVehicleName = draft.vehicleName || fallbackVehicle?.name;

      for (const line of validLines) {
        const qty = Math.max(0.01, Number(line.quantity) || 1);
        const unitPrice = Math.max(0, Number(line.unitPrice) || 0);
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
            const unitPrice = Math.max(0, Number(line.unitPrice) || 0);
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

    if (supabaseEnabled && householdId) {
      syncChainRef.current = syncChainRef.current
        .catch(() => {})
        .then(async () => {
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

    if (supabaseEnabled && householdId && payload.priceRecordIds.length > 0) {
      syncChainRef.current = syncChainRef.current
        .catch(() => {})
        .then(async () => {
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

    if (supabaseEnabled && householdId) {
      syncChainRef.current = syncChainRef.current
        .catch(() => {})
        .then(async () => {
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
        odometerKm:
          v.odometerKm != null && v.odometerKm > 0
            ? Math.round(v.odometerKm)
            : undefined,
      }))
      .filter((v) => v.name.length > 0);
    const finalVehicles =
      cleaned.length > 0 ? cleaned : createDefaultVehicles();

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
        Array.isArray(payload.vehicles) && payload.vehicles.length > 0
          ? payload.vehicles
          : prev.vehicles.length > 0
          ? prev.vehicles
          : createDefaultVehicles(),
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
    const seedItems = createSeedItems(today);
    commitState((prev) => ({
      ...prev,
      items: seedItems,
      extraItems: [],
      priceRecords: createSeedPriceRecords(today),
      ignoredItems: [],
      casualExpenses: [],
      fuelRecords: createSeedFuelRecords(today),
      fuelReferencePrices: createSeedFuelReferencePrices(),
      vehicles: createDefaultVehicles(),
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
      <div className="min-h-dvh bg-[#F8FAFC] flex items-center justify-center px-4">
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

  if (sessionStatus === 'login_required') {
    return (
      <HouseholdLoginScreen
        initialMemberName={state.sync.memberName}
        initialInviteCode={loginPromptCode}
        reasonMessage={loginReasonMessage}
        isSubmitting={isSyncing}
        onConnectHousehold={handleConnectHousehold}
        onContinueLocal={handleContinueLocalFromLogin}
      />
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* Mobile Header */}
      <header className="md:hidden flex items-center justify-between px-4 h-14 bg-white border-b border-slate-200/80">
        <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          Repõe Aí
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSyncOpen(true)}
            className="min-h-[40px] px-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200/70 flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {isRealtimeConnected ? (
              <Cloud className="w-3.5 h-3.5 text-[#059669]" />
            ) : (
              <HardDrive className="w-3.5 h-3.5 text-slate-500" />
            )}
            <span>{state.sync.inviteCode || 'Sincronizar'}</span>
          </button>
          <button
            type="button"
            onClick={() => setBackupOpen(true)}
            aria-label="Configurações e backup"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <ArchiveRestore className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Desktop Top Bar */}
      <header className="hidden md:block sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('painel')}
            className="font-display text-xl font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#10B981] rounded-md"
          >
            Repõe Aí
          </button>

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

      {/* Household Sync Status Strip + PWA Install / Offline Banners */}
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200/80 text-xs">
          <div className="flex items-center gap-2 text-slate-600 min-w-0">
            {isRealtimeConnected ? (
              <Cloud className="w-3.5 h-3.5 text-[#059669] shrink-0" />
            ) : (
              <HardDrive className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
            <span className="font-semibold text-slate-800 whitespace-nowrap">
              {isRealtimeConnected
                ? 'Sincronizado em tempo real'
                : 'Modo local'}
            </span>
            {state.sync.inviteCode && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-semibold text-slate-700">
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

          <button
            type="button"
            onClick={() => setSyncOpen(true)}
            className="text-xs font-semibold text-[#059669] hover:text-emerald-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Casa Compartilhada / Sincronizar</span>
          </button>
        </div>

        <OfflineBanner />
        <PWAInstallBanner onInstalledToast={(msg) => showToast(msg)} />
      </div>

      {/* Main Content Canvas */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-24 md:pb-10">
        {activeTab === 'painel' && (
          <DashboardView
            items={state.items}
            vehicleAlertCount={urgentVehicleAlerts.length}
            vehicleAlerts={urgentVehicleAlerts}
            notificationStatus={notificationStatus}
            onEnablePantryAlerts={handleEnablePantryAlerts}
            onTestPantryAlerts={handleTestPantryAlerts}
            onOpenVehicles={() => setActiveTab('combustivel')}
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
            items={state.items}
            ignoredItems={state.ignoredItems}
            onSelectItem={(item) => setDetailTarget(item)}
            onOpenNewItem={() => {
              setEditingItem(null);
              setFormOpen(true);
            }}
            onRestoreIgnoredItem={handleRestoreIgnoredItem}
          />
        )}

        {activeTab === 'combustivel' && (
          <FuelView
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

      {/* Quiet Desktop Footer */}
      <footer className="hidden md:block border-t border-slate-200/70 bg-white/60">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between text-xs text-slate-500">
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
      </footer>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Navegação inferior"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-5 h-[60px] items-center">
          {navItems.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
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
                  className={`text-[10px] sm:text-[11px] tracking-tight ${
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
      />

      <HouseholdSyncModal
        open={syncOpen}
        onClose={() => setSyncOpen(false)}
        syncState={state.sync}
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
      />
    </div>
  );
}
