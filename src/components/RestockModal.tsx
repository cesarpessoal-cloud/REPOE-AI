import { useEffect, useState } from 'react';
import { Minus, Plus, RefreshCw } from 'lucide-react';
import { PantryItem } from '../types';
import { formatQuantityBR, getTodayISO } from '../utils/dates';
import { calculateForecast } from '../utils/forecast';
import { BottomSheet } from './BottomSheet';

interface RestockModalProps {
  item: PantryItem | null;
  onClose: () => void;
  onConfirm: (itemId: string, quantity: number, dateISO: string) => void;
}

export function RestockModal({ item, onClose, onConfirm }: RestockModalProps) {
  const [quantity, setQuantity] = useState<number>(1);
  const [dateISO, setDateISO] = useState<string>(getTodayISO());

  useEffect(() => {
    if (item) {
      setQuantity(item.lastPurchaseQuantity > 0 ? item.lastPurchaseQuantity : 1);
      setDateISO(getTodayISO());
    }
  }, [item]);

  if (!item) return null;

  const step = item.unit === 'g' || item.unit === 'ml' ? 50 : item.unit === 'kg' || item.unit === 'L' ? 0.5 : 1;

  const handleAdjust = (delta: number) => {
    setQuantity((prev) => {
      const next = Math.round((prev + delta) * 100) / 100;
      return Math.max(step === 50 ? 50 : 0.5, next);
    });
  };

  // Preview forecast if confirmed with current values
  const simulatedItem: PantryItem = {
    ...item,
    currentQuantity: quantity,
    lastPurchaseQuantity: quantity,
    lastPurchaseDate: dateISO,
    manuallyOutOfStock: false,
    history: [
      ...item.history,
      {
        id: 'preview',
        date: dateISO,
        quantity,
        type: 'purchase',
      },
    ],
  };
  const previewForecast = calculateForecast(simulatedItem, getTodayISO());

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (quantity <= 0) return;
    onConfirm(item.id, quantity, dateISO);
    onClose();
  };

  return (
    <BottomSheet
      open={Boolean(item)}
      onClose={onClose}
      title={`Repor ${item.name}`}
      subtitle={`${item.category} · Última compra: ${formatQuantityBR(item.lastPurchaseQuantity)} ${item.unit}`}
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
            form="restock-form"
            className="flex-[1.6] min-h-[48px] px-4 py-2.5 rounded-xl bg-[#059669] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-emerald-700 active:scale-[0.98] transition-all shadow-sm"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Confirmar Reposição</span>
          </button>
        </div>
      }
    >
      <form id="restock-form" onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="block text-sm font-medium text-zinc-700 mb-2">
            Quantidade comprada ({item.unit})
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleAdjust(-step)}
              aria-label="Diminuir quantidade"
              className="min-h-[48px] min-w-[48px] rounded-xl border border-zinc-300 bg-white flex items-center justify-center text-zinc-800 hover:bg-zinc-50 active:scale-95 transition-all"
            >
              <Minus className="w-5 h-5" />
            </button>
            <div className="flex-1 relative">
              <input
                type="number"
                step="any"
                min="0.01"
                required
                value={quantity}
                onChange={(e) => setQuantity(Math.max(0, Number(e.target.value)))}
                className="w-full min-h-[48px] px-4 rounded-xl border border-zinc-300 text-center text-lg font-bold font-mono tabular-nums text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-zinc-400">
                {item.unit}
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleAdjust(step)}
              aria-label="Aumentar quantidade"
              className="min-h-[48px] min-w-[48px] rounded-xl border border-zinc-300 bg-white flex items-center justify-center text-zinc-800 hover:bg-zinc-50 active:scale-95 transition-all"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="restock-date"
            className="block text-sm font-medium text-zinc-700 mb-2"
          >
            Data da compra
          </label>
          <input
            id="restock-date"
            type="date"
            required
            max={getTodayISO()}
            value={dateISO}
            onChange={(e) => setDateISO(e.target.value)}
            className="w-full min-h-[48px] px-3.5 rounded-xl border border-zinc-300 text-sm font-medium text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
          />
        </div>

        <div className="rounded-xl bg-emerald-50/80 border border-emerald-200/70 p-3.5 space-y-1">
          <p className="text-xs font-semibold text-emerald-900">
            Previsão atualizada com esta reposição
          </p>
          <p className="text-xs text-emerald-800 tabular-nums">
            Duração estimada: <strong>~{previewForecast.expectedCycleDays} dias</strong>
            {previewForecast.averageIntervalDays !== null && (
              <> · Intervalo médio: <strong>{previewForecast.averageIntervalDays} dias</strong></>
            )}
          </p>
          <p className="text-xs text-emerald-700">
            O item será removido automaticamente da lista de compras.
          </p>
        </div>
      </form>
    </BottomSheet>
  );
}
