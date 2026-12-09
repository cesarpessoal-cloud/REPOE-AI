import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Minus,
  Pencil,
  PiggyBank,
  Plus,
  QrCode,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import {
  Category,
  ExtraShoppingItem,
  PantryItem,
  PriceRecord,
  UNITS,
  Unit,
} from '../types';
import {
  canonicalizeCategory,
  inferCategoryFromName,
  mergeAvailableCategories,
  normalizeCategoryKey,
} from '../utils/categories';
import { formatQuantityBR, getTodayISO } from '../utils/dates';
import { calculateForecast } from '../utils/forecast';
import { analyzeShoppingListSavings, formatCurrencyBR } from '../utils/pricing';
import {
  ConfirmDeletePayload,
  ConfirmDeleteSheet,
} from '../components/ConfirmDeleteSheet';
import { MascotEmptyState } from '../components/MascotEmptyState';
import { PriceComparisonTag } from '../components/PriceComparisonTag';

interface ShoppingListViewProps {
  items: PantryItem[];
  extraItems: ExtraShoppingItem[];
  priceRecords: PriceRecord[];
  availableCategories?: string[];
  checkedPantryIds: string[];
  pantryQuantities: Record<string, number>;
  onTogglePantryCheck: (itemId: string) => void;
  onChangePantryQty: (itemId: string, qty: number) => void;
  onUpdateItemPrice: (itemId: string, lastPaidPrice: number | null) => void;
  onAddExtraItem: (item: {
    name: string;
    category: Category;
    quantity: number;
    unit: Unit;
    unitPrice?: number | null;
  }) => void;
  onToggleExtraCheck: (extraId: string) => void;
  onChangeExtraQty: (extraId: string, qty: number) => void;
  onRemoveExtraItem: (extraId: string) => void;
  onFinalizePurchase: () => void;
  onOpenScanner: () => void;
}

export function ShoppingListView({
  items,
  extraItems,
  priceRecords,
  availableCategories = [],
  checkedPantryIds,
  pantryQuantities,
  onTogglePantryCheck,
  onChangePantryQty,
  onUpdateItemPrice,
  onAddExtraItem,
  onToggleExtraCheck,
  onChangeExtraQty,
  onRemoveExtraItem,
  onFinalizePurchase,
  onOpenScanner,
}: ShoppingListViewProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<Category>('Mercearia');
  const [categoryManual, setCategoryManual] = useState(false);
  const [customCatMode, setCustomCatMode] = useState(false);
  const [customCatInput, setCustomCatInput] = useState('');
  const [newQty, setNewQty] = useState<number>(1);
  const [newUnit, setNewUnit] = useState<Unit>('un');
  const [newExtraPrice, setNewExtraPrice] = useState<string>('');
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editingPriceInput, setEditingPriceInput] = useState<string>('');
  const [deleteExtraTarget, setDeleteExtraTarget] = useState<{
    id: string;
    payload: ConfirmDeletePayload;
  } | null>(null);

  const todayISO = getTodayISO();

  const autoItems = items
    .map((item) => ({
      item,
      forecast: calculateForecast(item, todayISO),
    }))
    .filter(
      ({ forecast }) =>
        forecast.status === 'critical' || forecast.status === 'warning'
    );

  const totalListCount = autoItems.length + extraItems.length;
  const checkedAutoCount = autoItems.filter(({ item }) =>
    checkedPantryIds.includes(item.id)
  ).length;
  const checkedExtraCount = extraItems.filter((e) => e.checked).length;
  const totalChecked = checkedAutoCount + checkedExtraCount;

  // Smart economy calculation for the current shopping list
  const savingsSummary = analyzeShoppingListSavings(
    autoItems.map(({ item }) => ({
      item,
      quantity:
        pantryQuantities[item.id] ??
        (item.lastPurchaseQuantity > 0 ? item.lastPurchaseQuantity : 1),
    })),
    priceRecords
  );

  const mergedCategories = mergeAvailableCategories(
    availableCategories,
    items.map((i) => i.category),
    extraItems.map((e) => e.category),
    [newCategory]
  );

  // Group dynamically by category
  const grouped = mergedCategories
    .map((category) => {
      const catKey = normalizeCategoryKey(category);
      const pantryInCat = autoItems.filter(
        ({ item }) => normalizeCategoryKey(item.category) === catKey
      );
      const extrasInCat = extraItems.filter(
        (e) => normalizeCategoryKey(e.category) === catKey
      );
      return {
        category,
        pantryInCat,
        extrasInCat,
        count: pantryInCat.length + extrasInCat.length,
      };
    })
    .filter((group) => group.count > 0);

  const handleAddExtra = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const parsedPrice = Number(newExtraPrice.replace(',', '.').trim());
    const resolvedCategory =
      customCatMode && customCatInput.trim()
        ? canonicalizeCategory(customCatInput.trim(), mergedCategories)
        : canonicalizeCategory(newCategory, mergedCategories);

    onAddExtraItem({
      name: trimmed,
      category: resolvedCategory,
      quantity: Math.max(0.1, Number(newQty) || 1),
      unit: newUnit,
      unitPrice:
        Number.isFinite(parsedPrice) && parsedPrice > 0
          ? Math.round(parsedPrice * 100) / 100
          : null,
    });
    setNewName('');
    setNewQty(1);
    setNewExtraPrice('');
    setCategoryManual(false);
    setCustomCatMode(false);
    setCustomCatInput('');
    setShowAddForm(false);
  };

  return (
    <div className="space-y-4 pb-20 md:pb-4 min-w-0">
      {/* Header & Primary Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight truncate">
            Lista de Compras
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {totalListCount === 0
              ? 'Nenhum item faltando na despensa agora'
              : `${totalListCount} ${
                  totalListCount === 1 ? 'item previsto' : 'itens previstos'
                } · ${totalChecked} no carrinho`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          <button
            type="button"
            onClick={onOpenScanner}
            className="min-h-[44px] max-w-full min-w-0 px-3 sm:px-3.5 py-2 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all shadow-xs"
          >
            <QrCode className="w-4 h-4 shrink-0" />
            <span className="truncate">Escanear Nota (QR Code)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="min-h-[44px] max-w-full min-w-0 px-3 sm:px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs sm:text-sm font-semibold flex items-center gap-1.5 hover:bg-slate-50 active:scale-[0.98] transition-all"
          >
            <Plus className="w-4 h-4 text-[#059669] shrink-0" />
            <span>{showAddForm ? 'Fechar' : 'Avulso'}</span>
          </button>
        </div>
      </div>

      {/* Smart Market Savings Card */}
      {savingsSummary && savingsSummary.estimatedSavings > 0 && (
        <section className="p-4 rounded-2xl bg-emerald-50/80 border border-emerald-200 space-y-3 min-w-0 overflow-hidden">
          <div className="flex items-start justify-between gap-3 min-w-0">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-xl bg-[#059669] text-white flex items-center justify-center shrink-0">
                <PiggyBank className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#059669]">
                  Comparador de Economia
                </p>
                <p className="text-sm font-bold text-slate-900 mt-0.5 leading-snug">
                  Melhor opção para esta lista:{' '}
                  <span className="text-[#059669]">
                    {savingsSummary.bestMarket}
                  </span>{' '}
                  — economia estimada de{' '}
                  <span className="font-mono tabular-nums text-[#059669]">
                    {formatCurrencyBR(savingsSummary.estimatedSavings)}
                  </span>{' '}
                  em relação ao {savingsSummary.comparedMarket}
                </p>
                <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                  Estimativa em {savingsSummary.coveredItemsCount} itens:{' '}
                  <strong>{formatCurrencyBR(savingsSummary.bestMarketTotal)}</strong>{' '}
                  vs {formatCurrencyBR(savingsSummary.comparedMarketTotal)}
                </p>
              </div>
            </div>
          </div>

          {savingsSummary.itemDetails.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowBreakdown((prev) => !prev)}
                className="min-h-[36px] text-xs font-semibold text-[#059669] hover:text-emerald-800 flex items-center gap-1"
              >
                <span>
                  {showBreakdown
                    ? 'Ocultar comparação item a item'
                    : `Ver comparação item a item (${savingsSummary.itemDetails.length})`}
                </span>
                {showBreakdown ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {showBreakdown && (
                <ul className="mt-2 divide-y divide-emerald-200/60 bg-white rounded-xl border border-emerald-200/70 overflow-hidden">
                  {savingsSummary.itemDetails.map((detail) => (
                    <li
                      key={detail.item.id}
                      className="px-3.5 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-xs min-w-0"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold text-slate-900 block truncate">
                          {detail.item.name} ({formatQuantityBR(detail.quantity)}{' '}
                          {detail.item.unit})
                        </span>
                        <span className="text-slate-500">
                          Mais barato no{' '}
                          <strong className="text-[#059669]">
                            {detail.cheapestMarket}
                          </strong>{' '}
                          ({formatCurrencyBR(detail.cheapestUnitPrice)}/
                          {detail.item.unit}) vs {detail.highestMarket} (
                          {formatCurrencyBR(detail.highestUnitPrice)})
                        </span>
                      </div>
                      <span className="font-mono font-bold tabular-nums text-[#059669] shrink-0">
                        -{formatCurrencyBR(detail.totalSaving)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      {/* Inline manual item creator */}
      {showAddForm && (
        <form
          onSubmit={handleAddExtra}
          className="p-4 rounded-2xl bg-white border border-emerald-200 space-y-3"
        >
          <p className="text-xs font-bold text-slate-900">
            Adicionar item avulso à lista
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              required
              placeholder="Nome do item (ex.: Batata, Galão de 20L de água)"
              value={newName}
              onChange={(e) => {
                const next = e.target.value;
                setNewName(next);
                if (!categoryManual && !customCatMode && next.trim()) {
                  setNewCategory(
                    inferCategoryFromName(next, '', mergedCategories)
                  );
                }
              }}
              className="sm:col-span-4 min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            />
            {customCatMode ? (
              <div className="sm:col-span-2 flex">
                <input
                  type="text"
                  autoFocus
                  placeholder="Nova categoria..."
                  value={customCatInput}
                  onChange={(e) => setCustomCatInput(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-l-xl border border-r-0 border-emerald-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCustomCatMode(false);
                    setCustomCatInput('');
                  }}
                  aria-label="Voltar para categorias existentes"
                  className="min-h-[44px] px-2.5 rounded-r-xl border border-slate-300 bg-slate-50 text-xs text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <select
                value={newCategory}
                onChange={(e) => {
                  if (e.target.value === '__new__') {
                    setCustomCatMode(true);
                    setCategoryManual(true);
                  } else {
                    setNewCategory(e.target.value);
                    setCategoryManual(true);
                  }
                }}
                aria-label="Categoria do item avulso"
                className="sm:col-span-2 min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              >
                {mergedCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="__new__">+ Nova categoria...</option>
              </select>
            )}
            <div className="sm:col-span-2 flex">
              <input
                type="number"
                step="any"
                min="0.1"
                required
                value={newQty}
                onChange={(e) => setNewQty(Number(e.target.value))}
                aria-label="Quantidade"
                className="w-full min-h-[44px] px-3 rounded-l-xl border border-r-0 border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
              <select
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value as Unit)}
                aria-label="Unidade"
                className="min-h-[44px] px-2 rounded-r-xl border border-slate-300 bg-slate-50 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                R$
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="Valor (opc.)"
                value={newExtraPrice}
                onChange={(e) => setNewExtraPrice(e.target.value)}
                aria-label="Valor unitário opcional"
                className="w-full min-h-[44px] pl-8 pr-2.5 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
            <button
              type="submit"
              className="sm:col-span-2 min-h-[44px] px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 active:scale-[0.98] transition-all"
            >
              Incluir
            </button>
          </div>
        </form>
      )}

      {/* Desktop checkout summary bar */}
      {totalListCount > 0 && (
        <div className="hidden md:flex items-center justify-between gap-4 p-4 rounded-2xl bg-white border border-slate-200/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 flex items-center justify-center text-[#059669]">
              <ShoppingCart className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">
                {totalChecked === 0
                  ? 'Marque os itens colocados no carrinho'
                  : `${totalChecked} ${
                      totalChecked === 1 ? 'item marcado' : 'itens marcados'
                    } no carrinho`}
              </p>
              <p className="text-xs text-slate-500">
                Ao finalizar, o estoque e a data da última compra serão atualizados automaticamente.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={totalChecked === 0}
            onClick={onFinalizePurchase}
            className={`min-h-[46px] px-5 py-2.5 rounded-xl font-semibold text-sm flex items-center gap-2 transition-all whitespace-nowrap shrink-0 ${
              totalChecked > 0
                ? 'bg-[#059669] text-white hover:bg-emerald-700 active:scale-[0.98] shadow-sm'
                : 'bg-slate-100 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Check className="w-4 h-4" />
            <span>Finalizar Compra e Repor Estoque</span>
          </button>
        </div>
      )}

      {/* Grouped list */}
      {grouped.length === 0 ? (
        <MascotEmptyState
          title="Lista de compras vazia"
          description="Todos os itens previstos estão em dia. Leia uma nota fiscal via QR Code, foto ou PDF para atualizar preços e estoque, ou adicione um item avulso."
          onOpenScanner={onOpenScanner}
          secondaryActionLabel="Adicionar item avulso"
          onSecondaryAction={() => setShowAddForm(true)}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start min-w-0">
          {grouped.map((group) => (
            <section
              key={group.category}
              className="rounded-2xl bg-white border border-slate-200/80 overflow-hidden min-w-0"
            >
              <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2 min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate min-w-0">
                  {group.category}
                </h3>
                <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                  {group.count} {group.count === 1 ? 'item' : 'itens'}
                </span>
              </div>

              <ul className="divide-y divide-slate-100">
                {group.pantryInCat.map(({ item, forecast }) => {
                  const isChecked = checkedPantryIds.includes(item.id);
                  const qty =
                    pantryQuantities[item.id] ??
                    (item.lastPurchaseQuantity > 0 ? item.lastPurchaseQuantity : 1);
                  const step =
                    item.unit === 'g' || item.unit === 'ml'
                      ? 50
                      : item.unit === 'kg' || item.unit === 'L'
                      ? 0.5
                      : 1;

                  const savingMatch = savingsSummary?.itemDetails.find(
                    (d) => d.item.id === item.id
                  );

                  const isEditingPrice = editingPriceId === item.id;
                  const effectiveRefPrice =
                    item.referencePrice != null && item.referencePrice > 0
                      ? item.referencePrice
                      : savingMatch?.cheapestUnitPrice ?? null;

                  const handleStartPriceEdit = () => {
                    setEditingPriceId(item.id);
                    setEditingPriceInput(
                      item.lastPaidPrice != null && item.lastPaidPrice > 0
                        ? String(item.lastPaidPrice)
                        : ''
                    );
                  };

                  const handleSaveInlinePrice = (e: React.FormEvent) => {
                    e.preventDefault();
                    const cleaned = editingPriceInput.replace(',', '.').trim();
                    if (!cleaned) {
                      onUpdateItemPrice(item.id, null);
                    } else {
                      const num = Number(cleaned);
                      if (Number.isFinite(num) && num > 0) {
                        onUpdateItemPrice(
                          item.id,
                          Math.round(num * 100) / 100
                        );
                      }
                    }
                    setEditingPriceId(null);
                  };

                  return (
                    <li
                      key={item.id}
                      className={`px-3 py-2.5 transition-colors space-y-1.5 ${
                        isChecked ? 'bg-emerald-50/40' : 'bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => onTogglePantryCheck(item.id)}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left min-h-[44px] py-1 focus-visible:outline-2 focus-visible:outline-[#10B981] rounded-lg"
                          aria-pressed={isChecked}
                        >
                          <span
                            className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors ${
                              isChecked
                                ? 'bg-[#059669] border-[#059669] text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {isChecked && (
                              <Check className="w-4 h-4 stroke-[2.5]" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <span
                              className={`block text-sm font-semibold truncate ${
                                isChecked
                                  ? 'line-through text-slate-400'
                                  : 'text-slate-900'
                              }`}
                            >
                              {item.name}
                            </span>
                            <span className="block text-xs text-slate-500 truncate">
                              <span
                                className={
                                  forecast.status === 'critical'
                                    ? 'text-[#DC2626] font-medium'
                                    : 'text-amber-700 font-medium'
                                }
                              >
                                {item.manuallyOutOfStock ||
                                item.currentQuantity <= 0
                                  ? 'Em falta'
                                  : forecast.daysRemaining === 0
                                  ? 'Acaba hoje'
                                  : `Acaba em ~${forecast.daysRemaining} dias`}
                              </span>
                              {savingMatch && (
                                <>
                                  {' · '}
                                  <span className="text-[#059669] font-medium">
                                    Melhor: {savingMatch.cheapestMarket}
                                  </span>
                                </>
                              )}
                            </span>
                          </div>
                        </button>

                        {/* Inline quantity stepper */}
                        <div className="flex items-center gap-1 shrink-0 ml-auto">
                          <button
                            type="button"
                            aria-label={`Diminuir quantidade de ${item.name}`}
                            onClick={() =>
                              onChangePantryQty(
                                item.id,
                                Math.max(
                                  step === 50 ? 50 : 0.5,
                                  Math.round((qty - step) * 100) / 100
                                )
                              )
                            }
                            className="min-h-[40px] min-w-[34px] sm:min-w-[36px] rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-50 active:scale-95"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="min-w-[44px] sm:min-w-[54px] text-center text-xs font-mono font-semibold tabular-nums text-slate-900">
                            {formatQuantityBR(qty)} {item.unit}
                          </span>
                          <button
                            type="button"
                            aria-label={`Aumentar quantidade de ${item.name}`}
                            onClick={() =>
                              onChangePantryQty(
                                item.id,
                                Math.round((qty + step) * 100) / 100
                              )
                            }
                            className="min-h-[40px] min-w-[34px] sm:min-w-[36px] rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-50 active:scale-95"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Price & discrete comparison tag row */}
                      <div className="pl-9 flex flex-wrap items-center gap-2 min-w-0">
                        {isEditingPrice ? (
                          <form
                            onSubmit={handleSaveInlinePrice}
                            className="flex items-center gap-1.5"
                          >
                            <div className="relative">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                R$
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                autoFocus
                                placeholder="0,00"
                                value={editingPriceInput}
                                onChange={(e) =>
                                  setEditingPriceInput(e.target.value)
                                }
                                aria-label={`Preço atual de ${item.name}`}
                                className="w-24 min-h-[34px] pl-7 pr-2 rounded-lg border border-emerald-400 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                              />
                            </div>
                            <button
                              type="submit"
                              aria-label="Salvar preço"
                              className="min-h-[34px] min-w-[34px] rounded-lg bg-[#059669] text-white flex items-center justify-center hover:bg-emerald-700"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPriceId(null)}
                              aria-label="Cancelar edição de preço"
                              className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 bg-white text-slate-600 flex items-center justify-center hover:bg-slate-50"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={handleStartPriceEdit}
                              className="inline-flex items-center gap-1.5 min-h-[30px] px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-50/80 hover:bg-slate-100 text-xs text-slate-700 transition-colors"
                              title="Toque para atualizar o preço atual ou último preço pago"
                            >
                              {item.lastPaidPrice != null &&
                              item.lastPaidPrice > 0 ? (
                                <span className="font-mono font-semibold tabular-nums text-slate-900">
                                  {formatCurrencyBR(item.lastPaidPrice)}/
                                  {item.unit}
                                </span>
                              ) : (
                                <span className="text-slate-500 font-medium">
                                  Informar preço
                                </span>
                              )}
                              <Pencil
                                className="w-3 h-3 text-slate-400"
                                aria-hidden="true"
                              />
                            </button>

                            <PriceComparisonTag
                              currentPrice={item.lastPaidPrice}
                              referencePrice={effectiveRefPrice}
                            />

                            {effectiveRefPrice != null &&
                              effectiveRefPrice > 0 && (
                                <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  Menor: {formatCurrencyBR(effectiveRefPrice)}
                                </span>
                              )}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}

                {group.extrasInCat.map((extra) => {
                  const step =
                    extra.unit === 'g' || extra.unit === 'ml'
                      ? 50
                      : extra.unit === 'kg' || extra.unit === 'L'
                      ? 0.5
                      : 1;

                  return (
                    <li
                      key={extra.id}
                      className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3 py-2.5 transition-colors min-w-0 ${
                        extra.checked ? 'bg-emerald-50/40' : 'bg-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleExtraCheck(extra.id)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left min-h-[44px] py-1 focus-visible:outline-2 focus-visible:outline-[#10B981] rounded-lg"
                        aria-pressed={extra.checked}
                      >
                        <span
                          className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors ${
                            extra.checked
                              ? 'bg-[#059669] border-[#059669] text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {extra.checked && <Check className="w-4 h-4 stroke-[2.5]" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <span
                            className={`block text-sm font-semibold truncate ${
                              extra.checked
                                ? 'line-through text-slate-400'
                                : 'text-slate-900'
                            }`}
                          >
                            {extra.name}
                          </span>
                          <span className="block text-xs text-slate-500 truncate">
                            Item avulso
                            {extra.unitPrice != null && extra.unitPrice > 0 && (
                              <>
                                {' · '}
                                <span className="font-mono tabular-nums text-slate-700">
                                  {formatCurrencyBR(extra.unitPrice)}/{extra.unit}
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0 ml-auto">
                        <button
                          type="button"
                          aria-label={`Diminuir quantidade de ${extra.name}`}
                          onClick={() =>
                            onChangeExtraQty(
                              extra.id,
                              Math.max(
                                step === 50 ? 50 : 0.5,
                                Math.round((extra.quantity - step) * 100) / 100
                              )
                            )
                          }
                          className="min-h-[40px] min-w-[34px] rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-50"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="min-w-[44px] sm:min-w-[50px] text-center text-xs font-mono font-semibold tabular-nums text-slate-900">
                          {formatQuantityBR(extra.quantity)} {extra.unit}
                        </span>
                        <button
                          type="button"
                          aria-label={`Aumentar quantidade de ${extra.name}`}
                          onClick={() =>
                            onChangeExtraQty(
                              extra.id,
                              Math.round((extra.quantity + step) * 100) / 100
                            )
                          }
                          className="min-h-[40px] min-w-[34px] rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-50"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remover ${extra.name}`}
                          onClick={() =>
                            setDeleteExtraTarget({
                              id: extra.id,
                              payload: {
                                itemName: extra.name,
                                details: `${extra.category} · ${formatQuantityBR(
                                  extra.quantity
                                )} ${extra.unit}`,
                              },
                            })
                          }
                          className="min-h-[40px] min-w-[36px] rounded-lg text-slate-400 hover:text-[#EF4444] hover:bg-red-50 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {/* Mobile sticky checkout CTA above bottom nav */}
      {totalChecked > 0 && (
        <div className="md:hidden fixed bottom-[60px] left-0 right-0 z-30 px-4 py-2.5 bg-white/95 backdrop-blur-md border-t border-slate-200">
          <button
            type="button"
            onClick={onFinalizePurchase}
            className="w-full min-h-[48px] px-4 rounded-xl bg-[#059669] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-all"
          >
            <Check className="w-4 h-4" />
            <span>Finalizar Compra e Repor ({totalChecked})</span>
          </button>
        </div>
      )}

      <ConfirmDeleteSheet
        target={deleteExtraTarget?.payload ?? null}
        onCancel={() => setDeleteExtraTarget(null)}
        onConfirm={() => {
          if (deleteExtraTarget) {
            onRemoveExtraItem(deleteExtraTarget.id);
            setDeleteExtraTarget(null);
          }
        }}
      />
    </div>
  );
}
