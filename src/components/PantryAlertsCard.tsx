import { Bell, BellOff, BellRing, CheckCircle2 } from 'lucide-react';
import { NotificationStatus } from '../utils/pantryNotifications';

interface PantryAlertsCardProps {
  status: NotificationStatus;
  urgentCount: number;
  onEnableAlerts: () => void | Promise<void>;
  onTestAlerts?: () => void | Promise<void>;
  compact?: boolean;
}

export function PantryAlertsCard({
  status,
  urgentCount,
  onEnableAlerts,
  onTestAlerts,
  compact = false,
}: PantryAlertsCardProps) {
  if (status === 'granted') {
    return (
      <div
        className={`flex items-center justify-between gap-2.5 rounded-xl bg-white border border-slate-200/80 ${
          compact ? 'px-3.5 py-2.5' : 'p-3.5 rounded-2xl bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
          <div className="min-w-0">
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
    );
  }

  if (status === 'denied') {
    return (
      <div
        className={`flex items-center gap-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-900 ${
          compact ? 'px-3.5 py-2.5' : 'p-3.5 rounded-2xl'
        }`}
      >
        <BellOff className="w-4 h-4 text-amber-600 shrink-0" />
        <span className="leading-snug">
          Notificações bloqueadas no navegador. Para receber alertas da despensa e veículos,
          libere as permissões do site no cadeado da barra de endereços.
        </span>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 rounded-xl border ${
        compact
          ? 'px-3.5 py-2.5 bg-white border-slate-200/80'
          : 'p-3.5 rounded-2xl bg-slate-50 border-slate-200'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="w-8 h-8 rounded-lg bg-amber-50 text-[#F59E0B] flex items-center justify-center shrink-0">
          <Bell className="w-4 h-4" />
        </span>
        <div className="min-w-0">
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
        className="w-full sm:w-auto min-h-[40px] px-3.5 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-slate-800 active:scale-[0.98] transition-all shrink-0 whitespace-nowrap"
      >
        <BellRing className="w-3.5 h-3.5" />
        <span>Ativar Alertas da Despensa</span>
      </button>
    </div>
  );
}
