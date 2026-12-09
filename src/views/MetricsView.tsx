import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Fuel,
  History,
  Home,
  Lock,
  Pencil,
  PiggyBank,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import {
  CasualExpense,
  Category,
  ExtraShoppingItem,
  FuelRecord,
  ImportedReceiptEntry,
  LinkedHousehold,
  PantryItem,
  PriceRecord,
  UNITS,
  Unit,
  VehicleDocument,
  VehicleMaintenance,
} from '../types';
import {
  fetchScopedFinancesFromSupabase,
  readSavedHouseholdCredentials,
  sanitizePinInput,
  ScopedHouseholdFinanceDataset,
  verifyExternalHouseholdPin,
} from '../services/syncService';
import {
  loadHouseholdScopedStorage,
  readHousePin,
  removeHousePin,
  removeHouseholdScopedStorage,
  saveHousePin,
} from '../utils/householdStorage';
import {
  canonicalizeCategory,
  inferCategoryFromName,
  mergeAvailableCategories,
  normalizeCategoryKey,
} from '../utils/categories';
import {
  formatFullDateBR,
  formatQuantityBR,
  formatShortDateBR,
  getTodayISO,
} from '../utils/dates';
import { calculateForecast } from '../utils/forecast';
import {
  analyzeShoppingListSavings,
  formatCurrencyBR,
  getLatestPricesByMarket,
} from '../utils/pricing';
import { BottomSheet } from '../components/BottomSheet';
import {
  ConfirmDeletePayload,
  ConfirmDeleteSheet,
} from '../components/ConfirmDeleteSheet';
import { MascotEmptyState } from '../components/MascotEmptyState';
import { PriceComparisonTag } from '../components/PriceComparisonTag';
import { StatusIndicator } from '../components/StatusIndicator';

interface MetricsViewProps {
  currentHouseholdId: string;
  isLoadingHousehold?: boolean;
  financesScope?: string;
  onChangeFinancesScope?: (scope: string) => void;
  activeHouseholdLabel: string;
  linkedHouseholds: LinkedHousehold[];
  supabaseEnabled: boolean;
  items: PantryItem[];
  priceRecords: PriceRecord[];
  casualExpenses: CasualExpense[];
  extraItems: ExtraShoppingItem[];
  fuelRecords: FuelRecord[];
  vehicleMaintenances?: VehicleMaintenance[];
  vehicleDocuments?: VehicleDocument[];
  availableCategories?: string[];
  importedReceiptKeys?: ImportedReceiptEntry[];
  focusedReceiptEntry?: ImportedReceiptEntry | null;
  onClearFocusedReceipt?: () => void;
  lastUpdatedBy?: string | null;
  onSelectItem: (item: PantryItem) => void;
  onOpenScanner?: () => void;
  onSwitchLinkedHousehold?: (house: LinkedHousehold) => void | Promise<void>;
  onActiveHousePinInvalidated?: (
    reason: string,
    suggestedCode?: string | null
  ) => void;
  onAddCasualExpense: (payload: Omit<CasualExpense, 'id' | 'addedBy'>) => void;
  onUpdateCasualExpense: (
    id: string,
    patch: Partial<Omit<CasualExpense, 'id'>>
  ) => void;
  onDeleteCasualExpense: (id: string) => void;
  onUpdateExtraItem: (
    id: string,
    patch: Partial<Omit<ExtraShoppingItem, 'id'>>
  ) => void;
  onDeleteExtraItem: (id: string) => void;
  onDeletePriceRecord: (priceRecordId: string) => void;
  onDeleteFuelRecord: (recordId: string) => void;
  onDeleteVehicleMaintenance?: (maintenanceId: string) => void;
  onDeleteVehicleDocument?: (documentId: string) => void;
  onDeletePurchaseGroup?: (payload: {
    establishment: string;
    date: string;
    priceRecordIds: string[];
    casualExpenseIds: string[];
    fuelRecordIds: string[];
    maintenanceIds?: string[];
    documentIds?: string[];
  }) => void;
  onConvertExtraToCasual: (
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
  ) => void;
}

type HistoryFilterTab = 'all' | 'receipts' | 'casual';

type SpendingBucket =
  | 'mercado'
  | 'avulsos'
  | 'combustivel'
  | 'veiculos_manutencao'
  | 'outros';

interface SpendingLineItem {
  id: string;
  rawId: string;
  householdId: string;
  householdLabel: string;
  source:
    | 'pantry_price'
    | 'casual'
    | 'extra'
    | 'fuel'
    | 'vehicle_maintenance'
    | 'vehicle_document';
  name: string;
  categoryLabel: string;
  establishment: string;
  date: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalAmount: number;
  bucket: SpendingBucket;
  addedBy: string;
  pantryItem?: PantryItem;
}

interface PurchaseGroup {
  id: string;
  householdId: string;
  householdLabel: string;
  establishment: string;
  date: string;
  addedBy: string;
  kind: 'mercado' | 'combustivel' | 'manutencao';
  totalAmount: number;
  lines: SpendingLineItem[];
}

type EditModalTarget =
  | { kind: 'new_casual' }
  | { kind: 'casual'; entry: CasualExpense }
  | { kind: 'extra'; entry: ExtraShoppingItem };

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function formatMonthLabel(monthKey: string): string {
  if (monthKey === 'all') return 'Todo o período';
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${MONTH_NAMES_PT[m - 1]} / ${y}`;
}

function formatShortMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${MONTH_NAMES_PT[m - 1].slice(0, 3).toLowerCase()}/${y}`;
}

function getPreviousMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function MetricsView({
  currentHouseholdId,
  isLoadingHousehold = false,
  financesScope: controlledScope,
  onChangeFinancesScope,
  activeHouseholdLabel,
  linkedHouseholds,
  supabaseEnabled,
  items,
  priceRecords,
  casualExpenses,
  extraItems,
  fuelRecords,
  vehicleMaintenances = [],
  vehicleDocuments = [],
  availableCategories = [],
  lastUpdatedBy,
  focusedReceiptEntry,
  onClearFocusedReceipt,
  onSelectItem,
  onOpenScanner,
  onSwitchLinkedHousehold,
  onActiveHousePinInvalidated,
  onAddCasualExpense,
  onUpdateCasualExpense,
  onDeleteCasualExpense,
  onUpdateExtraItem,
  onDeleteExtraItem,
  onDeletePriceRecord,
  onDeleteFuelRecord,
  onDeleteVehicleMaintenance,
  onDeleteVehicleDocument,
  onDeletePurchaseGroup,
  onConvertExtraToCasual,
}: MetricsViewProps) {
  const todayISO = getTodayISO();
  const currentMonthKey = todayISO.slice(0, 7);

  // Scope: currentHouseholdId | another linkedHouse.id | 'consolidated'
  const [internalScope, setInternalScope] = useState<string>(currentHouseholdId);
  const financesScope = controlledScope ?? internalScope;
  const setFinancesScope = useCallback(
    (nextScope: string) => {
      if (onChangeFinancesScope) {
        onChangeFinancesScope(nextScope);
      } else {
        setInternalScope(nextScope);
      }
    },
    [onChangeFinancesScope]
  );

  const [remoteScopedDatasets, setRemoteScopedDatasets] = useState<
    ScopedHouseholdFinanceDataset[] | null
  >(null);
  const [unauthorizedIds, setUnauthorizedIds] = useState<string[]>([]);
  const [isLoadingScope, setIsLoadingScope] = useState(false);
  const [scopeError, setScopeError] = useState<string | null>(null);
  const [scopeNotice, setScopeNotice] = useState<{
    message: string;
    targetHouse?: LinkedHousehold;
  } | null>(null);
  const [pinPromptHouseId, setPinPromptHouseId] = useState<string | null>(null);
  const [pinPromptValue, setPinPromptValue] = useState('');
  const [showPinPrompt, setShowPinPrompt] = useState(false);
  const [isValidatingExternalPin, setIsValidatingExternalPin] = useState(false);
  const [pinPromptError, setPinPromptError] = useState<string | null>(null);

  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);
  const [selectedEstablishment, setSelectedEstablishment] =
    useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilterTab>('all');
  const [expandedGroupIds, setExpandedGroupIds] = useState<
    Record<string, boolean>
  >({});

  // Reset scope and filters to active household whenever active household switches
  useEffect(() => {
    setFinancesScope(currentHouseholdId);
    setRemoteScopedDatasets(null);
    setUnauthorizedIds([]);
    setScopeError(null);
    setScopeNotice(null);
    setPinPromptHouseId(null);
    setPinPromptValue('');
    setPinPromptError(null);
    setSelectedEstablishment('all');
    setSelectedCategory('Todas');
    setSearchQuery('');
  }, [currentHouseholdId, setFinancesScope]);

  // Keep financesScope aligned if user unlinks a house or drops below 2 linked houses
  useEffect(() => {
    if (financesScope === 'consolidated') {
      if (linkedHouseholds.length < 2) {
        setFinancesScope(currentHouseholdId);
      }
      return;
    }
    if (
      financesScope !== currentHouseholdId &&
      !linkedHouseholds.some((h) => h.id === financesScope)
    ) {
      setFinancesScope(currentHouseholdId);
    }
  }, [financesScope, currentHouseholdId, linkedHouseholds, setFinancesScope]);

  const activeDataset = useMemo<ScopedHouseholdFinanceDataset>(
    () => ({
      householdId: currentHouseholdId,
      inviteCode:
        linkedHouseholds.find((h) => h.id === currentHouseholdId)?.invite_code ||
        activeHouseholdLabel,
      label: activeHouseholdLabel,
      items,
      priceRecords,
      casualExpenses,
      extraItems,
      fuelRecords,
      vehicleMaintenances,
      vehicleDocuments,
      categories: availableCategories,
    }),
    [
      currentHouseholdId,
      activeHouseholdLabel,
      linkedHouseholds,
      items,
      priceRecords,
      casualExpenses,
      extraItems,
      fuelRecords,
      vehicleMaintenances,
      vehicleDocuments,
      availableCategories,
    ]
  );

  const loadExternalFinancesScope = useCallback(
    async (targetScope: string) => {
      if (isLoadingHousehold || !currentHouseholdId) {
        setRemoteScopedDatasets(null);
        setUnauthorizedIds([]);
        setScopeError(null);
        return;
      }

      if (targetScope === currentHouseholdId) {
        setRemoteScopedDatasets(null);
        setUnauthorizedIds([]);
        setScopeError(null);
        return;
      }

      // Clear any previous external datasets before re-validating PINs against Supabase
      setRemoteScopedDatasets(null);
      setUnauthorizedIds([]);

      // Strictly restrict query IDs to repoe_linked_households on this device
      const allowedIds =
        targetScope === 'consolidated'
          ? linkedHouseholds.map((h) => h.id)
          : linkedHouseholds.some((h) => h.id === targetScope)
          ? [targetScope]
          : [currentHouseholdId];

      const inviteCodesById: Record<string, string> = {};
      const labelsById: Record<string, string> = {};
      const pinsById: Record<string, string | null | undefined> = {};
      const activeSavedPin = readSavedHouseholdCredentials().pin;

      for (const h of linkedHouseholds) {
        inviteCodesById[h.id] = h.invite_code;
        labelsById[h.id] = h.label;
        pinsById[h.id] =
          readHousePin(h.id) ||
          (h.id === currentHouseholdId ? activeSavedPin : null);
      }

      const localDatasets: ScopedHouseholdFinanceDataset[] = [];
      const remoteIdsToFetch: string[] = [];
      const preUnauthorizedIds: string[] = [];

      for (const id of allowedIds) {
        if (!supabaseEnabled || id.startsWith('local-')) {
          if (id === currentHouseholdId) {
            localDatasets.push(activeDataset);
          } else {
            const cached = loadHouseholdScopedStorage(id);
            const houseMeta = linkedHouseholds.find((h) => h.id === id);
            localDatasets.push({
              householdId: id,
              inviteCode: houseMeta?.invite_code || id,
              label: houseMeta?.label || id,
              items: cached?.items ?? [],
              priceRecords: cached?.priceRecords ?? [],
              casualExpenses: cached?.casualExpenses ?? [],
              extraItems: cached?.extraItems ?? [],
              fuelRecords: cached?.fuelRecords ?? [],
              vehicleMaintenances: cached?.vehicleMaintenances ?? [],
              vehicleDocuments: cached?.vehicleDocuments ?? [],
              categories: cached?.categories ?? [],
            });
          }
        } else {
          const pin = pinsById[id]?.trim();
          const code = inviteCodesById[id]?.trim();
          if (!pin || !code) {
            preUnauthorizedIds.push(id);
          } else {
            // Verify EVERY Supabase house (including currentHouseholdId in Consolidado) against live invite_code + access_pin
            remoteIdsToFetch.push(id);
          }
        }
      }

      if (remoteIdsToFetch.length === 0) {
        setRemoteScopedDatasets(localDatasets);
        setUnauthorizedIds(preUnauthorizedIds);
        setScopeError(null);
        return;
      }

      setIsLoadingScope(true);
      setScopeError(null);
      try {
        const res = await fetchScopedFinancesFromSupabase({
          householdIds: remoteIdsToFetch,
          inviteCodesById,
          labelsById,
          pinsById,
        });

        const unauthList = Array.from(
          new Set([...preUnauthorizedIds, ...(res?.unauthorizedHouseholdIds ?? [])])
        );
        if (
          unauthList.includes(currentHouseholdId) &&
          onActiveHousePinInvalidated
        ) {
          onActiveHousePinInvalidated(
            'O PIN desta casa foi alterado em outro aparelho. Informe o novo PIN para continuar.',
            activeDataset.inviteCode
          );
          return;
        }

        // Purge stale cached PIN & data for any linked house whose PIN was changed remotely
        for (const unauthId of unauthList) {
          if (unauthId !== currentHouseholdId) {
            removeHousePin(unauthId);
            removeHouseholdScopedStorage(unauthId);
          }
        }

        const fetched = res?.datasets ?? [];
        const byId = new Map<string, ScopedHouseholdFinanceDataset>();
        for (const ds of localDatasets) byId.set(ds.householdId, ds);
        for (const ds of fetched) byId.set(ds.householdId, ds);

        const ordered: ScopedHouseholdFinanceDataset[] = [];
        for (const id of allowedIds) {
          const ds = byId.get(id);
          if (ds) ordered.push(ds);
        }

        setRemoteScopedDatasets(ordered);
        setUnauthorizedIds(unauthList);
      } catch (err) {
        setScopeError(
          err instanceof Error
            ? err.message
            : 'Erro ao buscar finanças das casas vinculadas.'
        );
      } finally {
        setIsLoadingScope(false);
      }
    },
    [
      isLoadingHousehold,
      currentHouseholdId,
      linkedHouseholds,
      activeDataset,
      supabaseEnabled,
      onActiveHousePinInvalidated,
    ]
  );

  useEffect(() => {
    void loadExternalFinancesScope(financesScope);
  }, [financesScope, loadExternalFinancesScope]);

  const handleValidateExternalPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinPromptHouseId) return;
    const targetHouse = linkedHouseholds.find((h) => h.id === pinPromptHouseId);
    if (!targetHouse?.invite_code) {
      setPinPromptError('Casa não encontrada na lista vinculada deste aparelho.');
      return;
    }
    setPinPromptError(null);
    setIsValidatingExternalPin(true);
    try {
      const verified = await verifyExternalHouseholdPin({
        householdId: pinPromptHouseId,
        inviteCode: targetHouse.invite_code,
        candidatePin: pinPromptValue,
      });
      if (verified.isDefaultPin) {
        setPinPromptError(
          'Esta casa ainda usa o PIN inicial 0000. Alterne para ela para definir um PIN pessoal antes de exibi-la no Consolidado.'
        );
        return;
      }
      saveHousePin(verified.householdId, verified.accessPin);
      setPinPromptHouseId(null);
      setPinPromptValue('');
      setPinPromptError(null);
      await loadExternalFinancesScope(financesScope);
    } catch (err) {
      setPinPromptError(
        err instanceof Error
          ? err.message
          : 'PIN incorreto para esta casa.'
      );
    } finally {
      setIsValidatingExternalPin(false);
    }
  };

  const effectiveDatasets = useMemo<ScopedHouseholdFinanceDataset[]>(() => {
    if (isLoadingHousehold) {
      return [];
    }
    if (financesScope === currentHouseholdId) {
      if (
        supabaseEnabled &&
        !currentHouseholdId.startsWith('local-') &&
        !linkedHouseholds.some((h) => h.id === currentHouseholdId)
      ) {
        return [];
      }
      return [activeDataset];
    }
    if (!remoteScopedDatasets) {
      return [];
    }
    // Keep active house slice always live with in-memory React state
    return remoteScopedDatasets.map((ds) =>
      ds.householdId === currentHouseholdId ? activeDataset : ds
    );
  }, [
    isLoadingHousehold,
    financesScope,
    currentHouseholdId,
    supabaseEnabled,
    linkedHouseholds,
    activeDataset,
    remoteScopedDatasets,
  ]);

  const isConsolidatedView = financesScope === 'consolidated';
  const showHouseOriginBadge =
    isConsolidatedView || linkedHouseholds.length > 1;
  const isViewingActiveHouseOnly = financesScope === currentHouseholdId;

  useEffect(() => {
    if (!focusedReceiptEntry) return;
    const monthKey =
      focusedReceiptEntry.date && focusedReceiptEntry.date.length >= 7
        ? focusedReceiptEntry.date.slice(0, 7)
        : 'all';
    setFinancesScope(currentHouseholdId);
    setSelectedMonth(monthKey);
    setSelectedEstablishment('all');
    setSelectedCategory('Todas');
    setSearchQuery('');
    setHistoryFilter('receipts');

    const estNorm = normalizeText(focusedReceiptEntry.marketName || '');
    const mercadoKey = `mercado::${currentHouseholdId}::${focusedReceiptEntry.date}::${estNorm}`;
    const fuelKey = `combustivel::${currentHouseholdId}::${focusedReceiptEntry.date}::${estNorm}`;
    setExpandedGroupIds((prev) => ({
      ...prev,
      [mercadoKey]: true,
      [fuelKey]: true,
    }));
  }, [focusedReceiptEntry, currentHouseholdId]);

  // Edit / Create modal state for Avulsos (casual_expenses & extra_items)
  const [editTarget, setEditTarget] = useState<EditModalTarget | null>(null);
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState<Category>('Outros');
  const [formCategoryManual, setFormCategoryManual] = useState(false);
  const [customCategoryMode, setCustomCategoryMode] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [formMarket, setFormMarket] = useState('');
  const [formDate, setFormDate] = useState(todayISO);
  const [formQty, setFormQty] = useState('1');
  const [formUnit, setFormUnit] = useState<Unit>('un');
  const [formUnitPrice, setFormUnitPrice] = useState('');
  const [markExtraAsPaid, setMarkExtraAsPaid] = useState(false);

  // Quick delete confirmation sheet state
  const [deleteTarget, setDeleteTarget] = useState<{
    kind:
      | 'extra'
      | 'casual'
      | 'price'
      | 'fuel'
      | 'vehicle_maintenance'
      | 'vehicle_document'
      | 'purchase_group';
    id: string;
    groupPayload?: {
      establishment: string;
      date: string;
      priceRecordIds: string[];
      casualExpenseIds: string[];
      fuelRecordIds: string[];
      maintenanceIds?: string[];
      documentIds?: string[];
    };
    payload: ConfirmDeletePayload;
  } | null>(null);

  const promptSwitchToHouseForEdit = (
    targetHouseholdId: string,
    targetLabel: string
  ) => {
    const targetHouse = linkedHouseholds.find(
      (h) => h.id === targetHouseholdId
    );
    setScopeNotice({
      message: `Este lançamento pertence à casa "${targetLabel}". Alterne para "${targetLabel}" para editar ou excluir.`,
      targetHouse,
    });
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === 'extra') {
      onDeleteExtraItem(deleteTarget.id);
    } else if (deleteTarget.kind === 'casual') {
      onDeleteCasualExpense(deleteTarget.id);
    } else if (deleteTarget.kind === 'price') {
      onDeletePriceRecord(deleteTarget.id);
    } else if (deleteTarget.kind === 'fuel') {
      onDeleteFuelRecord(deleteTarget.id);
    } else if (
      deleteTarget.kind === 'vehicle_maintenance' &&
      onDeleteVehicleMaintenance
    ) {
      onDeleteVehicleMaintenance(deleteTarget.id);
    } else if (
      deleteTarget.kind === 'vehicle_document' &&
      onDeleteVehicleDocument
    ) {
      onDeleteVehicleDocument(deleteTarget.id);
    } else if (
      deleteTarget.kind === 'purchase_group' &&
      deleteTarget.groupPayload &&
      onDeletePurchaseGroup
    ) {
      onDeletePurchaseGroup(deleteTarget.groupPayload);
    }
    setDeleteTarget(null);
  };

  const fallbackMember = lastUpdatedBy?.trim() || 'Casa';

  const mergedCategories = useMemo(
    () =>
      mergeAvailableCategories(
        availableCategories,
        ...effectiveDatasets.map((ds) => [
          ...ds.categories,
          ...ds.items.map((i) => i.category),
          ...ds.casualExpenses.map((c) => c.category),
          ...ds.extraItems.map((e) => e.category),
        ])
      ),
    [availableCategories, effectiveDatasets]
  );

  // Scoped tagged collections across selected household(s)
  const scopedItemsTagged = useMemo(
    () =>
      effectiveDatasets.flatMap((ds) =>
        ds.items.map((item) => ({
          item,
          householdId: ds.householdId,
          householdLabel: ds.label,
        }))
      ),
    [effectiveDatasets]
  );

  const scopedCasualTagged = useMemo(
    () =>
      effectiveDatasets.flatMap((ds) =>
        ds.casualExpenses.map((entry) => ({
          entry,
          householdId: ds.householdId,
          householdLabel: ds.label,
        }))
      ),
    [effectiveDatasets]
  );

  const scopedExtraTagged = useMemo(
    () =>
      effectiveDatasets.flatMap((ds) =>
        ds.extraItems.map((entry) => ({
          entry,
          householdId: ds.householdId,
          householdLabel: ds.label,
        }))
      ),
    [effectiveDatasets]
  );

  // Build unified normalized spending lines strictly from effectiveDatasets
  const allSpendingLines = useMemo<SpendingLineItem[]>(() => {
    const lines: SpendingLineItem[] = [];

    for (const ds of effectiveDatasets) {
      const dsItemsById = new Map(ds.items.map((item) => [item.id, item]));

      for (const pr of ds.priceRecords) {
        const pantryItem = dsItemsById.get(pr.itemId);
        const itemName = pantryItem?.name || 'Item da despensa';
        const itemCat = canonicalizeCategory(
          pantryItem?.category || 'Mercearia',
          mergedCategories
        );
        const qty = pr.quantity > 0 ? pr.quantity : 1;
        const total = Math.round(pr.unitPrice * qty * 100) / 100;
        lines.push({
          id: `${ds.householdId}::pr-${pr.id}`,
          rawId: pr.id,
          householdId: ds.householdId,
          householdLabel: ds.label,
          source: 'pantry_price',
          name: itemName,
          categoryLabel: itemCat,
          establishment: pr.marketName.trim() || 'Supermercado',
          date: pr.date,
          quantity: qty,
          unit: pantryItem?.unit || 'un',
          unitPrice: pr.unitPrice,
          totalAmount: total,
          bucket: itemCat === 'Outros' ? 'outros' : 'mercado',
          addedBy: pr.addedBy || fallbackMember,
          pantryItem,
        });
      }

      for (const ce of ds.casualExpenses) {
        const cat = canonicalizeCategory(ce.category, mergedCategories);
        const normCat = normalizeCategoryKey(cat);
        const isVehicleCat =
          normCat.includes('veiculo') || normCat.includes('manutencao');
        const qty = ce.quantity > 0 ? ce.quantity : 1;
        const total =
          ce.totalPrice !== 0
            ? ce.totalPrice
            : Math.round(qty * ce.unitPrice * 100) / 100;
        lines.push({
          id: `${ds.householdId}::cas-${ce.id}`,
          rawId: ce.id,
          householdId: ds.householdId,
          householdLabel: ds.label,
          source: 'casual',
          name: ce.name,
          categoryLabel: cat,
          establishment: ce.marketName.trim() || 'Compra avulsa',
          date: ce.date,
          quantity: qty,
          unit: ce.unit,
          unitPrice: ce.unitPrice,
          totalAmount: total,
          bucket:
            cat === 'Outros'
              ? 'outros'
              : isVehicleCat
              ? 'veiculos_manutencao'
              : 'avulsos',
          addedBy: ce.addedBy || fallbackMember,
        });
      }

      for (const ex of ds.extraItems) {
        const cat = canonicalizeCategory(ex.category, mergedCategories);
        const normCat = normalizeCategoryKey(cat);
        const isVehicleCat =
          normCat.includes('veiculo') || normCat.includes('manutencao');
        const qty = ex.quantity > 0 ? ex.quantity : 1;
        const unitP =
          ex.unitPrice != null && ex.unitPrice > 0 ? ex.unitPrice : 0;
        const total = Math.round(qty * unitP * 100) / 100;
        lines.push({
          id: `${ds.householdId}::ext-${ex.id}`,
          rawId: ex.id,
          householdId: ds.householdId,
          householdLabel: ds.label,
          source: 'extra',
          name: ex.name,
          categoryLabel: cat,
          establishment:
            ex.marketName?.trim() || 'Lista de compras (avulso)',
          date: ex.addedAt || todayISO,
          quantity: qty,
          unit: ex.unit,
          unitPrice: unitP,
          totalAmount: total,
          bucket:
            cat === 'Outros'
              ? 'outros'
              : isVehicleCat
              ? 'veiculos_manutencao'
              : 'avulsos',
          addedBy: ex.addedBy || fallbackMember,
        });
      }

      for (const fr of ds.fuelRecords) {
        lines.push({
          id: `${ds.householdId}::fuel-${fr.id}`,
          rawId: fr.id,
          householdId: ds.householdId,
          householdLabel: ds.label,
          source: 'fuel',
          name: fr.vehicleName
            ? `${fr.fuelType} · ${fr.vehicleName}`
            : fr.fuelType,
          categoryLabel: 'Combustível',
          establishment: fr.stationName.trim() || 'Posto de combustível',
          date: fr.date,
          quantity: fr.liters,
          unit: 'L',
          unitPrice: fr.pricePerLiter,
          totalAmount: fr.totalAmount,
          bucket: 'combustivel',
          addedBy: fallbackMember,
        });
      }

      for (const vm of ds.vehicleMaintenances) {
        if (vm.skipFinanceTotal) continue;
        if (!(vm.amount > 0)) continue;
        lines.push({
          id: `${ds.householdId}::vmaint-${vm.id}`,
          rawId: vm.id,
          householdId: ds.householdId,
          householdLabel: ds.label,
          source: 'vehicle_maintenance',
          name: vm.vehicleName ? `${vm.type} · ${vm.vehicleName}` : vm.type,
          categoryLabel: 'Veículos / Manutenção',
          establishment: vm.workshop?.trim() || 'Manutenção de veículo',
          date: vm.date,
          quantity: 1,
          unit: 'serv',
          unitPrice: vm.amount,
          totalAmount: vm.amount,
          bucket: 'veiculos_manutencao',
          addedBy: fallbackMember,
        });
      }

      for (const vd of ds.vehicleDocuments) {
        const amt = vd.amount ?? 0;
        if (!(amt > 0)) continue;
        const targetName =
          vd.vehicleName?.trim() || vd.holderOrLabel?.trim();
        lines.push({
          id: `${ds.householdId}::vdoc-${vd.id}`,
          rawId: vd.id,
          householdId: ds.householdId,
          householdLabel: ds.label,
          source: 'vehicle_document',
          name: targetName ? `${vd.docType} · ${targetName}` : vd.docType,
          categoryLabel: 'Veículos / Manutenção',
          establishment:
            vd.holderOrLabel?.trim() || 'Documentação e obrigações',
          date: vd.paidDate || vd.dueDate,
          quantity: 1,
          unit: 'doc',
          unitPrice: amt,
          totalAmount: amt,
          bucket: 'veiculos_manutencao',
          addedBy: fallbackMember,
        });
      }
    }

    return lines;
  }, [effectiveDatasets, mergedCategories, fallbackMember, todayISO]);

  // Distinct available months & establishments for filters
  const monthOptions = useMemo(() => {
    const set = new Set<string>([
      currentMonthKey,
      getPreviousMonthKey(currentMonthKey),
    ]);
    for (const line of allSpendingLines) {
      if (line.date && line.date.length >= 7) {
        set.add(line.date.slice(0, 7));
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [allSpendingLines, currentMonthKey]);

  const establishmentOptions = useMemo(() => {
    const set = new Set<string>();
    for (const line of allSpendingLines) {
      if (line.establishment) set.add(line.establishment);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [allSpendingLines]);

  const normalizedSearch = normalizeText(searchQuery);

  const matchesNonMonthFilters = (line: SpendingLineItem) => {
    if (
      selectedEstablishment !== 'all' &&
      line.establishment !== selectedEstablishment
    ) {
      return false;
    }
    if (normalizedSearch) {
      const hay = normalizeText(
        `${line.name} ${line.categoryLabel} ${line.establishment}`
      );
      if (!hay.includes(normalizedSearch)) return false;
    }
    return true;
  };

  const matchesCategoryFilter = (categoryLabel: string) => {
    if (selectedCategory === 'Todas') return true;
    return (
      normalizeCategoryKey(
        canonicalizeCategory(categoryLabel, mergedCategories)
      ) === normalizeCategoryKey(selectedCategory)
    );
  };

  const periodScopedLines = useMemo(
    () =>
      allSpendingLines.filter((line) => {
        if (
          selectedMonth !== 'all' &&
          !line.date.startsWith(`${selectedMonth}-`)
        ) {
          return false;
        }
        return matchesNonMonthFilters(line);
      }),
    [allSpendingLines, selectedMonth, selectedEstablishment, normalizedSearch]
  );

  // Dynamic categories with spending in the selected period + subtotals
  const dynamicPeriodCategories = useMemo(() => {
    const map = new Map<
      string,
      { label: string; amount: number; count: number }
    >();
    let totalAmount = 0;

    for (const line of periodScopedLines) {
      const canonical = canonicalizeCategory(
        line.categoryLabel,
        mergedCategories
      );
      const key = normalizeCategoryKey(canonical);
      totalAmount += line.totalAmount;
      const existing = map.get(key);
      if (existing) {
        existing.amount =
          Math.round((existing.amount + line.totalAmount) * 100) / 100;
        existing.count += 1;
      } else {
        map.set(key, {
          label: canonical,
          amount: Math.round(line.totalAmount * 100) / 100,
          count: 1,
        });
      }
    }

    const list = Array.from(map.values()).sort((a, b) => {
      if (b.amount !== a.amount) return b.amount - a.amount;
      return a.label.localeCompare(b.label, 'pt-BR');
    });

    return {
      totalAmount: Math.round(totalAmount * 100) / 100,
      totalCount: periodScopedLines.length,
      list,
    };
  }, [periodScopedLines, mergedCategories]);

  useEffect(() => {
    if (selectedCategory === 'Todas') return;
    const selectedKey = normalizeCategoryKey(selectedCategory);
    const stillExists = dynamicPeriodCategories.list.some(
      (c) => normalizeCategoryKey(c.label) === selectedKey
    );
    if (!stillExists) {
      setSelectedCategory('Todas');
    }
  }, [selectedCategory, dynamicPeriodCategories.list]);

  const filteredLines = useMemo(
    () =>
      periodScopedLines.filter((line) =>
        matchesCategoryFilter(line.categoryLabel)
      ),
    [periodScopedLines, selectedCategory, mergedCategories]
  );

  // Previous month total for comparison (respecting establishment/search/category filters)
  const previousMonthKey =
    selectedMonth === 'all' ? null : getPreviousMonthKey(selectedMonth);

  const previousMonthTotal = useMemo(() => {
    if (!previousMonthKey) return 0;
    return allSpendingLines
      .filter(
        (line) =>
          line.date.startsWith(`${previousMonthKey}-`) &&
          matchesNonMonthFilters(line) &&
          matchesCategoryFilter(line.categoryLabel)
      )
      .reduce((acc, line) => acc + line.totalAmount, 0);
  }, [
    allSpendingLines,
    previousMonthKey,
    selectedEstablishment,
    normalizedSearch,
    selectedCategory,
    mergedCategories,
  ]);

  // Monthly breakdown by 5 requested categories
  const categoryBreakdown = useMemo(() => {
    const totals: Record<SpendingBucket, { amount: number; count: number }> = {
      mercado: { amount: 0, count: 0 },
      avulsos: { amount: 0, count: 0 },
      combustivel: { amount: 0, count: 0 },
      veiculos_manutencao: { amount: 0, count: 0 },
      outros: { amount: 0, count: 0 },
    };

    for (const line of filteredLines) {
      totals[line.bucket].amount += line.totalAmount;
      totals[line.bucket].count += 1;
    }

    const grandTotal =
      Math.round(
        (totals.mercado.amount +
          totals.avulsos.amount +
          totals.combustivel.amount +
          totals.veiculos_manutencao.amount +
          totals.outros.amount) *
          100
      ) / 100;

    const rows: Array<{
      id: SpendingBucket;
      label: string;
      amount: number;
      count: number;
      percent: number;
      barColor: string;
    }> = [
      {
        id: 'mercado',
        label: 'Mercado / Despensa',
        amount: Math.round(totals.mercado.amount * 100) / 100,
        count: totals.mercado.count,
        percent:
          grandTotal > 0
            ? Math.round((totals.mercado.amount / grandTotal) * 100)
            : 0,
        barColor: 'bg-[#10B981]',
      },
      {
        id: 'avulsos',
        label: 'Itens Avulsos / Fora da Rotina',
        amount: Math.round(totals.avulsos.amount * 100) / 100,
        count: totals.avulsos.count,
        percent:
          grandTotal > 0
            ? Math.round((totals.avulsos.amount / grandTotal) * 100)
            : 0,
        barColor: 'bg-[#F59E0B]',
      },
      {
        id: 'combustivel',
        label: 'Combustível',
        amount: Math.round(totals.combustivel.amount * 100) / 100,
        count: totals.combustivel.count,
        percent:
          grandTotal > 0
            ? Math.round((totals.combustivel.amount / grandTotal) * 100)
            : 0,
        barColor: 'bg-slate-800',
      },
      {
        id: 'veiculos_manutencao',
        label: 'Veículos / Manutenção',
        amount: Math.round(totals.veiculos_manutencao.amount * 100) / 100,
        count: totals.veiculos_manutencao.count,
        percent:
          grandTotal > 0
            ? Math.round((totals.veiculos_manutencao.amount / grandTotal) * 100)
            : 0,
        barColor: 'bg-sky-600',
      },
      {
        id: 'outros',
        label: 'Outros',
        amount: Math.round(totals.outros.amount * 100) / 100,
        count: totals.outros.count,
        percent:
          grandTotal > 0
            ? Math.round((totals.outros.amount / grandTotal) * 100)
            : 0,
        barColor: 'bg-slate-400',
      },
    ];

    return { grandTotal, rows };
  }, [filteredLines]);

  const monthDiff =
    previousMonthKey !== null
      ? Math.round((categoryBreakdown.grandTotal - previousMonthTotal) * 100) /
        100
      : null;

  const monthDiffPct =
    previousMonthKey !== null && previousMonthTotal > 0
      ? Math.round(
          ((categoryBreakdown.grandTotal - previousMonthTotal) /
            previousMonthTotal) *
            100
        )
      : null;

  // Quick product search summary metrics
  const searchSummary = useMemo(() => {
    if (!normalizedSearch) return null;
    const totalSpent =
      Math.round(
        filteredLines.reduce((acc, l) => acc + l.totalAmount, 0) * 100
      ) / 100;
    const totalQty =
      Math.round(
        filteredLines.reduce((acc, l) => acc + l.quantity, 0) * 100
      ) / 100;
    return {
      count: filteredLines.length,
      totalSpent,
      totalQty,
    };
  }, [normalizedSearch, filteredLines]);

  // Per-house summary totals for Consolidated View
  const houseBreakdown = useMemo(() => {
    const totals = new Map<
      string,
      { householdId: string; label: string; amount: number; count: number }
    >();
    for (const ds of effectiveDatasets) {
      totals.set(ds.householdId, {
        householdId: ds.householdId,
        label: ds.label,
        amount: 0,
        count: 0,
      });
    }
    for (const line of filteredLines) {
      const entry = totals.get(line.householdId);
      if (entry) {
        entry.amount =
          Math.round((entry.amount + line.totalAmount) * 100) / 100;
        entry.count += 1;
      } else {
        totals.set(line.householdId, {
          householdId: line.householdId,
          label: line.householdLabel,
          amount: Math.round(line.totalAmount * 100) / 100,
          count: 1,
        });
      }
    }
    return Array.from(totals.values()).sort((a, b) => b.amount - a.amount);
  }, [effectiveDatasets, filteredLines]);

  // Filtered individual casual / out-of-routine records (both casualExpenses and extraItems)
  const filteredCasualExpenses = useMemo(
    () =>
      scopedCasualTagged
        .filter(({ entry: ce }) => {
          if (
            selectedMonth !== 'all' &&
            !ce.date.startsWith(`${selectedMonth}-`)
          ) {
            return false;
          }
          const est = ce.marketName.trim() || 'Compra avulsa';
          if (
            selectedEstablishment !== 'all' &&
            est !== selectedEstablishment
          ) {
            return false;
          }
          if (!matchesCategoryFilter(ce.category)) {
            return false;
          }
          if (normalizedSearch) {
            const hay = normalizeText(`${ce.name} ${ce.category} ${est}`);
            if (!hay.includes(normalizedSearch)) return false;
          }
          return true;
        })
        .sort((a, b) => b.entry.date.localeCompare(a.entry.date)),
    [
      scopedCasualTagged,
      selectedMonth,
      selectedEstablishment,
      selectedCategory,
      mergedCategories,
      normalizedSearch,
    ]
  );

  const filteredExtraItems = useMemo(
    () =>
      scopedExtraTagged
        .filter(({ entry: ex }) => {
          const exDate = ex.addedAt || todayISO;
          if (
            selectedMonth !== 'all' &&
            !exDate.startsWith(`${selectedMonth}-`)
          ) {
            return false;
          }
          const est = ex.marketName?.trim() || 'Lista de compras (avulso)';
          if (
            selectedEstablishment !== 'all' &&
            est !== selectedEstablishment
          ) {
            return false;
          }
          if (!matchesCategoryFilter(ex.category)) {
            return false;
          }
          if (normalizedSearch) {
            const hay = normalizeText(`${ex.name} ${ex.category} ${est}`);
            if (!hay.includes(normalizedSearch)) return false;
          }
          return true;
        })
        .sort((a, b) =>
          (b.entry.addedAt || '').localeCompare(a.entry.addedAt || '')
        ),
    [
      scopedExtraTagged,
      selectedMonth,
      selectedEstablishment,
      selectedCategory,
      mergedCategories,
      normalizedSearch,
      todayISO,
    ]
  );

  // Confirmed purchases / receipts grouped by (householdId + date + establishment + kind)
  const purchaseGroups = useMemo<PurchaseGroup[]>(() => {
    const groupsMap = new Map<string, PurchaseGroup>();

    for (const line of filteredLines) {
      if (line.source === 'extra') continue; // extra_items live in the dedicated Avulsos list until registered as paid
      const kind: PurchaseGroup['kind'] =
        line.source === 'fuel'
          ? 'combustivel'
          : line.source === 'vehicle_maintenance' ||
            line.source === 'vehicle_document'
          ? 'manutencao'
          : 'mercado';
      const key = `${kind}::${line.householdId}::${line.date}::${normalizeText(
        line.establishment
      )}`;
      const existing = groupsMap.get(key);
      if (existing) {
        existing.lines.push(line);
        existing.totalAmount =
          Math.round((existing.totalAmount + line.totalAmount) * 100) / 100;
        if (existing.addedBy === 'Casa' && line.addedBy !== 'Casa') {
          existing.addedBy = line.addedBy;
        }
      } else {
        groupsMap.set(key, {
          id: key,
          householdId: line.householdId,
          householdLabel: line.householdLabel,
          establishment: line.establishment,
          date: line.date,
          addedBy: line.addedBy,
          kind,
          totalAmount: line.totalAmount,
          lines: [line],
        });
      }
    }

    return Array.from(groupsMap.values()).sort((a, b) =>
      b.date.localeCompare(a.date)
    );
  }, [filteredLines]);

  // Product-level simple price comparison (products with referencePrice OR 2+ purchases)
  const productPriceComparisons = useMemo(() => {
    const rows: Array<{
      householdId: string;
      householdLabel: string;
      item: PantryItem;
      lastPaidPrice: number;
      lastMarket: string | null;
      lastDate: string | null;
      minPrice: number;
      cheapestMarket: string | null;
      recordsCount: number;
    }> = [];

    for (const ds of effectiveDatasets) {
      for (const item of ds.items) {
        const recs = ds.priceRecords
          .filter((r) => r.itemId === item.id && r.unitPrice > 0)
          .sort((a, b) => a.date.localeCompare(b.date));

        const hasRef = item.referencePrice != null && item.referencePrice > 0;
        const hasMultiplePurchases = recs.length >= 2;
        if (!hasRef && !hasMultiplePurchases) continue;

        const latestRec = recs[recs.length - 1];
        const lastPaidPrice =
          item.lastPaidPrice != null && item.lastPaidPrice > 0
            ? item.lastPaidPrice
            : latestRec?.unitPrice ?? 0;

        if (lastPaidPrice <= 0) continue;

        const recordPrices = recs.map((r) => r.unitPrice);
        const minFromRecords =
          recordPrices.length > 0 ? Math.min(...recordPrices) : lastPaidPrice;
        const minPrice = hasRef
          ? Math.min(item.referencePrice as number, minFromRecords)
          : minFromRecords;

        const cheapestRec = recs.find(
          (r) => Math.abs(r.unitPrice - minFromRecords) < 0.005
        );

        rows.push({
          householdId: ds.householdId,
          householdLabel: ds.label,
          item,
          lastPaidPrice,
          lastMarket: latestRec?.marketName ?? null,
          lastDate: latestRec?.date ?? null,
          minPrice,
          cheapestMarket: cheapestRec?.marketName ?? null,
          recordsCount: recs.length,
        });
      }
    }

    return rows.sort((a, b) => {
      const diffA = Math.abs(a.lastPaidPrice - a.minPrice);
      const diffB = Math.abs(b.lastPaidPrice - b.minPrice);
      return diffB - diffA;
    });
  }, [effectiveDatasets]);

  // Existing Market Basket Savings + Pantry Forecasts (strictly scoped to effectiveDatasets)
  const scopedItemsFlat = useMemo(
    () => effectiveDatasets.flatMap((ds) => ds.items),
    [effectiveDatasets]
  );
  const scopedPriceRecordsFlat = useMemo(
    () => effectiveDatasets.flatMap((ds) => ds.priceRecords),
    [effectiveDatasets]
  );

  const scopedItemOriginById = useMemo(() => {
    const map = new Map<
      string,
      { householdId: string; householdLabel: string }
    >();
    for (const entry of scopedItemsTagged) {
      map.set(entry.item.id, {
        householdId: entry.householdId,
        householdLabel: entry.householdLabel,
      });
    }
    return map;
  }, [scopedItemsTagged]);

  const allPantryComparison = analyzeShoppingListSavings(
    scopedItemsFlat.map((item) => ({
      item,
      quantity: item.lastPurchaseQuantity > 0 ? item.lastPurchaseQuantity : 1,
    })),
    scopedPriceRecordsFlat
  );

  const itemsWithForecast = scopedItemsTagged.map(
    ({ item, householdId, householdLabel }) => ({
      item,
      householdId,
      householdLabel,
      forecast: calculateForecast(item, todayISO),
    })
  );

  const next7Days = itemsWithForecast
    .filter(({ forecast }) => forecast.daysRemaining <= 7)
    .sort((a, b) => a.forecast.daysRemaining - b.forecast.daysRemaining);

  const highTurnover = [...itemsWithForecast]
    .sort((a, b) => {
      const cycleA =
        a.forecast.averageIntervalDays ?? a.forecast.expectedCycleDays;
      const cycleB =
        b.forecast.averageIntervalDays ?? b.forecast.expectedCycleDays;
      if (cycleA !== cycleB) return cycleA - cycleB;
      return b.forecast.purchaseCount - a.forecast.purchaseCount;
    })
    .slice(0, 6);

  const maxCycleDays = Math.max(
    1,
    ...highTurnover.map(
      ({ forecast }) =>
        forecast.averageIntervalDays ?? forecast.expectedCycleDays
    )
  );

  // Modal helpers for adding/editing Avulsos
  const openNewCasualModal = () => {
    setEditTarget({ kind: 'new_casual' });
    setFormName('');
    setFormCategory('Outros');
    setFormCategoryManual(false);
    setCustomCategoryMode(false);
    setCustomCategoryInput('');
    setFormMarket('');
    setFormDate(todayISO);
    setFormQty('1');
    setFormUnit('un');
    setFormUnitPrice('');
    setMarkExtraAsPaid(false);
  };

  const openEditCasualModal = (entry: CasualExpense) => {
    setEditTarget({ kind: 'casual', entry });
    setFormName(entry.name);
    setFormCategory(canonicalizeCategory(entry.category, mergedCategories));
    setFormCategoryManual(true);
    setCustomCategoryMode(false);
    setCustomCategoryInput('');
    setFormMarket(entry.marketName);
    setFormDate(entry.date);
    setFormQty(String(entry.quantity));
    setFormUnit(entry.unit);
    setFormUnitPrice(entry.unitPrice > 0 ? String(entry.unitPrice) : '');
    setMarkExtraAsPaid(false);
  };

  const openEditExtraModal = (
    entry: ExtraShoppingItem,
    defaultPaid = false
  ) => {
    setEditTarget({ kind: 'extra', entry });
    setFormName(entry.name);
    setFormCategory(canonicalizeCategory(entry.category, mergedCategories));
    setFormCategoryManual(true);
    setCustomCategoryMode(false);
    setCustomCategoryInput('');
    setFormMarket(entry.marketName || '');
    setFormDate(entry.addedAt || todayISO);
    setFormQty(String(entry.quantity));
    setFormUnit(entry.unit);
    setFormUnitPrice(
      entry.unitPrice != null && entry.unitPrice > 0
        ? String(entry.unitPrice)
        : ''
    );
    setMarkExtraAsPaid(defaultPaid);
  };

  const modalCategoryOptions = useMemo(
    () => mergeAvailableCategories(mergedCategories, [formCategory]),
    [mergedCategories, formCategory]
  );

  const handleApplyCustomModalCategory = () => {
    const trimmed = customCategoryInput.trim();
    if (!trimmed) {
      setCustomCategoryMode(false);
      return;
    }
    const canonical = canonicalizeCategory(trimmed, modalCategoryOptions);
    setFormCategory(canonical);
    setFormCategoryManual(true);
    setCustomCategoryMode(false);
    setCustomCategoryInput('');
  };

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    const cleanName = formName.trim();
    if (!cleanName) return;

    const resolvedCategory =
      customCategoryMode && customCategoryInput.trim()
        ? canonicalizeCategory(customCategoryInput, modalCategoryOptions)
        : canonicalizeCategory(formCategory, modalCategoryOptions);

    const qty = Math.max(0.01, Number(formQty.replace(',', '.')) || 1);
    const unitPrice = Math.max(
      0,
      Number(formUnitPrice.replace(',', '.')) || 0
    );
    const totalPrice = Math.round(qty * unitPrice * 100) / 100;
    const marketName = formMarket.trim() || 'Compra avulsa';

    if (editTarget.kind === 'new_casual') {
      if (!isConsolidatedView && financesScope !== currentHouseholdId) {
        setFinancesScope(currentHouseholdId);
      }
      onAddCasualExpense({
        name: cleanName,
        category: resolvedCategory,
        marketName,
        quantity: qty,
        unit: formUnit,
        unitPrice,
        totalPrice,
        date: formDate || todayISO,
      });
    } else if (editTarget.kind === 'casual') {
      onUpdateCasualExpense(editTarget.entry.id, {
        name: cleanName,
        category: resolvedCategory,
        marketName,
        quantity: qty,
        unit: formUnit,
        unitPrice,
        totalPrice,
        date: formDate || todayISO,
      });
    } else if (editTarget.kind === 'extra') {
      if (markExtraAsPaid) {
        onConvertExtraToCasual(editTarget.entry.id, {
          name: cleanName,
          category: resolvedCategory,
          quantity: qty,
          unit: formUnit,
          marketName,
          unitPrice,
          date: formDate || todayISO,
        });
      } else {
        onUpdateExtraItem(editTarget.entry.id, {
          name: cleanName,
          category: resolvedCategory,
          quantity: qty,
          unit: formUnit,
          unitPrice: unitPrice > 0 ? unitPrice : null,
          marketName: formMarket.trim() || undefined,
          addedAt: formDate || todayISO,
        });
      }
    }

    setEditTarget(null);
  };

  const totalAvulsosFilteredValue =
    Math.round(
      (filteredCasualExpenses.reduce(
        (acc, { entry: ce }) => acc + ce.totalPrice,
        0
      ) +
        filteredExtraItems.reduce(
          (acc, { entry: ex }) =>
            acc +
            (ex.unitPrice != null && ex.unitPrice > 0
              ? ex.unitPrice * ex.quantity
              : 0),
          0
        )) *
        100
    ) / 100;

  return (
    <div className="space-y-6 min-w-0">
      {/* Header + Multi-Household Scope Selector + Filters */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4 min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                {isConsolidatedView
                  ? 'Finanças · Consolidado'
                  : `Finanças · ${
                      linkedHouseholds.find((h) => h.id === financesScope)
                        ?.label || activeHouseholdLabel
                    }`}
              </h1>
              <p className="text-xs text-slate-500">
                {isConsolidatedView
                  ? `Visão unificada de ${effectiveDatasets.length} ${
                      effectiveDatasets.length === 1
                        ? 'casa vinculada'
                        : 'casas vinculadas'
                    } neste aparelho`
                  : 'Controle mensal, compras, avulsos, combustível e economia'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openNewCasualModal}
            className="min-h-[44px] max-w-full min-w-0 px-3.5 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span className="truncate">Novo Gasto Avulso</span>
          </button>
        </div>

        {/* Multi-Household Scope Switcher (Individual House vs Consolidated) */}
        {linkedHouseholds.length > 0 && (
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <Building2 className="w-3.5 h-3.5 text-[#059669]" />
                <span>Escopo Financeiro</span>
              </span>
              {!isViewingActiveHouseOnly && (
                <button
                  type="button"
                  onClick={() => void loadExternalFinancesScope(financesScope)}
                  disabled={isLoadingScope}
                  className="text-[11px] font-semibold text-[#059669] hover:text-emerald-800 inline-flex items-center gap-1"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isLoadingScope ? 'animate-spin' : ''}`}
                  />
                  <span>Atualizar casas</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {linkedHouseholds.map((house) => {
                const isSelected = financesScope === house.id;
                return (
                  <button
                    key={house.id}
                    type="button"
                    onClick={() => {
                      setScopeNotice(null);
                      setFinancesScope(house.id);
                    }}
                    className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1.5 border ${
                      isSelected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Home className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate max-w-[160px]">{house.label}</span>
                  </button>
                );
              })}

              {linkedHouseholds.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setScopeNotice(null);
                    setFinancesScope('consolidated');
                  }}
                  className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1.5 border ${
                    isConsolidatedView
                      ? 'bg-[#059669] border-[#059669] text-white'
                      : 'bg-white border-emerald-200 text-[#059669] hover:bg-emerald-50'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Consolidado (Todas)</span>
                </button>
              )}
            </div>
          </div>
        )}

        {scopeError && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-[#DC2626] font-medium">
            {scopeError}
          </div>
        )}

        {unauthorizedIds.length > 0 && (
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5 text-xs text-amber-950">
            <div className="flex items-start gap-2">
              <Lock className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1">
                <p className="font-bold text-amber-950">
                  PIN alterado ou pendente de validação
                </p>
                <p className="leading-relaxed">
                  Para proteger a privacidade, os dados das casas abaixo ficam ocultos até que o PIN atual seja validado no Supabase:
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {unauthorizedIds.map((id) => {
                const houseMeta = linkedHouseholds.find((h) => h.id === id);
                const label = houseMeta?.label || id;
                const isPromptingThis = pinPromptHouseId === id;

                return (
                  <div
                    key={id}
                    className="p-2.5 rounded-xl bg-white border border-amber-200/80 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-slate-900">{label}</span>
                        {houseMeta?.invite_code &&
                          houseMeta.invite_code !== label && (
                            <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                              ({houseMeta.invite_code})
                            </span>
                          )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (isPromptingThis) {
                              setPinPromptHouseId(null);
                              setPinPromptError(null);
                            } else {
                              setPinPromptHouseId(id);
                              setPinPromptValue('');
                              setPinPromptError(null);
                            }
                          }}
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#059669] text-white text-xs font-semibold hover:bg-emerald-700"
                        >
                          {isPromptingThis ? 'Cancelar' : 'Informar novo PIN'}
                        </button>
                        {houseMeta && onSwitchLinkedHousehold && (
                          <button
                            type="button"
                            onClick={() => void onSwitchLinkedHousehold(houseMeta)}
                            className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs font-semibold hover:bg-slate-100"
                          >
                            Alternar casa
                          </button>
                        )}
                      </div>
                    </div>

                    {isPromptingThis && (
                      <form
                        onSubmit={handleValidateExternalPinSubmit}
                        className="pt-1 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <div className="relative flex-1">
                            <input
                              type={showPinPrompt ? 'text' : 'password'}
                              inputMode="numeric"
                              pattern="[0-9]{4,6}"
                              maxLength={6}
                              autoFocus
                              required
                              value={pinPromptValue}
                              onChange={(e) =>
                                setPinPromptValue(sanitizePinInput(e.target.value))
                              }
                              placeholder="Digite o novo PIN (4 dígitos)"
                              className="w-full min-h-[38px] pl-3 pr-10 rounded-lg border border-slate-300 font-mono text-sm tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPinPrompt((prev) => !prev)}
                              aria-label={
                                showPinPrompt ? 'Ocultar PIN' : 'Mostrar PIN'
                              }
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[30px] min-w-[30px] flex items-center justify-center text-slate-400 hover:text-slate-700"
                            >
                              {showPinPrompt ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                          <button
                            type="submit"
                            disabled={isValidatingExternalPin}
                            className="min-h-[38px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 shrink-0"
                          >
                            {isValidatingExternalPin
                              ? 'Validando...'
                              : 'Validar PIN'}
                          </button>
                        </div>
                        {pinPromptError && (
                          <p className="text-[11px] font-medium text-[#DC2626]">
                            {pinPromptError}
                          </p>
                        )}
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {scopeNotice && (
          <div className="p-3 rounded-xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>{scopeNotice.message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {scopeNotice.targetHouse && onSwitchLinkedHousehold && (
                <button
                  type="button"
                  onClick={() => {
                    const target = scopeNotice.targetHouse;
                    setScopeNotice(null);
                    if (target) {
                      onSwitchLinkedHousehold(target);
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#10B981] hover:bg-[#059669] text-white font-semibold transition-colors"
                >
                  Alternar para {scopeNotice.targetHouse.label}
                </button>
              )}
              <button
                type="button"
                onClick={() => setScopeNotice(null)}
                className="text-slate-300 hover:text-white font-semibold"
              >
                Fechar
              </button>
            </div>
          </div>
        )}

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-3">
            <label htmlFor="fin-month-filter" className="sr-only">
              Filtrar por mês e ano
            </label>
            <select
              id="fin-month-filter"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            >
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
              <option value="all">Todo o período</option>
            </select>
          </div>

          <div className="sm:col-span-4">
            <label htmlFor="fin-establishment-filter" className="sr-only">
              Filtrar por estabelecimento
            </label>
            <select
              id="fin-establishment-filter"
              value={selectedEstablishment}
              onChange={(e) => setSelectedEstablishment(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            >
              <option value="all">Todos os estabelecimentos</option>
              {establishmentOptions.map((est) => (
                <option key={est} value={est}>
                  {est}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-5 relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar produto (ex.: leite, galão, gasolina)"
              aria-label="Buscar por nome de produto"
              className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            />
          </div>
        </div>

        {/* Dynamic Category Filter Tabs with Period Subtotals */}
        {dynamicPeriodCategories.list.length > 0 && (
          <div
            role="tablist"
            aria-label="Filtrar gastos por categoria"
            className="w-full max-w-full min-w-0 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedCategory === 'Todas'}
              onClick={() => setSelectedCategory('Todas')}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-1.5 ${
                selectedCategory === 'Todas'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
              }`}
            >
              <span>Todas</span>
              <span
                className={`font-mono tabular-nums ${
                  selectedCategory === 'Todas'
                    ? 'text-emerald-300'
                    : 'text-slate-500'
                }`}
              >
                {formatCurrencyBR(dynamicPeriodCategories.totalAmount)}
              </span>
            </button>

            {dynamicPeriodCategories.list.map((cat) => {
              const isSelected =
                selectedCategory !== 'Todas' &&
                normalizeCategoryKey(selectedCategory) ===
                  normalizeCategoryKey(cat.label);
              return (
                <button
                  key={cat.label}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedCategory(cat.label)}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span
                    className={`font-mono tabular-nums ${
                      isSelected ? 'text-emerald-300' : 'text-slate-500'
                    }`}
                  >
                    {formatCurrencyBR(cat.amount)}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Search period total banner */}
        {searchSummary && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-slate-800">
              Total gasto em <strong>&ldquo;{searchQuery.trim()}&rdquo;</strong>{' '}
              ({formatMonthLabel(selectedMonth)}):{' '}
              <strong className="font-mono tabular-nums text-[#059669]">
                {formatCurrencyBR(searchSummary.totalSpent)}
              </strong>{' '}
              <span className="text-slate-600 font-mono tabular-nums">
                · {searchSummary.count}{' '}
                {searchSummary.count === 1 ? 'lançamento' : 'lançamentos'} ·{' '}
                {formatQuantityBR(searchSummary.totalQty)} un/L/kg
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>Limpar</span>
            </button>
          </div>
        )}

        {/* Monthly Hero Summary + Category Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1 min-w-0">
          <div className="lg:col-span-5 p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col justify-between gap-3 min-w-0">
            <div>
              <span className="block text-xs font-medium text-slate-500">
                Total gasto · {formatMonthLabel(selectedMonth)}
              </span>
              <span className="block text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                {formatCurrencyBR(categoryBreakdown.grandTotal)}
              </span>
            </div>

            {previousMonthKey !== null ? (
              <div className="pt-2 border-t border-slate-200/80 text-xs">
                {previousMonthTotal <= 0 &&
                categoryBreakdown.grandTotal === 0 ? (
                  <span className="text-slate-500">
                    Sem registros neste mês ou em{' '}
                    {formatShortMonthLabel(previousMonthKey)}.
                  </span>
                ) : previousMonthTotal <= 0 ? (
                  <span className="text-slate-600">
                    Sem gastos registrados em{' '}
                    {formatShortMonthLabel(previousMonthKey)} para comparação.
                  </span>
                ) : monthDiff !== null && monthDiff <= 0 ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#059669]">
                    <TrendingDown className="w-4 h-4 shrink-0" />
                    <span className="font-mono tabular-nums">
                      -{formatCurrencyBR(Math.abs(monthDiff))}
                      {monthDiffPct !== null ? ` (${monthDiffPct}%)` : ''}
                    </span>
                    <span className="font-normal text-slate-600">
                      vs {formatShortMonthLabel(previousMonthKey)} (
                      <span className="font-mono tabular-nums">
                        {formatCurrencyBR(previousMonthTotal)}
                      </span>
                      )
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#DC2626]">
                    <TrendingUp className="w-4 h-4 shrink-0" />
                    <span className="font-mono tabular-nums">
                      +{formatCurrencyBR(monthDiff ?? 0)}
                      {monthDiffPct !== null ? ` (+${monthDiffPct}%)` : ''}
                    </span>
                    <span className="font-normal text-slate-600">
                      vs {formatShortMonthLabel(previousMonthKey)} (
                      <span className="font-mono tabular-nums">
                        {formatCurrencyBR(previousMonthTotal)}
                      </span>
                      )
                    </span>
                  </span>
                )}
              </div>
            ) : (
              <div className="pt-2 border-t border-slate-200/80 text-xs text-slate-600">
                Consolidado de {filteredLines.length} lançamentos sincronizados
              </div>
            )}
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            {categoryBreakdown.rows.map((cat) => (
              <div
                key={cat.id}
                className="p-3.5 rounded-xl bg-white border border-slate-200/80 flex flex-col justify-between gap-2 min-w-0"
              >
                <div className="flex items-baseline justify-between gap-2 min-w-0">
                  <span className="text-xs font-semibold text-slate-700 truncate">
                    {cat.label}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                    {cat.percent}%
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-base font-bold font-mono tabular-nums text-slate-900">
                    {formatCurrencyBR(cat.amount)}
                  </span>
                  <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {cat.count} {cat.count === 1 ? 'item' : 'itens'}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${cat.barColor} transition-all duration-300`}
                    style={{ width: `${Math.max(0, Math.min(100, cat.percent))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Consolidated Per-House Breakdown */}
        {isConsolidatedView && houseBreakdown.length > 0 && (
          <div className="pt-2 border-t border-slate-100 space-y-2">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total por Casa ({formatMonthLabel(selectedMonth)})
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {houseBreakdown.map((hb) => {
                const pct =
                  categoryBreakdown.grandTotal > 0
                    ? Math.round(
                        (hb.amount / categoryBreakdown.grandTotal) * 100
                      )
                    : 0;
                return (
                  <button
                    key={hb.householdId}
                    type="button"
                    onClick={() => setFinancesScope(hb.householdId)}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 hover:border-emerald-300 hover:bg-emerald-50/40 text-left space-y-1.5 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 truncate inline-flex items-center gap-1.5">
                        <Home className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                        <span className="truncate">{hb.label}</span>
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                        {pct}%
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                        {formatCurrencyBR(hb.amount)}
                      </span>
                      <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {hb.count}{' '}
                        {hb.count === 1 ? 'lançamento' : 'lançamentos'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 1. Histórico de Compras e Avulsos (Visibilidade total + Editar/Excluir) */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-5 min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-[#F59E0B] flex items-center justify-center shrink-0">
              <ReceiptText className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-bold text-slate-900">
                Histórico de Compras e Avulsos
              </h2>
              <p className="text-xs text-slate-500">
                Notas fiscais lidas, abastecimentos e lançamentos fora da rotina sincronizados
              </p>
            </div>
          </div>

          {/* Segmented filter */}
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 max-w-full min-w-0">
            {[
              { id: 'all' as const, label: 'Tudo' },
              { id: 'receipts' as const, label: 'Compras e Notas' },
              { id: 'casual' as const, label: 'Avulsos e Outros' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setHistoryFilter(tab.id)}
                className={`min-h-[36px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                  historyFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {historyFilter === 'all' &&
          purchaseGroups.length === 0 &&
          filteredCasualExpenses.length === 0 &&
          filteredExtraItems.length === 0 &&
          onOpenScanner && (
            <MascotEmptyState
              title="Nenhum lançamento encontrado neste período"
              description="Escaneie uma nota fiscal via QR Code, foto ou PDF para registrar compras, fretes, taxas e preços automaticamente."
              onOpenScanner={onOpenScanner}
            />
          )}

        {/* Sub-section A: Individual Casual / Out-of-Routine Items (casual_expenses + extra_items) */}
        {((historyFilter === 'all' &&
          (purchaseGroups.length > 0 ||
            filteredCasualExpenses.length > 0 ||
            filteredExtraItems.length > 0 ||
            !onOpenScanner)) ||
          historyFilter === 'casual') && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#F59E0B]" />
                <h3 className="text-sm font-bold text-slate-900">
                  Itens Avulsos / Fora da Rotina (
                  {filteredCasualExpenses.length + filteredExtraItems.length})
                </h3>
              </div>
              <span className="text-xs font-mono font-bold tabular-nums text-slate-900">
                Total: {formatCurrencyBR(totalAvulsosFilteredValue)}
              </span>
            </div>

            {filteredCasualExpenses.length === 0 &&
            filteredExtraItems.length === 0 ? (
              historyFilter === 'casual' && onOpenScanner ? (
                <MascotEmptyState
                  title="Nenhum lançamento avulso neste período"
                  description="Leia um recibo ou nota fiscal via QR Code, foto ou PDF para lançar gastos avulsos, fretes ou taxas."
                  onOpenScanner={onOpenScanner}
                />
              ) : (
                <p className="text-xs text-slate-500 py-2">
                  Nenhum item avulso encontrado com os filtros atuais. Itens adicionados na Lista de Compras (como na categoria &ldquo;Outros&rdquo;) ou classificados como Avulso na nota fiscal aparecem aqui.
                </p>
              )
            ) : (
              <ul className="divide-y divide-slate-100">
                {/* Active extra_items from Lista de Compras (households.extra_items) */}
                {filteredExtraItems.map(({ entry: ex, householdId, householdLabel }) => {
                  const total =
                    ex.unitPrice != null && ex.unitPrice > 0
                      ? Math.round(ex.unitPrice * ex.quantity * 100) / 100
                      : null;
                  const canMutateRow = householdId === currentHouseholdId;

                  return (
                    <li
                      key={`extra-${householdId}-${ex.id}`}
                      className="py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {ex.name}
                          </span>
                          {showHouseOriginBadge && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700 shrink-0">
                              {householdLabel}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                          <span className="font-medium text-amber-700">
                            Avulso na lista
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{ex.category}</span>
                          {ex.marketName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{ex.marketName}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatQuantityBR(ex.quantity)} {ex.unit}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatShortDateBR(ex.addedAt || todayISO)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>por {ex.addedBy || fallbackMember}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                        {total !== null ? (
                          <span className="font-mono text-xs sm:text-sm font-bold tabular-nums text-slate-900 mr-1">
                            {formatCurrencyBR(total)}
                          </span>
                        ) : canMutateRow ? (
                          <button
                            type="button"
                            onClick={() => openEditExtraModal(ex, true)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold hover:bg-amber-100 whitespace-nowrap"
                          >
                            Informar R$
                          </button>
                        ) : null}
                        {canMutateRow && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditExtraModal(ex, true)}
                              title="Registrar como compra paga"
                              aria-label={`Registrar ${ex.name} como compra paga`}
                              className="min-h-[40px] min-w-[40px] rounded-xl text-[#059669] hover:bg-emerald-50 flex items-center justify-center transition-colors"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditExtraModal(ex, false)}
                              aria-label={`Editar ${ex.name}`}
                              className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: 'extra',
                                  id: ex.id,
                                  payload: {
                                    itemName: ex.name,
                                    details: `${ex.category} · ${formatQuantityBR(
                                      ex.quantity
                                    )} ${ex.unit}${
                                      total !== null
                                        ? ` · ${formatCurrencyBR(total)}`
                                        : ''
                                    }`,
                                  },
                                })
                              }
                              aria-label={`Excluir ${ex.name}`}
                              className="min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:text-[#EF4444] hover:bg-red-50 flex items-center justify-center transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}

                {/* Recorded casual_expenses (from NFC-e or manual entry) */}
                {filteredCasualExpenses.map(({ entry: ce, householdId, householdLabel }) => {
                  const canMutateRow = householdId === currentHouseholdId;
                  return (
                    <li
                      key={`casual-${householdId}-${ce.id}`}
                      className="py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {ce.name}
                          </span>
                          {showHouseOriginBadge && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700 shrink-0">
                              {householdLabel}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                          <span>{ce.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{ce.marketName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatQuantityBR(ce.quantity)} {ce.unit}
                            {ce.unitPrice > 0
                              ? ` (${formatCurrencyBR(ce.unitPrice)}/${ce.unit})`
                              : ''}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatShortDateBR(ce.date)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>por {ce.addedBy || fallbackMember}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                        <span className="font-mono text-xs sm:text-sm font-bold tabular-nums text-slate-900 mr-1">
                          {formatCurrencyBR(ce.totalPrice)}
                        </span>
                        {canMutateRow ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditCasualModal(ce)}
                              aria-label={`Editar ${ce.name}`}
                              className="min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: 'casual',
                                  id: ce.id,
                                  payload: {
                                    itemName: ce.name,
                                    details: `${ce.marketName} · ${formatShortDateBR(
                                      ce.date
                                    )} · ${formatCurrencyBR(ce.totalPrice)}`,
                                  },
                                })
                              }
                              aria-label={`Excluir ${ce.name}`}
                              className="min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:text-[#EF4444] hover:bg-red-50 flex items-center justify-center transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              promptSwitchToHouseForEdit(
                                householdId,
                                householdLabel
                              )
                            }
                            className="min-h-[34px] px-2 rounded-lg border border-slate-200 text-[11px] font-medium text-slate-500 hover:text-slate-800"
                          >
                            {householdLabel}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* Sub-section B: Confirmed Purchases / Receipts / Fuelings */}
        {((historyFilter === 'all' &&
          (purchaseGroups.length > 0 ||
            filteredCasualExpenses.length > 0 ||
            filteredExtraItems.length > 0 ||
            !onOpenScanner)) ||
          historyFilter === 'receipts') && (
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Compras, Notas NFC-e e Abastecimentos ({purchaseGroups.length})
              </h3>
            </div>

            {focusedReceiptEntry && (
              <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
                <div className="text-emerald-900 min-w-0">
                  <span className="font-bold">Nota localizada:</span>{' '}
                  <span className="truncate">
                    {focusedReceiptEntry.marketName} (
                    {formatShortDateBR(focusedReceiptEntry.date)})
                  </span>
                </div>
                {onClearFocusedReceipt && (
                  <button
                    type="button"
                    onClick={onClearFocusedReceipt}
                    className="text-xs font-semibold text-emerald-800 hover:text-emerald-950 inline-flex items-center gap-1 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Fechar</span>
                  </button>
                )}
              </div>
            )}

            {purchaseGroups.length === 0 ? (
              historyFilter === 'receipts' && onOpenScanner ? (
                <MascotEmptyState
                  title="Nenhuma compra ou nota registrada"
                  description="Escaneie o QR Code, tire foto ou envie o PDF de uma nota fiscal para registrar seus gastos automaticamente."
                  onOpenScanner={onOpenScanner}
                />
              ) : (
                <p className="text-xs text-slate-500 py-2">
                  Nenhuma compra confirmada ou abastecimento registrado neste período.
                </p>
              )
            ) : (
              <div className="divide-y divide-slate-200/80 border border-slate-200/80 rounded-xl overflow-hidden">
                {purchaseGroups.map((group, idx) => {
                  const isExpanded =
                    expandedGroupIds[group.id] ?? idx < 2;
                  const isFocusedGroup =
                    focusedReceiptEntry != null &&
                    group.date === focusedReceiptEntry.date &&
                    normalizeText(group.establishment) ===
                      normalizeText(focusedReceiptEntry.marketName);
                  const canMutateGroup =
                    group.householdId === currentHouseholdId;

                  return (
                    <div
                      key={group.id}
                      className={isFocusedGroup ? 'bg-emerald-50/40' : 'bg-white'}
                    >
                      <div className="flex items-center justify-between gap-1 px-3.5 py-2.5 hover:bg-slate-50/80 transition-colors min-h-[56px]">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedGroupIds((prev) => ({
                              ...prev,
                              [group.id]: !isExpanded,
                            }))
                          }
                          className="flex-1 min-w-0 flex items-center justify-between gap-3 text-left py-0.5"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                group.kind === 'combustivel'
                                  ? 'bg-slate-100 text-slate-700'
                                  : group.kind === 'manutencao'
                                  ? 'bg-sky-50 text-sky-700'
                                  : 'bg-emerald-50 text-[#059669]'
                              }`}
                            >
                              {group.kind === 'combustivel' ? (
                                <Fuel className="w-4 h-4" />
                              ) : group.kind === 'manutencao' ? (
                                <Wrench className="w-4 h-4" />
                              ) : (
                                <ReceiptText className="w-4 h-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-bold text-slate-900 truncate">
                                  {group.establishment}
                                </span>
                                {showHouseOriginBadge && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700 shrink-0">
                                    {group.householdLabel}
                                  </span>
                                )}
                              </div>
                              <span className="block text-xs text-slate-500 truncate">
                                <span className="font-mono tabular-nums">
                                  {formatFullDateBR(group.date)}
                                </span>
                                {' · '}
                                {group.lines.length}{' '}
                                {group.lines.length === 1 ? 'item' : 'itens'}
                                {' · '}
                                Lançado por {group.addedBy}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                              {formatCurrencyBR(group.totalAmount)}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4 text-slate-400" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                        </button>

                        {onDeletePurchaseGroup && canMutateGroup && (
                          <button
                            type="button"
                            onClick={() => {
                              const priceRecordIds = group.lines
                                .filter((l) => l.source === 'pantry_price')
                                .map((l) => l.rawId);
                              const casualExpenseIds = group.lines
                                .filter((l) => l.source === 'casual')
                                .map((l) => l.rawId);
                              const fuelRecordIds = group.lines
                                .filter((l) => l.source === 'fuel')
                                .map((l) => l.rawId);
                              const maintenanceIds = group.lines
                                .filter(
                                  (l) => l.source === 'vehicle_maintenance'
                                )
                                .map((l) => l.rawId);
                              const documentIds = group.lines
                                .filter((l) => l.source === 'vehicle_document')
                                .map((l) => l.rawId);

                              setDeleteTarget({
                                kind: 'purchase_group',
                                id: group.id,
                                groupPayload: {
                                  establishment: group.establishment,
                                  date: group.date,
                                  priceRecordIds,
                                  casualExpenseIds,
                                  fuelRecordIds,
                                  maintenanceIds,
                                  documentIds,
                                },
                                payload: {
                                  itemName: `Lançamento em ${group.establishment}`,
                                  details: `${formatFullDateBR(group.date)} · ${
                                    group.lines.length
                                  } ${
                                    group.lines.length === 1 ? 'item' : 'itens'
                                  } · ${formatCurrencyBR(group.totalAmount)}`,
                                },
                              });
                            }}
                            aria-label={`Excluir lançamento em ${group.establishment}`}
                            title="Excluir lançamento completo"
                            className="min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:text-[#EF4444] hover:bg-red-50 flex items-center justify-center transition-colors shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {isExpanded && (
                        <ul className="px-3.5 pb-3 pt-1 divide-y divide-slate-100 bg-slate-50/50 border-t border-slate-100">
                          {group.lines.map((line) => {
                            const refPrice = line.pantryItem
                              ? line.pantryItem.referencePrice ?? null
                              : null;

                            return (
                              <li
                                key={line.id}
                                className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  {line.pantryItem && canMutateGroup ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onSelectItem(line.pantryItem!)
                                      }
                                      className="font-semibold text-slate-900 hover:text-[#059669] truncate text-left block"
                                    >
                                      {line.name}
                                    </button>
                                  ) : (
                                    <span className="font-semibold text-slate-900 truncate block">
                                      {line.name}
                                    </span>
                                  )}
                                  <span className="text-[11px] text-slate-500">
                                    {line.source === 'casual'
                                      ? 'Avulso'
                                      : line.categoryLabel}{' '}
                                    ·{' '}
                                    <span className="font-mono tabular-nums">
                                      {formatQuantityBR(line.quantity)}{' '}
                                      {line.unit} ×{' '}
                                      {formatCurrencyBR(line.unitPrice)}
                                    </span>
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {refPrice != null &&
                                    refPrice > 0 &&
                                    line.unitPrice > 0 && (
                                      <PriceComparisonTag
                                        compact
                                        currentPrice={line.unitPrice}
                                        referencePrice={refPrice}
                                      />
                                    )}
                                  <span className="font-mono font-bold tabular-nums text-slate-800 mr-0.5">
                                    {formatCurrencyBR(line.totalAmount)}
                                  </span>
                                  {line.source !== 'extra' && canMutateGroup && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const kind =
                                          line.source === 'pantry_price'
                                            ? 'price'
                                            : line.source === 'casual'
                                            ? 'casual'
                                            : line.source === 'vehicle_maintenance'
                                            ? 'vehicle_maintenance'
                                            : line.source === 'vehicle_document'
                                            ? 'vehicle_document'
                                            : 'fuel';
                                        setDeleteTarget({
                                          kind,
                                          id: line.rawId,
                                          payload: {
                                            itemName: line.name,
                                            details: `${
                                              line.establishment
                                            } · ${formatShortDateBR(
                                              line.date
                                            )} · ${formatCurrencyBR(
                                              line.totalAmount
                                            )}`,
                                          },
                                        });
                                      }}
                                      aria-label={`Excluir ${line.name}`}
                                      className="min-h-[38px] min-w-[38px] rounded-lg text-slate-400 hover:text-[#EF4444] hover:bg-red-50 flex items-center justify-center transition-colors"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3. Comparativo Simples de Preço (Último preço pago vs Menor preço registrado) */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4 min-w-0 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
              <PiggyBank className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-bold text-slate-900">
                Comparativo de Preços por Produto e Mercado
              </h2>
              <p className="text-xs text-slate-500">
                Último preço pago comparado ao menor preço de referência registrado
              </p>
            </div>
          </div>

          {allPantryComparison && allPantryComparison.estimatedSavings > 0 && (
            <div className="text-right">
              <span className="block text-[11px] text-slate-500">
                Economia total potencial
              </span>
              <span className="text-base font-extrabold font-mono tabular-nums text-[#059669]">
                {formatCurrencyBR(allPantryComparison.estimatedSavings)}
              </span>
            </div>
          )}
        </div>

        {/* Simple per-product comparison: last paid vs min reference */}
        {productPriceComparisons.length > 0 && (
          <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
            {productPriceComparisons.map((entry) => {
              const canOpenItem = entry.householdId === currentHouseholdId;
              return (
                <button
                  key={`${entry.householdId}-${entry.item.id}`}
                  type="button"
                  onClick={() => {
                    if (canOpenItem) {
                      onSelectItem(entry.item);
                    } else {
                      promptSwitchToHouseForEdit(
                        entry.householdId,
                        entry.householdLabel
                      );
                    }
                  }}
                  className="w-full px-3.5 py-3 bg-white hover:bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-left transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {entry.item.name}
                      </span>
                      {showHouseOriginBadge && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700 shrink-0">
                          {entry.householdLabel}
                        </span>
                      )}
                    </div>
                    <span className="block text-xs text-slate-500">
                      Menor preço:{' '}
                      <span className="font-mono font-semibold tabular-nums text-slate-700">
                        {formatCurrencyBR(entry.minPrice)}/{entry.item.unit}
                      </span>
                      {entry.cheapestMarket ? ` (${entry.cheapestMarket})` : ''}
                      {entry.lastMarket ? ` · Último em ${entry.lastMarket}` : ''}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                      {formatCurrencyBR(entry.lastPaidPrice)}/{entry.item.unit}
                    </span>
                    <PriceComparisonTag
                      currentPrice={entry.lastPaidPrice}
                      referencePrice={entry.minPrice}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {!allPantryComparison || allPantryComparison.itemDetails.length === 0 ? (
          productPriceComparisons.length === 0 && (
            <p className="text-xs text-slate-500 py-2">
              Escaneie ou registre notas fiscais de 2 ou mais mercados (ou informe um preço de referência) para comparar onde cada item sai mais barato.
            </p>
          )
        ) : (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs sm:text-sm text-slate-800">
              Considerando a despensa selecionada, o mercado mais econômico tem
              sido{' '}
              <strong className="text-[#059669]">
                {allPantryComparison.bestMarket}
              </strong>{' '}
              (economia estimada de{' '}
              <strong className="font-mono tabular-nums text-[#059669]">
                {formatCurrencyBR(allPantryComparison.estimatedSavings)}
              </strong>{' '}
              sobre {allPantryComparison.comparedMarket}).
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {allPantryComparison.itemDetails.map((detail) => {
                const origin = scopedItemOriginById.get(detail.item.id);
                const detailHouseholdId =
                  origin?.householdId ?? currentHouseholdId;
                const detailHouseholdLabel =
                  origin?.householdLabel ?? activeHouseholdLabel;
                const prices = getLatestPricesByMarket(
                  detail.item.id,
                  scopedPriceRecordsFlat
                );
                return (
                  <button
                    key={`${detailHouseholdId}-${detail.item.id}`}
                    type="button"
                    onClick={() => {
                      if (detailHouseholdId === currentHouseholdId) {
                        onSelectItem(detail.item);
                      } else {
                        promptSwitchToHouseForEdit(
                          detailHouseholdId,
                          detailHouseholdLabel
                        );
                      }
                    }}
                    className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/60 hover:bg-slate-50 text-left space-y-2 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {detail.item.name}
                        </span>
                        {showHouseOriginBadge && (
                          <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-slate-700 shrink-0">
                            {detailHouseholdLabel}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs font-bold tabular-nums text-[#059669] shrink-0">
                        Economia de {formatCurrencyBR(detail.totalSaving)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {prices.map((mp, idx) => (
                        <div
                          key={mp.marketName}
                          className="flex items-center justify-between text-xs"
                        >
                          <span
                            className={
                              idx === 0
                                ? 'font-semibold text-[#059669]'
                                : 'text-slate-600'
                            }
                          >
                            {mp.marketName}
                            {idx === 0 ? ' · Mais barato' : ''}
                          </span>
                          <span
                            className={`font-mono tabular-nums ${
                              idx === 0
                                ? 'font-bold text-[#059669]'
                                : 'text-slate-600'
                            }`}
                          >
                            {formatCurrencyBR(mp.unitPrice)}/{detail.item.unit}
                          </span>
                        </div>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Previsão 7 dias + Maior giro (preservado da aba Métricas) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start min-w-0">
        <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-[#F59E0B] flex items-center justify-center shrink-0">
                <CalendarClock className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-bold text-slate-900">
                  Previsão para os próximos 7 dias
                </h2>
                <p className="text-xs text-slate-500">
                  Itens em falta ou com término previsto na semana
                </p>
              </div>
            </div>
            <span className="font-mono text-sm font-bold tabular-nums text-slate-900 shrink-0">
              {next7Days.length}
            </span>
          </div>

          {next7Days.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              Nenhum item previsto para acabar nos próximos 7 dias.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {next7Days.map(({ item, householdId, householdLabel, forecast }) => (
                <li key={`${householdId}-${item.id}`} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (householdId === currentHouseholdId) {
                        onSelectItem(item);
                      } else {
                        promptSwitchToHouseForEdit(householdId, householdLabel);
                      }
                    }}
                    className="w-full py-3 flex items-center justify-between gap-2 sm:gap-3 text-left hover:bg-slate-50/70 rounded-lg px-1 transition-colors min-h-[52px] min-w-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {item.name}
                        </span>
                        {showHouseOriginBadge && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700 shrink-0">
                            {householdLabel}
                          </span>
                        )}
                      </div>
                      <span className="block text-xs text-slate-500 truncate">
                        {item.category} · Previsão{' '}
                        <span className="font-mono tabular-nums">
                          {formatShortDateBR(forecast.estimatedEndDate)}
                        </span>
                      </span>
                    </div>
                    <div className="text-right shrink-0">
                      <StatusIndicator
                        status={forecast.status}
                        daysRemaining={forecast.daysRemaining}
                        manuallyOutOfStock={item.manuallyOutOfStock}
                      />
                      <span className="block text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                        {item.manuallyOutOfStock || forecast.daysRemaining === 0
                          ? 'Agora'
                          : `em ~${forecast.daysRemaining}d`}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4 min-w-0 overflow-hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-bold text-slate-900">
                Itens com maior giro
              </h2>
              <p className="text-xs text-slate-500">
                Produtos comprados com maior frequência na casa
              </p>
            </div>
          </div>

          {highTurnover.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              Cadastre itens para visualizar a frequência de reposição.
            </p>
          ) : (
            <div className="space-y-3.5 min-w-0">
              {highTurnover.map(({ item, householdId, householdLabel, forecast }) => {
                const cycleDays =
                  forecast.averageIntervalDays ?? forecast.expectedCycleDays;
                const turnoverScore = Math.max(
                  18,
                  Math.round(
                    ((maxCycleDays - cycleDays + 5) / (maxCycleDays + 5)) * 100
                  )
                );

                return (
                  <button
                    key={`${householdId}-${item.id}`}
                    type="button"
                    onClick={() => {
                      if (householdId === currentHouseholdId) {
                        onSelectItem(item);
                      } else {
                        promptSwitchToHouseForEdit(householdId, householdLabel);
                      }
                    }}
                    className="w-full text-left space-y-1.5 group min-w-0"
                  >
                    <div className="flex items-baseline justify-between gap-2 text-xs min-w-0">
                      <span className="font-semibold text-slate-900 group-hover:text-[#059669] truncate inline-flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="truncate">{item.name}</span>
                        {showHouseOriginBadge && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700 shrink-0">
                            {householdLabel}
                          </span>
                        )}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600 shrink-0">
                        a cada <strong>{cycleDays}d</strong> ·{' '}
                        {forecast.purchaseCount}{' '}
                        {forecast.purchaseCount === 1 ? 'compra' : 'compras'}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#10B981] transition-all duration-300"
                        style={{ width: `${turnoverScore}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Add / Edit Avulso BottomSheet */}
      <BottomSheet
        open={editTarget !== null}
        onClose={() => setEditTarget(null)}
        title={
          editTarget?.kind === 'new_casual'
            ? 'Novo Gasto Avulso'
            : editTarget?.kind === 'extra'
            ? 'Editar Item Avulso da Lista'
            : 'Editar Gasto Avulso'
        }
        subtitle={`Gravado exclusivamente em ${activeHouseholdLabel} e sincronizado com esta casa`}
      >
        <form onSubmit={handleSaveModal} className="space-y-3.5">
          <div>
            <label
              htmlFor="fin-edit-name"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Produto ou descrição
            </label>
            <input
              id="fin-edit-name"
              type="text"
              required
              value={formName}
              onChange={(e) => {
                const nextName = e.target.value;
                setFormName(nextName);
                if (
                  editTarget?.kind === 'new_casual' &&
                  !formCategoryManual &&
                  !customCategoryMode &&
                  nextName.trim()
                ) {
                  setFormCategory(
                    inferCategoryFromName(
                      nextName,
                      formMarket,
                      modalCategoryOptions
                    )
                  );
                }
              }}
              placeholder="Ex.: Galão de 20L de água"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="fin-edit-cat"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Categoria
                </label>
                {editTarget?.kind === 'new_casual' &&
                  !formCategoryManual &&
                  formName.trim() && (
                    <span className="text-[11px] font-medium text-[#059669]">
                      Auto
                    </span>
                  )}
              </div>

              {customCategoryMode ? (
                <div className="flex items-center gap-1.5">
                  <input
                    id="fin-edit-cat"
                    type="text"
                    value={customCategoryInput}
                    onChange={(e) => setCustomCategoryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleApplyCustomModalCategory();
                      }
                    }}
                    placeholder="Ex.: Pet, Lazer..."
                    className="min-w-0 flex-1 min-h-[44px] px-3 rounded-xl border border-[#10B981] bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={handleApplyCustomModalCategory}
                    className="min-h-[44px] px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 shrink-0"
                  >
                    Ok
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomCategoryMode(false);
                      setCustomCategoryInput('');
                    }}
                    aria-label="Cancelar nova categoria"
                    className="min-h-[44px] min-w-[40px] rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 flex items-center justify-center shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <select
                  id="fin-edit-cat"
                  value={formCategory}
                  onChange={(e) => {
                    if (e.target.value === '__NEW__') {
                      setCustomCategoryMode(true);
                      setCustomCategoryInput('');
                    } else {
                      setFormCategory(e.target.value as Category);
                      setFormCategoryManual(true);
                    }
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                >
                  {modalCategoryOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="__NEW__">+ Nova categoria...</option>
                </select>
              )}
            </div>

            <div>
              <label
                htmlFor="fin-edit-date"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Data
              </label>
              <input
                id="fin-edit-date"
                type="date"
                max={todayISO}
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="fin-edit-market"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Estabelecimento / Local
            </label>
            <input
              id="fin-edit-market"
              type="text"
              value={formMarket}
              onChange={(e) => {
                const nextMarket = e.target.value;
                setFormMarket(nextMarket);
                if (
                  editTarget?.kind === 'new_casual' &&
                  !formCategoryManual &&
                  !customCategoryMode &&
                  (formName.trim() || nextMarket.trim())
                ) {
                  setFormCategory(
                    inferCategoryFromName(
                      formName,
                      nextMarket,
                      modalCategoryOptions
                    )
                  );
                }
              }}
              placeholder="Ex.: Distribuidora de Água / Mercado"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="fin-edit-qty"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Quantidade e unidade
              </label>
              <div className="flex">
                <input
                  id="fin-edit-qty"
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={formQty}
                  onChange={(e) => setFormQty(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-l-xl border border-r-0 border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
                <select
                  value={formUnit}
                  onChange={(e) => setFormUnit(e.target.value as Unit)}
                  aria-label="Unidade"
                  className="min-h-[44px] px-2.5 rounded-r-xl border border-slate-300 bg-slate-50 text-xs font-medium text-slate-800"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="fin-edit-price"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Valor unitário (R$)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                  R$
                </span>
                <input
                  id="fin-edit-price"
                  type="number"
                  step="0.01"
                  min="0"
                  value={formUnitPrice}
                  onChange={(e) => setFormUnitPrice(e.target.value)}
                  placeholder="0,00"
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
              </div>
            </div>
          </div>

          {editTarget?.kind === 'extra' && (
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 cursor-pointer">
              <input
                type="checkbox"
                checked={markExtraAsPaid}
                onChange={(e) => setMarkExtraAsPaid(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#059669] rounded shrink-0"
              />
              <span className="text-xs text-slate-800 leading-snug">
                <strong>Marcar como compra concluída/paga</strong> — registra no
                histórico financeiro e remove da Lista de Compras.
              </span>
            </label>
          )}

          <div className="pt-2 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="flex-1 min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="flex-[1.5] min-h-[46px] px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 active:scale-[0.98] transition-all"
            >
              Salvar e Sincronizar
            </button>
          </div>
        </form>
      </BottomSheet>

      <ConfirmDeleteSheet
        target={deleteTarget?.payload ?? null}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
