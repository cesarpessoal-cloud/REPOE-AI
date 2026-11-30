import { useEffect, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { Category, PantryItem, UNITS, Unit } from '../types';
import {
  canonicalizeCategory,
  inferCategoryFromName,
  mergeAvailableCategories,
  normalizeCategoryKey,
} from '../utils/categories';
import { getTodayISO } from '../utils/dates';
import { BottomSheet } from './BottomSheet';
import { PriceComparisonTag } from './PriceComparisonTag';

export interface ItemFormValues {
  name: string;
  category: Category;
  currentQuantity: number;
  unit: Unit;
  lastPurchaseDate: string;
  warningMarginDays: number;
  initialEstimatedDays: number;
  referencePrice: number | null;
  lastPaidPrice: number | null;
}

interface ItemFormModalProps {
  open: boolean;
  editingItem: PantryItem | null;
  availableCategories?: string[];
  onClose: () => void;
  onSave: (values: ItemFormValues, editingId?: string) => void;
}

export function ItemFormModal({
  open,
  editingItem,
  availableCategories = [],
  onClose,
  onSave,
}: ItemFormModalProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Category>('Mercearia');
  const [categoryManuallyPicked, setCategoryManuallyPicked] = useState(false);
  const [customCategoryOpen, setCustomCategoryOpen] = useState(false);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [currentQuantity, setCurrentQuantity] = useState<number>(1);
  const [unit, setUnit] = useState<Unit>('un');
  const [lastPurchaseDate, setLastPurchaseDate] = useState<string>(getTodayISO());
  const [warningMarginDays, setWarningMarginDays] = useState<number>(3);
  const [initialEstimatedDays, setInitialEstimatedDays] = useState<number>(15);
  const [referencePriceInput, setReferencePriceInput] = useState<string>('');
  const [lastPaidPriceInput, setLastPaidPriceInput] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    setCustomCategoryOpen(false);
    setCustomCategoryInput('');
    if (editingItem) {
      setName(editingItem.name);
      setCategory(canonicalizeCategory(editingItem.category, availableCategories));
      setCategoryManuallyPicked(true);
      setCurrentQuantity(editingItem.currentQuantity || editingItem.lastPurchaseQuantity || 1);
      setUnit(editingItem.unit);
      setLastPurchaseDate(editingItem.lastPurchaseDate);
      setWarningMarginDays(editingItem.warningMarginDays);
      setInitialEstimatedDays(editingItem.initialEstimatedDays || 15);
      setReferencePriceInput(
        editingItem.referencePrice != null && editingItem.referencePrice > 0
          ? String(editingItem.referencePrice)
          : ''
      );
      setLastPaidPriceInput(
        editingItem.lastPaidPrice != null && editingItem.lastPaidPrice > 0
          ? String(editingItem.lastPaidPrice)
          : ''
      );
    } else {
      setName('');
      setCategory('Mercearia');
      setCategoryManuallyPicked(false);
      setCurrentQuantity(1);
      setUnit('un');
      setLastPurchaseDate(getTodayISO());
      setWarningMarginDays(3);
      setInitialEstimatedDays(15);
      setReferencePriceInput('');
      setLastPaidPriceInput('');
    }
  }, [open, editingItem]);

  const parseOptionalPrice = (raw: string): number | null => {
    const cleaned = raw.replace(',', '.').trim();
    if (!cleaned) return null;
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num <= 0) return null;
    return Math.round(num * 100) / 100;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave(
      {
        name: trimmed,
        category,
        currentQuantity: Math.max(0, Number(currentQuantity) || 0),
        unit,
        lastPurchaseDate,
        warningMarginDays: Math.max(1, Math.round(Number(warningMarginDays) || 3)),
        initialEstimatedDays: Math.max(1, Math.round(Number(initialEstimatedDays) || 15)),
        referencePrice: parseOptionalPrice(referencePriceInput),
        lastPaidPrice: parseOptionalPrice(lastPaidPriceInput),
      },
      editingItem?.id
    );
    onClose();
  };

  const parsedRefPreview = parseOptionalPrice(referencePriceInput);
  const parsedLastPreview = parseOptionalPrice(lastPaidPriceInput);

  const hasMultipleRecords = (editingItem?.history.filter((h) => h.type === 'purchase').length ?? 0) >= 2;

  const mergedCategories = mergeAvailableCategories(availableCategories, [
    category,
  ]);

  const handleApplyCustomCategory = () => {
    const trimmed = customCategoryInput.trim();
    if (!trimmed) {
      setCustomCategoryOpen(false);
      return;
    }
    const canonical = canonicalizeCategory(trimmed, mergedCategories);
    setCategory(canonical);
    setCategoryManuallyPicked(true);
    setCustomCategoryOpen(false);
    setCustomCategoryInput('');
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={editingItem ? 'Editar item' : 'Novo item na despensa'}
      subtitle={
        editingItem
          ? 'Ajuste os dados e parâmetros de aviso deste item'
          : 'Cadastre um item para acompanhar e prever a reposição'
      }
      footer={
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl border border-zinc-300 bg-white text-zinc-700 font-semibold text-sm hover:bg-zinc-50 active:scale-[0.98] transition-all"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="item-form"
            className="flex-[1.6] min-h-[48px] px-4 py-2.5 rounded-xl bg-[#059669] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-emerald-700 active:scale-[0.98] transition-all shadow-sm"
          >
            <Check className="w-4 h-4" />
            <span>{editingItem ? 'Salvar alterações' : 'Adicionar à despensa'}</span>
          </button>
        </div>
      }
    >
      <form id="item-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="item-name" className="block text-sm font-medium text-zinc-700 mb-1.5">
            Nome do item
          </label>
          <input
            id="item-name"
            type="text"
            required
            placeholder="Ex.: Sabão em pó, Azeite, Queijo..."
            value={name}
            onChange={(e) => {
              const nextName = e.target.value;
              setName(nextName);
              if (!editingItem && !categoryManuallyPicked && nextName.trim()) {
                setCategory(
                  inferCategoryFromName(nextName, '', mergedCategories)
                );
              }
            }}
            className="w-full min-h-[46px] px-3.5 rounded-xl border border-zinc-300 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="block text-sm font-medium text-zinc-700">
              Categoria
            </span>
            <button
              type="button"
              onClick={() => setCustomCategoryOpen((prev) => !prev)}
              className="text-xs font-semibold text-[#059669] hover:text-emerald-800 inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova categoria</span>
            </button>
          </div>

          {customCategoryOpen && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={customCategoryInput}
                onChange={(e) => setCustomCategoryInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyCustomCategory();
                  }
                }}
                placeholder="Ex.: Pet, Bebê, Suplementos..."
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-emerald-300 text-xs sm:text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="button"
                onClick={handleApplyCustomCategory}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#059669] text-white text-xs font-semibold hover:bg-emerald-700 shrink-0"
              >
                Usar
              </button>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {mergedCategories.map((cat) => {
              const active =
                normalizeCategoryKey(category) === normalizeCategoryKey(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCategory(cat);
                    setCategoryManuallyPicked(true);
                  }}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all whitespace-nowrap ${
                    active
                      ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                      : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-300'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="item-qty" className="block text-sm font-medium text-zinc-700 mb-1.5">
              Quantidade {editingItem ? 'atual' : 'comprada'}
            </label>
            <input
              id="item-qty"
              type="number"
              step="any"
              min="0"
              required
              value={currentQuantity}
              onChange={(e) => setCurrentQuantity(Number(e.target.value))}
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-zinc-300 text-sm font-mono tabular-nums text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
            />
          </div>

          <div>
            <label htmlFor="item-unit" className="block text-sm font-medium text-zinc-700 mb-1.5">
              Unidade
            </label>
            <select
              id="item-unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value as Unit)}
              className="w-full min-h-[46px] px-3 rounded-xl border border-zinc-300 bg-white text-sm font-medium text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="item-date" className="block text-sm font-medium text-zinc-700 mb-1.5">
              Última compra
            </label>
            <input
              id="item-date"
              type="date"
              required
              max={getTodayISO()}
              value={lastPurchaseDate}
              onChange={(e) => setLastPurchaseDate(e.target.value)}
              className="w-full min-h-[46px] px-3 rounded-xl border border-zinc-300 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
            />
          </div>

          <div>
            <label htmlFor="item-margin" className="block text-sm font-medium text-zinc-700 mb-1.5">
              Avisar antes (dias)
            </label>
            <input
              id="item-margin"
              type="number"
              min="1"
              max="30"
              required
              value={warningMarginDays}
              onChange={(e) => setWarningMarginDays(Number(e.target.value))}
              className="w-full min-h-[46px] px-3.5 rounded-xl border border-zinc-300 text-sm font-mono tabular-nums text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="item-initial-days"
            className="block text-sm font-medium text-zinc-700 mb-1.5"
          >
            Duração estimada inicial (dias)
          </label>
          <input
            id="item-initial-days"
            type="number"
            min="1"
            max="365"
            required
            value={initialEstimatedDays}
            onChange={(e) => setInitialEstimatedDays(Number(e.target.value))}
            className="w-full min-h-[46px] px-3.5 rounded-xl border border-zinc-300 text-sm font-mono tabular-nums text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
          />
          <p className="text-xs text-zinc-500 mt-1.5">
            {hasMultipleRecords
              ? 'Este item já possui 2+ registros: o cálculo automático usa o histórico real de consumo.'
              : 'Usado para gerar a previsão inicial; recalibrado automaticamente nas próximas reposições.'}
          </p>
        </div>

        <div className="pt-2 border-t border-zinc-200/80 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-700">
              Comparativo de preço (opcional)
            </span>
            <PriceComparisonTag
              currentPrice={parsedLastPreview}
              referencePrice={parsedRefPreview}
              compact
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="item-ref-price"
                className="block text-xs font-medium text-zinc-700 mb-1.5"
              >
                Preço de Referência (Menor Preço)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400">
                  R$
                </span>
                <input
                  id="item-ref-price"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0,00"
                  value={referencePriceInput}
                  onChange={(e) => setReferencePriceInput(e.target.value)}
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-zinc-300 text-sm font-mono tabular-nums text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="item-last-price"
                className="block text-xs font-medium text-zinc-700 mb-1.5"
              >
                Último Preço Pago
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400">
                  R$
                </span>
                <input
                  id="item-last-price"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0,00"
                  value={lastPaidPriceInput}
                  onChange={(e) => setLastPaidPriceInput(e.target.value)}
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-zinc-300 text-sm font-mono tabular-nums text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                />
              </div>
            </div>
          </div>
          <p className="text-[11px] text-zinc-500">
            Preenchidos automaticamente ao ler uma nota fiscal NFC-e ou ajustados manualmente.
          </p>
        </div>
      </form>
    </BottomSheet>
  );
}
