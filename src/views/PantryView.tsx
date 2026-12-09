import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Plus,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import { Category, IgnoredItem, PantryItem } from '../types';
import { canonicalizeCategory, normalizeCategoryKey } from '../utils/categories';
import { formatQuantityBR, formatShortDateBR, getTodayISO } from '../utils/dates';
import { calculateForecast, getForecastPhrase } from '../utils/forecast';
import { formatCurrencyBR } from '../utils/pricing';
import { MascotEmptyState } from '../components/MascotEmptyState';
import { StatusIndicator } from '../components/StatusIndicator';

interface PantryViewProps {
  items: PantryItem[];
  ignoredItems: IgnoredItem[];
  onSelectItem: (item: PantryItem) => void;
  onOpenNewItem: () => void;
  onOpenScanner: () => void;
  onRestoreIgnoredItem: (ignoredId: string) => void;
}

export function PantryView({
  items,
  ignoredItems,
  onSelectItem,
  onOpenNewItem,
  onOpenScanner,
  onRestoreIgnoredItem,
}: PantryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<Category | 'Todas'>(
    'Todas'
  );
  const [showIgnored, setShowIgnored] = useState(false);

  const todayISO = getTodayISO();
  const normalizedQuery = searchQuery.trim().toLowerCase();

  // Dynamic category buttons strictly for categories that have registered items
  const dynamicCategories = useMemo(() => {
    const map = new Map<
      string,
      { label: string; count: number; subtotal: number }
    >();
    let totalSubtotal = 0;

    for (const item of items) {
      const label = canonicalizeCategory(item.category);
      const key = normalizeCategoryKey(label);
      const qtyForValue =
        item.currentQuantity > 0
          ? item.currentQuantity
          : item.lastPurchaseQuantity > 0
          ? item.lastPurchaseQuantity
          : 1;
      const itemVal =
        item.lastPaidPrice != null && item.lastPaidPrice > 0
          ? Math.round(item.lastPaidPrice * qtyForValue * 100) / 100
          : 0;
      totalSubtotal += itemVal;

      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        existing.subtotal = Math.round((existing.subtotal + itemVal) * 100) / 100;
      } else {
        map.set(key, { label, count: 1, subtotal: itemVal });
      }
    }

    const list = Array.from(map.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.label.localeCompare(b.label, 'pt-BR');
    });

    return {
      totalCount: items.length,
      totalSubtotal: Math.round(totalSubtotal * 100) / 100,
      list,
    };
  }, [items]);

  useEffect(() => {
    if (selectedCategory === 'Todas') return;
    const activeKey = normalizeCategoryKey(selectedCategory);
    const stillExists = dynamicCategories.list.some(
      (c) => normalizeCategoryKey(c.label) === activeKey
    );
    if (!stillExists) {
      setSelectedCategory('Todas');
    }
  }, [selectedCategory, dynamicCategories.list]);

  const filteredItems = items
    .filter((item) => {
      const matchesCat =
        selectedCategory === 'Todas' ||
        normalizeCategoryKey(item.category) ===
          normalizeCategoryKey(selectedCategory);
      const matchesQuery =
        !normalizedQuery ||
        item.name.toLowerCase().includes(normalizedQuery) ||
        item.category.toLowerCase().includes(normalizedQuery);
      return matchesCat && matchesQuery;
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  return (
    <div className="space-y-4 min-w-0">
      {/* Search + New Item */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar item na despensa..."
            aria-label="Buscar item na despensa"
            className="w-full min-h-[46px] pl-10 pr-9 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10B981] focus:border-[#10B981]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenNewItem}
          className="min-h-[46px] px-3 sm:px-4 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 shadow-xs"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Novo Item</span>
        </button>
      </div>

      {/* Dynamic category filter bar */}
      <div
        className="w-full max-w-full min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
        role="tablist"
        aria-label="Filtrar por categoria"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedCategory === 'Todas'}
          onClick={() => setSelectedCategory('Todas')}
          className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
            selectedCategory === 'Todas'
              ? 'bg-slate-900 text-white'
              : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
          }`}
        >
          <span>Todas</span>
          <span className="font-mono tabular-nums opacity-80">
            · {dynamicCategories.totalCount}
            {dynamicCategories.totalSubtotal > 0
              ? ` · ${formatCurrencyBR(dynamicCategories.totalSubtotal)}`
              : ''}
          </span>
        </button>

        {dynamicCategories.list.map((cat) => {
          const active =
            selectedCategory !== 'Todas' &&
            normalizeCategoryKey(selectedCategory) ===
              normalizeCategoryKey(cat.label);
          return (
            <button
              key={cat.label}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedCategory(cat.label)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
              }`}
            >
              <span>{cat.label}</span>
              <span className="font-mono tabular-nums opacity-80">
                · {cat.count}
                {cat.subtotal > 0 ? ` · ${formatCurrencyBR(cat.subtotal)}` : ''}
              </span>
            </button>
          );
        })}
      </div>

      {/* Catalog count */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs text-slate-500 px-0.5 min-w-0">
        <span>
          {filteredItems.length}{' '}
          {filteredItems.length === 1 ? 'item cadastrado' : 'itens cadastrados'}
        </span>
        <span>Toque em um item para ver histórico e ações</span>
      </div>

      {/* Item list */}
      {filteredItems.length === 0 ? (
        <MascotEmptyState
          title={
            items.length === 0
              ? 'Sua despensa ainda está vazia'
              : 'Nenhum item encontrado com este filtro'
          }
          description={
            items.length === 0
              ? 'Escaneie sua primeira nota fiscal via QR Code, foto ou PDF para preencher a despensa e acompanhar a duração dos itens automaticamente.'
              : 'Limpe a busca para ver todos os produtos cadastrados ou leia uma nova nota fiscal para atualizar seu estoque.'
          }
          onOpenScanner={onOpenScanner}
          secondaryActionLabel={
            searchQuery || selectedCategory !== 'Todas'
              ? 'Limpar filtros'
              : 'Cadastrar item manual'
          }
          onSecondaryAction={
            searchQuery || selectedCategory !== 'Todas'
              ? () => {
                  setSearchQuery('');
                  setSelectedCategory('Todas');
                }
              : onOpenNewItem
          }
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden md:grid md:grid-cols-2 md:divide-y-0 md:gap-px md:bg-slate-200/70 min-w-0">
          {filteredItems.map((item) => {
            const forecast = calculateForecast(item, todayISO);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item)}
                className="w-full min-w-0 text-left bg-white hover:bg-slate-50/80 active:bg-slate-100/70 px-3.5 sm:px-4 py-3.5 flex items-center justify-between gap-2.5 sm:gap-3 transition-colors min-h-[68px]"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="text-sm sm:text-base font-bold text-slate-900 truncate min-w-0 flex-1">
                      {item.name}
                    </span>
                    <StatusIndicator
                      status={forecast.status}
                      daysRemaining={forecast.daysRemaining}
                      manuallyOutOfStock={item.manuallyOutOfStock}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span>{item.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatQuantityBR(item.currentQuantity)} {item.unit}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{getForecastPhrase(item, forecast)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Compra {formatShortDateBR(item.lastPurchaseDate)}</span>
                  </div>
                </div>

                <ChevronRight
                  className="w-4 h-4 text-slate-400 shrink-0"
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      )}

      {/* Collapsible Ignored Items Footer Section */}
      <section className="pt-2">
        <button
          type="button"
          onClick={() => setShowIgnored((prev) => !prev)}
          aria-expanded={showIgnored}
          className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-white border border-slate-200/80 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Ban className="w-4 h-4 text-slate-500 shrink-0" />
            <div className="min-w-0">
              <span className="block text-sm font-bold text-slate-900 truncate">
                Itens Ignorados (Fora da Rotina)
              </span>
              <span className="block text-xs text-slate-500">
                {ignoredItems.length === 0
                  ? 'Nenhum item na lista de exclusão permanente'
                  : `${ignoredItems.length} ${
                      ignoredItems.length === 1
                        ? 'item ignorado automaticamente nas notas'
                        : 'itens ignorados automaticamente nas notas'
                    }`}
              </span>
            </div>
          </div>
          {showIgnored ? (
            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          )}
        </button>

        {showIgnored && (
          <div className="mt-2 rounded-2xl bg-white border border-slate-200/80 overflow-hidden">
            {ignoredItems.length === 0 ? (
              <p className="p-4 text-xs text-slate-500 text-center">
                Quando você escolher "Sempre Ignorar" em uma nota fiscal ou remover um item da rotina, ele aparecerá aqui para eventual restauração.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {ignoredItems.map((ig) => (
                  <li
                    key={ig.id}
                    className="px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 min-w-0"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-900 truncate">
                        {ig.name}
                      </span>
                      <span className="block text-xs text-slate-500 truncate">
                        {ig.category} · Ignorado em {formatShortDateBR(ig.ignoredAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRestoreIgnoredItem(ig.id)}
                      className="min-h-[40px] max-w-full min-w-0 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#059669] text-xs font-semibold flex items-center gap-1.5 hover:bg-emerald-100 active:scale-[0.98] transition-all shrink-0"
                    >
                      <Undo2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Restaurar para a Despensa</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
