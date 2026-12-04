import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Fuel,
  History,
  Pencil,
  PiggyBank,
  Plus,
  ReceiptText,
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
  PantryItem,
  PriceRecord,
  UNITS,
  Unit,
  VehicleDocument,
  VehicleMaintenance,
} from '../types';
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
import { PriceComparisonTag } from '../components/PriceComparisonTag';
import { StatusIndicator } from '../components/StatusIndicator';

interface MetricsViewProps {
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
  onSelectItem: (item: PantryItem) => void;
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
}: MetricsViewProps & { lastUpdatedBy?: string | null }) {
  const todayISO = getTodayISO();
  const currentMonthKey = todayISO.slice(0, 7);

  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);
  const [selectedEstablishment, setSelectedEstablishment] =
    useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilterTab>('all');
  const [expandedGroupIds, setExpandedGroupIds] = useState<
    Record<string, boolean>
  >({});

  useEffect(() => {
    if (!focusedReceiptEntry) return;
    const monthKey =
      focusedReceiptEntry.date && focusedReceiptEntry.date.length >= 7
        ? focusedReceiptEntry.date.slice(0, 7)
        : 'all';
    setSelectedMonth(monthKey);
    setSelectedEstablishment('all');
    setSelectedCategory('Todas');
    setSearchQuery('');
    setHistoryFilter('receipts');

    const estNorm = normalizeText(focusedReceiptEntry.marketName || '');
    const mercadoKey = `mercado::${focusedReceiptEntry.date}::${estNorm}`;
    const fuelKey = `combustivel::${focusedReceiptEntry.date}::${estNorm}`;
    setExpandedGroupIds((prev) => ({
      ...prev,
      [mercadoKey]: true,
      [fuelKey]: true,
    }));
  }, [focusedReceiptEntry]);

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

  const itemsById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );

  const mergedCategories = useMemo(
    () =>
      mergeAvailableCategories(
        availableCategories,
        items.map((i) => i.category),
        casualExpenses.map((c) => c.category),
        extraItems.map((e) => e.category)
      ),
    [availableCategories, items, casualExpenses, extraItems]
  );

  // Build unified normalized spending lines across all household synced sources
  const allSpendingLines = useMemo<SpendingLineItem[]>(() => {
    const lines: SpendingLineItem[] = [];

    for (const pr of priceRecords) {
      const pantryItem = itemsById.get(pr.itemId);
      const itemName = pantryItem?.name || 'Item da despensa';
      const itemCat = canonicalizeCategory(
        pantryItem?.category || 'Mercearia',
        mergedCategories
      );
      const qty = pr.quantity > 0 ? pr.quantity : 1;
      const total = Math.round(pr.unitPrice * qty * 100) / 100;
      lines.push({
        id: `pr-${pr.id}`,
        rawId: pr.id,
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

    for (const ce of casualExpenses) {
      const cat = canonicalizeCategory(ce.category, mergedCategories);
      const normCat = normalizeCategoryKey(cat);
      const isVehicleCat =
        normCat.includes('veiculo') || normCat.includes('manutencao');
      const qty = ce.quantity > 0 ? ce.quantity : 1;
      const total =
        ce.totalPrice > 0
          ? ce.totalPrice
          : Math.round(qty * ce.unitPrice * 100) / 100;
      lines.push({
        id: `cas-${ce.id}`,
        rawId: ce.id,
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

    for (const ex of extraItems) {
      const cat = canonicalizeCategory(ex.category, mergedCategories);
      const normCat = normalizeCategoryKey(cat);
      const isVehicleCat =
        normCat.includes('veiculo') || normCat.includes('manutencao');
      const qty = ex.quantity > 0 ? ex.quantity : 1;
      const unitP = ex.unitPrice != null && ex.unitPrice > 0 ? ex.unitPrice : 0;
      const total = Math.round(qty * unitP * 100) / 100;
      lines.push({
        id: `ext-${ex.id}`,
        rawId: ex.id,
        source: 'extra',
        name: ex.name,
        categoryLabel: cat,
        establishment: ex.marketName?.trim() || 'Lista de compras (avulso)',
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

    for (const fr of fuelRecords) {
      lines.push({
        id: `fuel-${fr.id}`,
        rawId: fr.id,
        source: 'fuel',
        name: fr.vehicleName ? `${fr.fuelType} · ${fr.vehicleName}` : fr.fuelType,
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

    for (const vm of vehicleMaintenances) {
      if (vm.skipFinanceTotal) continue;
      if (!(vm.amount > 0)) continue;
      lines.push({
        id: `vmaint-${vm.id}`,
        rawId: vm.id,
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

    for (const vd of vehicleDocuments) {
      const amt = vd.amount ?? 0;
      if (!(amt > 0)) continue;
      const targetName = vd.vehicleName?.trim() || vd.holderOrLabel?.trim();
      lines.push({
        id: `vdoc-${vd.id}`,
        rawId: vd.id,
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

    return lines;
  }, [
    priceRecords,
    casualExpenses,
    extraItems,
    fuelRecords,
    vehicleMaintenances,
    vehicleDocuments,
    itemsById,
    mergedCategories,
    fallbackMember,
    todayISO,
  ]);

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

  // Filtered individual casual / out-of-routine records (both casualExpenses and extraItems)
  const filteredCasualExpenses = useMemo(
    () =>
      casualExpenses
        .filter((ce) => {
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
        .sort((a, b) => b.date.localeCompare(a.date)),
    [
      casualExpenses,
      selectedMonth,
      selectedEstablishment,
      selectedCategory,
      mergedCategories,
      normalizedSearch,
    ]
  );

  const filteredExtraItems = useMemo(
    () =>
      extraItems
        .filter((ex) => {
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
        .sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || '')),
    [
      extraItems,
      selectedMonth,
      selectedEstablishment,
      selectedCategory,
      mergedCategories,
      normalizedSearch,
      todayISO,
    ]
  );

  // Confirmed purchases / receipts grouped by (date + establishment + kind)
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
      const key = `${kind}::${line.date}::${normalizeText(line.establishment)}`;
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
      item: PantryItem;
      lastPaidPrice: number;
      lastMarket: string | null;
      lastDate: string | null;
      minPrice: number;
      cheapestMarket: string | null;
      recordsCount: number;
    }> = [];

    for (const item of items) {
      const recs = priceRecords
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
        item,
        lastPaidPrice,
        lastMarket: latestRec?.marketName ?? null,
        lastDate: latestRec?.date ?? null,
        minPrice,
        cheapestMarket: cheapestRec?.marketName ?? null,
        recordsCount: recs.length,
      });
    }

    return rows.sort((a, b) => {
      const diffA = Math.abs(a.lastPaidPrice - a.minPrice);
      const diffB = Math.abs(b.lastPaidPrice - b.minPrice);
      return diffB - diffA;
    });
  }, [items, priceRecords]);

  // Existing Market Basket Savings + Pantry Forecasts
  const allPantryComparison = analyzeShoppingListSavings(
    items.map((item) => ({
      item,
      quantity: item.lastPurchaseQuantity > 0 ? item.lastPurchaseQuantity : 1,
    })),
    priceRecords
  );

  const itemsWithForecast = items.map((item) => ({
    item,
    forecast: calculateForecast(item, todayISO),
  }));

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
      (filteredCasualExpenses.reduce((acc, ce) => acc + ce.totalPrice, 0) +
        filteredExtraItems.reduce(
          (acc, ex) =>
            acc +
            (ex.unitPrice != null && ex.unitPrice > 0
              ? ex.unitPrice * ex.quantity
              : 0),
          0
        )) *
        100
    ) / 100;

  return (
    <div className="space-y-6">
      {/* Header + Filters (Month/Year, Establishment, Product Search) */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900">
                Finanças da Casa
              </h1>
              <p className="text-xs text-slate-500">
                Controle mensal, compras, avulsos, combustível e economia
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openNewCasualModal}
            className="min-h-[44px] px-3.5 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Gasto Avulso</span>
          </button>
        </div>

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
            className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
          <div className="lg:col-span-5 p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col justify-between gap-3">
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

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {categoryBreakdown.rows.map((cat) => (
              <div
                key={cat.id}
                className="p-3.5 rounded-xl bg-white border border-slate-200/80 flex flex-col justify-between gap-2"
              >
                <div className="flex items-baseline justify-between gap-2">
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
                    style={{ width: `${Math.min(100, cat.percent)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 1. Histórico de Compras e Avulsos (Visibilidade total + Editar/Excluir) */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-[#F59E0B] flex items-center justify-center shrink-0">
              <ReceiptText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Histórico de Compras e Avulsos
              </h2>
              <p className="text-xs text-slate-500">
                Notas fiscais lidas, abastecimentos e lançamentos fora da rotina sincronizados
              </p>
            </div>
          </div>

          {/* Segmented filter */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100">
            {[
              { id: 'all' as const, label: 'Tudo' },
              { id: 'receipts' as const, label: 'Compras e Notas' },
              { id: 'casual' as const, label: 'Avulsos e Outros' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setHistoryFilter(tab.id)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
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

        {/* Sub-section A: Individual Casual / Out-of-Routine Items (casual_expenses + extra_items) */}
        {(historyFilter === 'all' || historyFilter === 'casual') && (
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
              <p className="text-xs text-slate-500 py-2">
                Nenhum item avulso encontrado com os filtros atuais. Itens adicionados na Lista de Compras (como na categoria &ldquo;Outros&rdquo;) ou classificados como Avulso na nota fiscal aparecem aqui.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {/* Active extra_items from Lista de Compras (households.extra_items) */}
                {filteredExtraItems.map((ex) => {
                  const total =
                    ex.unitPrice != null && ex.unitPrice > 0
                      ? Math.round(ex.unitPrice * ex.quantity * 100) / 100
                      : null;

                  return (
                    <li
                      key={`extra-${ex.id}`}
                      className="py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-slate-900 truncate">
                          {ex.name}
                        </span>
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
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEditExtraModal(ex, true)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold hover:bg-amber-100 whitespace-nowrap"
                          >
                            Informar R$
                          </button>
                        )}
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
                      </div>
                    </li>
                  );
                })}

                {/* Recorded casual_expenses (from NFC-e or manual entry) */}
                {filteredCasualExpenses.map((ce) => (
                  <li
                    key={`casual-${ce.id}`}
                    className="py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-900 truncate">
                        {ce.name}
                      </span>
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
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Sub-section B: Confirmed Purchases / Receipts / Fuelings */}
        {(historyFilter === 'all' || historyFilter === 'receipts') && (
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
              <p className="text-xs text-slate-500 py-2">
                Nenhuma compra confirmada ou abastecimento registrado neste período.
              </p>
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
                              <span className="block text-sm font-bold text-slate-900 truncate">
                                {group.establishment}
                              </span>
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

                        {onDeletePurchaseGroup && (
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
                                  {line.pantryItem ? (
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
                                  {line.source !== 'extra' && (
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
      <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
              <PiggyBank className="w-5 h-5" />
            </div>
            <div>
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
            {productPriceComparisons.map((entry) => (
              <button
                key={entry.item.id}
                type="button"
                onClick={() => onSelectItem(entry.item)}
                className="w-full px-3.5 py-3 bg-white hover:bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-left transition-colors"
              >
                <div className="min-w-0">
                  <span className="block text-sm font-bold text-slate-900 truncate">
                    {entry.item.name}
                  </span>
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
            ))}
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
              Considerando sua despensa completa, o mercado mais econômico tem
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
                const prices = getLatestPricesByMarket(
                  detail.item.id,
                  priceRecords
                );
                return (
                  <button
                    key={detail.item.id}
                    type="button"
                    onClick={() => onSelectItem(detail.item)}
                    className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/60 hover:bg-slate-50 text-left space-y-2 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {detail.item.name}
                      </span>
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
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-[#F59E0B] flex items-center justify-center shrink-0">
                <CalendarClock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Previsão para os próximos 7 dias
                </h2>
                <p className="text-xs text-slate-500">
                  Itens em falta ou com término previsto na semana
                </p>
              </div>
            </div>
            <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
              {next7Days.length}
            </span>
          </div>

          {next7Days.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              Nenhum item previsto para acabar nos próximos 7 dias.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {next7Days.map(({ item, forecast }) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 rounded-lg px-1.5 -mx-1.5 transition-colors min-h-[52px]"
                  >
                    <div className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-900 truncate">
                        {item.name}
                      </span>
                      <span className="block text-xs text-slate-500">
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

        <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div>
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
            <div className="space-y-3.5">
              {highTurnover.map(({ item, forecast }) => {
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
                    key={item.id}
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="w-full text-left space-y-1.5 group"
                  >
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 group-hover:text-[#059669] truncate">
                        {item.name}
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
        subtitle="Alterações sincronizadas imediatamente com todos os celulares da casa"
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
