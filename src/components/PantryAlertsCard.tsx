import {
  AlertCircle,
  Bell,
  BellOff,
  BellRing,
  Car,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Wrench,
} from 'lucide-react';
import { NotificationStatus } from '../utils/pantryNotifications';
import { UrgentVehicleAlertItem } from '../utils/vehicles';

interface PantryAlertsCardProps {
  status: NotificationStatus;
  urgentCount: number;
  vehicleAlerts?: UrgentVehicleAlertItem[];
  onEnableAlerts: () => void | Promise<void>;
  onTestAlerts?: () => void | Promise<void>;
  onOpenVehicles?: () => void;
  compact?: boolean;
}

export function PantryAlertsCard({
  status,
  urgentCount,
  vehicleAlerts = [],
  onEnableAlerts,
  onTestAlerts,
  onOpenVehicles,
  compact = false,
}: PantryAlertsCardProps) {
  const renderVehicleAlertsList = () => {
    if (vehicleAlerts.length === 0) return null;
    const preview = vehicleAlerts.slice(0, 4);
    const remaining = vehicleAlerts.length - preview.length;

    return (
      <div className="mt-2.5 pt-2.5 border-t border-slate-200/80 space-y-1.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600 min-w-0">
            <Car className="w-3.5 h-3.5 text-[#059669] shrink-0" aria-hidden="true" />
            <span className="truncate">Avisos dos Veículos ({vehicleAlerts.length})</span>
          </span>
          {onOpenVehicles && (
            <button
              type="button"
              onClick={onOpenVehicles}
              className="text-[11px] font-semibold text-[#059669] hover:text-emerald-800 inline-flex items-center gap-0.5 whitespace-nowrap shrink-0"
            >
              <span>Ver em Veículos</span>
              <ChevronRight className="w-3 h-3" />
            </button>
          )}
        </div>

        <ul className="space-y-1 min-w-0">
          {preview.map((alert) => {
            const isCritical = alert.status === 'critical';
            const KindIcon = alert.kind === 'document' ? FileText : Wrench;
            const StatusIcon = isCritical ? AlertCircle : Clock;
            return (
              <li
                key={alert.key}
                className={`px-2.5 py-1.5 rounded-lg border text-xs flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 min-w-0 ${
                  isCritical
                    ? 'bg-red-50/80 border-red-200/80 text-red-900'
                    : 'bg-amber-50/80 border-amber-200/80 text-amber-900'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <KindIcon className="w-3.5 h-3.5 shrink-0 opacity-80" aria-hidden="true" />
                  <span className="font-semibold truncate">{alert.label}</span>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium shrink-0 max-w-full min-w-0">
                  <StatusIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{alert.detail}</span>
                </span>
              </li>
            );
          })}
        </ul>

        {remaining > 0 && (
          <p className="text-[11px] text-slate-500 pl-0.5">
            +{remaining} {remaining === 1 ? 'outro aviso' : 'outros avisos'} na aba Veículos
          </p>
        )}
      </div>
    );
  };

  if (status === 'granted') {
    return (
      <div
        className={`rounded-xl bg-white border border-slate-200/80 min-w-0 overflow-hidden ${
          compact ? 'px-3.5 py-2.5' : 'p-3.5 rounded-2xl bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
            <div className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-slate-900 truncate">
                Alertas da despensa e veículos ativos
              </span>
              <span className="block text-[11px] text-slate-500 truncate">
                {urgentCount > 0
                  ? `${urgentCount} ${
                      urgentCount === 1 ? 'alerta ativo' : 'alertas ativos'
                    } monitorado${urgentCount === 1 ? '' : 's'} (1 aviso/dia)`
                  : 'Avisaremos sobre itens acabando, revisões e documentos próximos.'}
              </span>
            </div>
          </div>
          {onTestAlerts && (
            <button
              type="button"
              onClick={() => void onTestAlerts()}
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 shrink-0 whitespace-nowrap"
            >
              Verificar agora
            </button>
          )}
        </div>
        {renderVehicleAlertsList()}
      </div>
    );
  }

  if (status === 'denied') {
    return (
      <div
        className={`rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-900 min-w-0 overflow-hidden ${
          compact ? 'px-3.5 py-2.5' : 'p-3.5 rounded-2xl'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <BellOff className="w-4 h-4 text-amber-600 shrink-0" />
          <span className="leading-snug min-w-0">
            Notificações bloqueadas no navegador. Para receber alertas da despensa e veículos,
            libere as permissões do site no cadeado da barra de endereços.
          </span>
        </div>
        {renderVehicleAlertsList()}
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border min-w-0 overflow-hidden ${
        compact
          ? 'px-3.5 py-2.5 bg-white border-slate-200/80'
          : 'p-3.5 rounded-2xl bg-slate-50 border-slate-200'
      }`}
    >
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="w-8 h-8 rounded-lg bg-amber-50 text-[#F59E0B] flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" />
          </span>
          <div className="min-w-0 flex-1">
            <span className="block text-xs font-bold text-slate-900 truncate">
              Alertas inteligentes de reposição e veículos
            </span>
            <span className="block text-[11px] text-slate-500 leading-snug">
              {status === 'unsupported'
                ? 'No iPhone, adicione à Tela de Início pelo Safari para ativar notificações.'
                : 'Receba avisos de itens acabando, trocas de óleo e vencimento de documentos.'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void onEnableAlerts()}
          className="w-full sm:w-auto max-w-full min-w-0 min-h-[40px] px-3.5 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-slate-800 active:scale-[0.98] transition-all shrink-0"
        >
          <BellRing className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Ativar Alertas da Despensa</span>
        </button>
      </div>
      {renderVehicleAlertsList()}
    </div>
  );
}
