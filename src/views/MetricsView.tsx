import {
  CalendarClock,
  History,
  PiggyBank,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { CasualExpense, PantryItem, PriceRecord } from '../types';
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
import { StatusIndicator } from '../components/StatusIndicator';

interface MetricsViewProps {
  items: PantryItem[];
  priceRecords: PriceRecord[];
  casualExpenses: CasualExpense[];
  onSelectItem: (item: PantryItem) => void;
}

export function MetricsView({
  items,
  priceRecords,
  casualExpenses,
  onSelectItem,
}: MetricsViewProps) {
  const todayISO = getTodayISO();

  const itemsWithForecast = items.map((item) => ({
    item,
    forecast: calculateForecast(item, todayISO),
  }));

  // 1. Próximos 7 dias
  const next7Days = itemsWithForecast
    .filter(({ forecast }) => forecast.daysRemaining <= 7)
    .sort((a, b) => a.forecast.daysRemaining - b.forecast.daysRemaining);

  // 2. Itens com maior giro
  const highTurnover = [...itemsWithForecast]
    .sort((a, b) => {
      const cycleA = a.forecast.averageIntervalDays ?? a.forecast.expectedCycleDays;
      const cycleB = b.forecast.averageIntervalDays ?? b.forecast.expectedCycleDays;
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

  // 3. Comparador de Economia entre todos os itens com preços em 2+ mercados
  const allPantryComparison = analyzeShoppingListSavings(
    items.map((item) => ({
      item,
      quantity: item.lastPurchaseQuantity > 0 ? item.lastPurchaseQuantity : 1,
    })),
    priceRecords
  );

  // 4. Gastos avulsos (fora da rotina)
  const totalCasualSpent = casualExpenses.reduce(
    (acc, c) => acc + c.totalPrice,
    0
  );
  const recentCasual = [...casualExpenses]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8);

  // 5. Histórico recente (últimas 12 movimentações)
  const recentEvents = items
    .flatMap((item) =>
      item.history.map((rec) => ({
        item,
        record: rec,
      }))
    )
    .sort((a, b) => b.record.date.localeCompare(a.record.date))
    .slice(0, 12);

  return (
    <div className="space-y-6">
      {/* Comparador de Economia por Mercado */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
              <PiggyBank className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Comparador de Economia por Mercado
              </h2>
              <p className="text-xs text-slate-500">
                Comparação baseada nos preços registrados em notas fiscais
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

        {!allPantryComparison || allPantryComparison.itemDetails.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            Escaneie ou registre notas fiscais de 2 ou mais mercados para comparar onde cada item sai mais barato.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs sm:text-sm text-slate-800">
              Considerando sua despensa completa, o mercado mais econômico tem sido{' '}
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Próximos 7 dias */}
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

        {/* Itens com maior giro */}
        <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5" />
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

      {/* Compras Avulsas (Fora da Rotina) */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-[#F59E0B] flex items-center justify-center shrink-0">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Compras Avulsas (Fora da Rotina)
              </h2>
              <p className="text-xs text-slate-500">
                Gastos de notas fiscais registrados sem gerar alertas na despensa
              </p>
            </div>
          </div>
          <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
            {formatCurrencyBR(totalCasualSpent)}
          </span>
        </div>

        {recentCasual.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            Nenhuma compra avulsa registrada ainda. Ao escanear uma nota fiscal, itens marcados como "Compra Avulsa" aparecem aqui.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 divide-y md:divide-y-0 divide-slate-100">
            {recentCasual.map((ce) => (
              <div
                key={ce.id}
                className="py-2.5 flex items-center justify-between gap-3 md:border-b md:border-slate-100"
              >
                <div className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 truncate">
                    {ce.name}
                  </span>
                  <span className="block text-xs text-slate-500 truncate">
                    {ce.marketName} · {formatQuantityBR(ce.quantity)} {ce.unit} ·{' '}
                    <span className="font-mono tabular-nums">
                      {formatShortDateBR(ce.date)}
                    </span>
                  </span>
                </div>
                <span className="font-mono text-xs font-bold tabular-nums text-slate-800 shrink-0">
                  {formatCurrencyBR(ce.totalPrice)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Histórico de reposições recentes */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Histórico de reposições recentes
            </h2>
            <p className="text-xs text-slate-500">
              Últimos registros de compras e términos na despensa
            </p>
          </div>
        </div>

        {recentEvents.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            Nenhuma movimentação registrada ainda.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 divide-y md:divide-y-0 divide-slate-100">
            {recentEvents.map(({ item, record }) => (
              <div
                key={`${item.id}-${record.id}`}
                className="py-2.5 flex items-center justify-between gap-3 md:border-b md:border-slate-100"
              >
                <div className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 truncate">
                    {item.name}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {item.category} ·{' '}
                    <span className="font-mono tabular-nums">
                      {formatFullDateBR(record.date)}
                    </span>
                  </span>
                </div>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                    record.type === 'purchase'
                      ? 'text-[#059669]'
                      : 'text-[#EF4444]'
                  }`}
                >
                  {record.type === 'purchase'
                    ? `+${formatQuantityBR(record.quantity)} ${item.unit}`
                    : 'Acabou'}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
