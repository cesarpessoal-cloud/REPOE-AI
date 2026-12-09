import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  PackageX,
  Plus,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import { PantryItem, StockStatus } from '../types';
import { formatQuantityBR, formatShortDateBR, getTodayISO } from '../utils/dates';
import { getForecastPhrase, sortItemsByPriority } from '../utils/forecast';
import { NotificationStatus } from '../utils/pantryNotifications';
import { UrgentVehicleAlertItem } from '../utils/vehicles';
import { MascotEmptyState } from '../components/MascotEmptyState';
import { PantryAlertsCard } from '../components/PantryAlertsCard';
import {
  PremiumBillingCycle,
  PremiumOfferCard,
} from '../components/PremiumPlanModal';
import { StatusIndicator } from '../components/StatusIndicator';

interface DashboardViewProps {
  items: PantryItem[];
  vehicleAlertCount?: number;
  vehicleAlerts?: UrgentVehicleAlertItem[];
  notificationStatus: NotificationStatus;
  onEnablePantryAlerts: () => void | Promise<void>;
  onTestPantryAlerts: () => void | Promise<void>;
  onOpenVehicles?: () => void;
  onOpenPremium?: (cycle?: PremiumBillingCycle) => void;
  onMarkFinished: (itemId: string) => void;
  onOpenRestock: (item: PantryItem) => void;
  onSelectItem: (item: PantryItem) => void;
  onOpenNewItem: () => void;
  onOpenScanner: () => void;
}

export function DashboardView({
  items,
  vehicleAlertCount = 0,
  vehicleAlerts = [],
  notificationStatus,
  onEnablePantryAlerts,
  onTestPantryAlerts,
  onOpenVehicles,
  onOpenPremium,
  onMarkFinished,
  onOpenRestock,
  onSelectItem,
  onOpenNewItem,
  onOpenScanner,
}: DashboardViewProps) {
  const [statusFilter, setStatusFilter] = useState<StockStatus | 'all'>('all');
  const todayISO = getTodayISO();
  const prioritized = sortItemsByPriority(items, todayISO);

  const criticalCount = prioritized.filter(
    (entry) => entry.forecast.status === 'critical'
  ).length;
  const warningCount = prioritized.filter(
    (entry) => entry.forecast.status === 'warning'
  ).length;
  const okCount = prioritized.filter(
    (entry) => entry.forecast.status === 'ok'
  ).length;

  const visibleItems =
    statusFilter === 'all'
      ? prioritized
      : prioritized.filter((entry) => entry.forecast.status === statusFilter);

  const toggleFilter = (target: StockStatus) => {
    setStatusFilter((prev) => (prev === target ? 'all' : target));
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Quick counters */}
      <section aria-label="Resumo do estoque" className="grid grid-cols-3 gap-2 sm:gap-4 min-w-0">
        <button
          type="button"
          onClick={() => toggleFilter('critical')}
          className={`min-w-0 text-left p-2.5 sm:p-4 rounded-2xl border transition-all active:scale-[0.98] ${
            statusFilter === 'critical'
              ? 'bg-red-50 border-[#EF4444] ring-2 ring-[#EF4444]/20'
              : 'bg-white border-slate-200/80 hover:border-red-200'
          }`}
        >
          <div className="flex items-center justify-between gap-1 min-w-0">
            <span className="text-[11px] sm:text-xs font-semibold text-[#DC2626] truncate min-w-0">
              Em falta
            </span>
            <AlertCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#EF4444] shrink-0" aria-hidden="true" />
          </div>
          <span className="block text-xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 mt-1.5 truncate">
            {criticalCount}
          </span>
          <span className="block text-[10px] sm:text-[11px] text-slate-500 mt-0.5 truncate">
            {criticalCount === 1 ? 'item crítico' : 'itens críticos'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleFilter('warning')}
          className={`min-w-0 text-left p-2.5 sm:p-4 rounded-2xl border transition-all active:scale-[0.98] ${
            statusFilter === 'warning'
              ? 'bg-amber-50 border-[#F59E0B] ring-2 ring-[#F59E0B]/20'
              : 'bg-white border-slate-200/80 hover:border-amber-200'
          }`}
        >
          <div className="flex items-center justify-between gap-1 min-w-0">
            <span className="text-[11px] sm:text-xs font-semibold text-amber-700 truncate min-w-0">
              Acabando
            </span>
            <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
          </div>
          <span className="block text-xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 mt-1.5 truncate">
            {warningCount}
          </span>
          <span className="block text-[10px] sm:text-[11px] text-slate-500 mt-0.5 truncate">
            em breve
          </span>
        </button>

        <button
          type="button"
          onClick={() => toggleFilter('ok')}
          className={`min-w-0 text-left p-2.5 sm:p-4 rounded-2xl border transition-all active:scale-[0.98] ${
            statusFilter === 'ok'
              ? 'bg-emerald-50 border-[#10B981] ring-2 ring-[#10B981]/20'
              : 'bg-white border-slate-200/80 hover:border-emerald-200'
          }`}
        >
          <div className="flex items-center justify-between gap-1 min-w-0">
            <span className="text-[11px] sm:text-xs font-semibold text-[#059669] truncate min-w-0">
              Em dia
            </span>
            <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#10B981] shrink-0" aria-hidden="true" />
          </div>
          <span className="block text-xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 mt-1.5 truncate">
            {okCount}
          </span>
          <span className="block text-[10px] sm:text-[11px] text-slate-500 mt-0.5 truncate">
            confortável
          </span>
        </button>
      </section>

      {/* Prominent QR Code Scanner CTA */}
      <button
        type="button"
        onClick={onOpenScanner}
        className="w-full min-w-0 min-h-[52px] px-3 sm:px-4 py-3 rounded-2xl bg-[#059669] text-white flex items-center justify-between gap-2 sm:gap-3 hover:bg-emerald-700 active:scale-[0.99] transition-all shadow-xs overflow-hidden"
      >
        <div className="flex flex-1 items-center gap-2.5 sm:gap-3 min-w-0 text-left">
          <span className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <QrCode className="w-5 h-5" />
          </span>
          <div className="flex-1 min-w-0">
            <span className="block text-sm font-bold truncate">
              Escanear Nota (QR Code)
            </span>
            <span className="block text-[11px] text-emerald-100 truncate">
              Leia o cupom fiscal para repor a despensa e salvar preços
            </span>
          </div>
        </div>
        <span className="text-xs font-semibold bg-white/15 px-2 sm:px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0">
          Abrir leitor
        </span>
      </button>

      {/* Smart Pantry & Vehicle Alerts */}
      <PantryAlertsCard
        compact
        status={notificationStatus}
        urgentCount={criticalCount + warningCount + Math.max(vehicleAlertCount, vehicleAlerts.length)}
        vehicleAlerts={vehicleAlerts}
        onEnableAlerts={onEnablePantryAlerts}
        onTestAlerts={onTestPantryAlerts}
        onOpenVehicles={onOpenVehicles}
      />

      {/* Section header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight truncate">
            {statusFilter === 'all'
              ? 'Prioridade de reposição'
              : statusFilter === 'critical'
              ? 'Itens em falta'
              : statusFilter === 'warning'
              ? 'Acabando em breve'
              : 'Itens em dia'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {statusFilter === 'all'
              ? 'Ordenados pelos itens que acabam primeiro'
              : 'Toque no cartão acima novamente para ver todos'}
          </p>
        </div>

        {statusFilter !== 'all' ? (
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Ver todos
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenNewItem}
            className="md:hidden min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-[#059669] bg-emerald-50 border border-emerald-200/80 hover:bg-emerald-100 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Novo item</span>
          </button>
        )}
      </div>

      {/* Prioritized cards */}
      {visibleItems.length === 0 ? (
        <MascotEmptyState
          title={
            items.length === 0
              ? 'Nenhum item na despensa ainda'
              : 'Nenhum item nesta faixa no momento'
          }
          description={
            items.length === 0
              ? 'Comece lendo uma nota fiscal via QR Code, foto ou PDF para preencher a despensa e prever reposições automaticamente.'
              : 'Tudo certo por aqui. Limpe o filtro para ver toda a casa ou leia uma nota fiscal para atualizar seus itens.'
          }
          onOpenScanner={onOpenScanner}
          secondaryActionLabel={
            items.length === 0 ? 'Cadastrar item manual' : 'Ver todos os itens'
          }
          onSecondaryAction={
            items.length === 0
              ? onOpenNewItem
              : () => setStatusFilter('all')
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 min-w-0">
          {visibleItems.map(({ item, forecast }) => {
            const barColor =
              forecast.status === 'critical'
                ? 'bg-[#EF4444]'
                : forecast.status === 'warning'
                ? 'bg-[#F59E0B]'
                : 'bg-[#10B981]';

            const isOut = item.manuallyOutOfStock || item.currentQuantity <= 0;

            return (
              <article
                key={item.id}
                className="min-w-0 overflow-hidden p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5 min-w-0">
                  <div className="flex items-start justify-between gap-2 sm:gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className="text-left min-w-0 flex-1 group focus-visible:outline-2 focus-visible:outline-[#10B981] rounded-md"
                    >
                      <h3 className="text-base font-bold text-slate-900 group-hover:text-[#059669] transition-colors truncate">
                        {item.name}
                      </h3>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-0.5 min-w-0">
                        <span className="truncate max-w-full">{item.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatQuantityBR(item.currentQuantity)} {item.unit}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Compra {formatShortDateBR(item.lastPurchaseDate)}</span>
                      </div>
                    </button>

                    <StatusIndicator
                      status={forecast.status}
                      daysRemaining={forecast.daysRemaining}
                      manuallyOutOfStock={item.manuallyOutOfStock}
                    />
                  </div>

                  {/* Progress bar & prediction */}
                  <div className="space-y-1.5 pt-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs min-w-0">
                      <span
                        className={`font-semibold min-w-0 ${
                          forecast.status === 'critical'
                            ? 'text-[#DC2626]'
                            : forecast.status === 'warning'
                            ? 'text-amber-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {getForecastPhrase(item, forecast)}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                        {forecast.progressPercent}% restante
                      </span>
                    </div>
                    <div
                      className="h-2 w-full rounded-full bg-slate-100 overflow-hidden"
                      role="progressbar"
                      aria-valuenow={forecast.progressPercent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`Estoque restante de ${item.name}`}
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                        style={{
                          width: `${Math.max(
                            forecast.status === 'critical' && !isOut ? 4 : 0,
                            forecast.progressPercent
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* 1-tap quick actions */}
                <div className="flex items-center gap-2 sm:gap-2.5 pt-1 min-w-0">
                  <button
                    type="button"
                    disabled={isOut}
                    onClick={() => onMarkFinished(item.id)}
                    className={`flex-1 min-w-0 min-h-[44px] px-2.5 sm:px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 border transition-all whitespace-nowrap ${
                      isOut
                        ? 'bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed'
                        : 'bg-white text-[#DC2626] border-red-200 hover:bg-red-50 active:scale-[0.98]'
                    }`}
                  >
                    <PackageX className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{isOut ? 'Já em falta' : 'Acabou'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenRestock(item)}
                    className={`flex-[1.2] min-w-0 min-h-[44px] px-2.5 sm:px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] whitespace-nowrap ${
                      forecast.status === 'critical'
                        ? 'bg-[#059669] text-white hover:bg-emerald-700 shadow-xs'
                        : 'bg-emerald-50 text-[#059669] border border-emerald-200 hover:bg-emerald-100'
                    }`}
                  >
                    <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">Repor</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {onOpenPremium && (
        <PremiumOfferCard compact onOpenModal={onOpenPremium} />
      )}
    </div>
  );
}
