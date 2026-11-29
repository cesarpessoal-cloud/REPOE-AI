import { useState } from 'react';
import {
  Ban,
  Calendar,
  Edit3,
  History,
  RefreshCw,
  Store,
  Trash2,
} from 'lucide-react';
import { PantryItem, PriceRecord } from '../types';
import {
  formatFullDateBR,
  formatQuantityBR,
  formatShortDateBR,
  getTodayISO,
} from '../utils/dates';
import { calculateForecast, getForecastPhrase } from '../utils/forecast';
import { formatCurrencyBR, getLatestPricesByMarket } from '../utils/pricing';
import { BottomSheet } from './BottomSheet';
import { PriceComparisonTag } from './PriceComparisonTag';
import { StatusIndicator } from './StatusIndicator';

interface ItemDetailModalProps {
  item: PantryItem | null;
  priceRecords: PriceRecord[];
  onClose: () => void;
  onEdit: (item: PantryItem) => void;
  onDelete: (itemId: string) => void;
  onMoveToIgnored: (item: PantryItem) => void;
  onRestock: (item: PantryItem) => void;
}

export function ItemDetailModal({
  item,
  priceRecords,
  onClose,
  onEdit,
  onDelete,
  onMoveToIgnored,
  onRestock,
}: ItemDetailModalProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  if (!item) return null;

  const forecast = calculateForecast(item, getTodayISO());
  const sortedHistory = [...item.history].sort((a, b) =>
    b.date.localeCompare(a.date)
  );
  const marketPrices = getLatestPricesByMarket(item.id, priceRecords);

  const handleClose = () => {
    setConfirmingDelete(false);
    onClose();
  };

  return (
    <BottomSheet
      open={Boolean(item)}
      onClose={handleClose}
      title={item.name}
      subtitle={`${item.category} · Estoque atual: ${formatQuantityBR(item.currentQuantity)} ${item.unit}`}
      footer={
        confirmingDelete ? (
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[#DC2626] text-center">
              Tem certeza que deseja excluir este item permanentemente?
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className="flex-1 min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 font-semibold text-sm hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onDelete(item.id);
                  handleClose();
                }}
                className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#EF4444] text-white font-semibold text-sm hover:bg-red-600"
              >
                Confirmar exclusão
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                aria-label="Excluir item"
                className="min-h-[48px] min-w-[48px] px-3 rounded-xl border border-slate-300 bg-white text-[#EF4444] hover:bg-red-50 hover:border-red-200 flex items-center justify-center transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onEdit(item);
                }}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-slate-50 transition-colors"
              >
                <Edit3 className="w-4 h-4" />
                <span>Editar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onRestock(item);
                }}
                className="flex-[1.3] min-h-[48px] px-4 rounded-xl bg-[#059669] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-emerald-700 transition-colors shadow-sm"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Repor</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onMoveToIgnored(item);
                handleClose();
              }}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:text-[#DC2626] hover:bg-red-50/70 hover:border-red-200 flex items-center justify-center gap-1.5 transition-colors"
            >
              <Ban className="w-3.5 h-3.5" />
              <span>Remover da Rotina (Mover para Ignorados)</span>
            </button>
          </div>
        )
      }
    >
      <div className="space-y-5">
        {/* Status summary */}
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <StatusIndicator
              status={forecast.status}
              daysRemaining={forecast.daysRemaining}
              manuallyOutOfStock={item.manuallyOutOfStock}
            />
            <p className="text-sm font-semibold text-slate-900 mt-1">
              {getForecastPhrase(item, forecast)}
            </p>
          </div>
          <div className="text-right">
            <span className="block text-xs text-slate-500">Término previsto</span>
            <span className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
              {formatFullDateBR(forecast.estimatedEndDate)}
            </span>
          </div>
        </div>

        {/* Metrics grid */}
        <div className="grid grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="block text-xs text-slate-500">Intervalo médio</span>
            <span className="block text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {forecast.averageIntervalDays !== null
                ? `${forecast.averageIntervalDays} dias`
                : `~${forecast.expectedCycleDays} dias`}
            </span>
            <span className="block text-[11px] text-slate-500 mt-0.5">
              {forecast.isEstimatedFromSingleRecord
                ? 'Estimativa inicial (1 compra)'
                : `${forecast.purchaseCount} compras registradas`}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="block text-xs text-slate-500">Consumo diário est.</span>
            <span className="block text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {formatQuantityBR(forecast.dailyConsumption)} {item.unit}/dia
            </span>
            <span className="block text-[11px] text-slate-500 mt-0.5">
              Aviso com {item.warningMarginDays} dias antes
            </span>
          </div>
        </div>

        {/* Reference vs Last Paid Price summary */}
        {((item.referencePrice != null && item.referencePrice > 0) ||
          (item.lastPaidPrice != null && item.lastPaidPrice > 0)) && (
          <div className="p-3.5 rounded-xl bg-white border border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="block text-xs text-slate-500">
                Último preço pago
              </span>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <span className="text-base font-bold font-mono tabular-nums text-slate-900">
                  {item.lastPaidPrice != null && item.lastPaidPrice > 0
                    ? `${formatCurrencyBR(item.lastPaidPrice)}/${item.unit}`
                    : 'Não informado'}
                </span>
                <PriceComparisonTag
                  currentPrice={item.lastPaidPrice}
                  referencePrice={item.referencePrice}
                />
              </div>
            </div>
            {item.referencePrice != null && item.referencePrice > 0 && (
              <div className="text-right">
                <span className="block text-xs text-slate-500">
                  Referência (menor preço)
                </span>
                <span className="text-sm font-bold font-mono tabular-nums text-[#059669]">
                  {formatCurrencyBR(item.referencePrice)}/{item.unit}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Market prices recorded */}
        {marketPrices.length > 0 && (
          <div>
            <div className="flex items-center gap-2 mb-2.5">
              <Store className="w-4 h-4 text-[#059669]" />
              <h3 className="text-sm font-bold text-slate-900">
                Preços pagos por mercado
              </h3>
            </div>
            <ul className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl bg-white overflow-hidden">
              {marketPrices.map((mp, idx) => (
                <li
                  key={mp.marketName}
                  className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-slate-900 block truncate">
                      {mp.marketName}
                    </span>
                    <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                      Registrado em {formatShortDateBR(mp.date)}
                      {idx === 0 && marketPrices.length > 1 ? ' · Melhor preço' : ''}
                    </span>
                  </div>
                  <span
                    className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                      idx === 0 ? 'text-[#059669]' : 'text-slate-700'
                    }`}
                  >
                    {formatCurrencyBR(mp.unitPrice)}/{item.unit}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* History list */}
        <div>
          <div className="flex items-center gap-2 mb-2.5">
            <History className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-bold text-slate-900">
              Histórico de reposições e términos
            </h3>
          </div>

          {sortedHistory.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">
              Nenhum registro encontrado ainda.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl bg-white overflow-hidden">
              {sortedHistory.map((rec) => (
                <li
                  key={rec.id}
                  className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                    <div>
                      <span className="font-medium text-slate-900">
                        {rec.type === 'purchase'
                          ? 'Compra / Reposição'
                          : 'Marcado como acabou'}
                      </span>
                      <span className="block text-xs text-slate-500 font-mono tabular-nums">
                        {formatFullDateBR(rec.date)}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                      rec.type === 'purchase' ? 'text-[#059669]' : 'text-[#EF4444]'
                    }`}
                  >
                    {rec.type === 'purchase'
                      ? `+${formatQuantityBR(rec.quantity)} ${item.unit}`
                      : 'Zerado'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
