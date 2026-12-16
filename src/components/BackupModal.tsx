import { useRef, useState } from 'react';
import {
  Ban,
  Download,
  RotateCcw,
  Shield,
  Undo2,
  Upload,
} from 'lucide-react';
import { BackupPayload, IgnoredItem } from '../types';
import { formatShortDateBR, getTodayISO } from '../utils/dates';
import { BottomSheet } from './BottomSheet';
import {
  PremiumBillingCycle,
  PremiumOfferCard,
} from './PremiumPlanModal';
import { SupportContactSection } from './SupportContactSection';

interface BackupModalProps {
  open: boolean;
  onClose: () => void;
  ignoredItems: IgnoredItem[];
  onRestoreIgnoredItem: (ignoredId: string) => void;
  onExport: () => BackupPayload;
  onImport: (payload: BackupPayload) => void;
  onResetDemo: () => void;
  onOpenAdmin?: () => void;
  onOpenPremium?: (cycle?: PremiumBillingCycle) => void;
}

export function BackupModal({
  open,
  onClose,
  ignoredItems,
  onRestoreIgnoredItem,
  onExport,
  onImport,
  onResetDemo,
  onOpenAdmin,
  onOpenPremium,
}: BackupModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleDownloadJSON = () => {
    const payload = onExport();
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `repoe-ai-backup-${getTodayISO()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setErrorMsg(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      if (!parsed || !Array.isArray(parsed.items)) {
        setErrorMsg('Arquivo inválido: estrutura de itens não encontrada.');
        return;
      }
      onImport(parsed);
      setErrorMsg(null);
      onClose();
    } catch {
      setErrorMsg('Não foi possível ler o arquivo JSON. Verifique o formato.');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        setConfirmReset(false);
        setErrorMsg(null);
        onClose();
      }}
      title="Configurações e Backup"
      subtitle="Gerencie itens ignorados e exporte ou importe dados em JSON"
    >
      <div className="space-y-4">
        {onOpenPremium && (
          <PremiumOfferCard
            compact
            onOpenModal={(cycle) => {
              onClose();
              onOpenPremium(cycle);
            }}
          />
        )}

        {/* Ignored Items Management */}
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Ban className="w-4 h-4 text-slate-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Itens Ignorados (Fora da Rotina)
              </h3>
            </div>
            <span className="font-mono text-xs font-bold tabular-nums text-slate-500">
              {ignoredItems.length}
            </span>
          </div>

          {ignoredItems.length === 0 ? (
            <p className="text-xs text-slate-500">
              Nenhum item marcado como "Sempre Ignorar" no momento.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200/70 bg-white rounded-xl border border-slate-200/80 overflow-hidden">
              {ignoredItems.map((ig) => (
                <li
                  key={ig.id}
                  className="px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="block text-xs font-bold text-slate-900 truncate">
                      {ig.name}
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      {ig.category} · Ignorado em {formatShortDateBR(ig.ignoredAt)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRestoreIgnoredItem(ig.id)}
                    className="min-h-[36px] px-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[#059669] text-xs font-semibold flex items-center gap-1 hover:bg-emerald-100 shrink-0"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>Restaurar</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Exportar backup</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Baixe um arquivo JSON com todos os itens, históricos, preços, ignorados e lista de compras.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadJSON}
            className="w-full min-h-[46px] px-4 rounded-xl bg-[#059669] text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-emerald-700 active:scale-[0.98] transition-all"
          >
            <Download className="w-4 h-4" />
            <span>Baixar backup em JSON</span>
          </button>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Importar backup</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Restaure seus dados a partir de um arquivo JSON exportado anteriormente.
            </p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-slate-100 active:scale-[0.98] transition-all"
          >
            <Upload className="w-4 h-4" />
            <span>Selecionar arquivo JSON</span>
          </button>
          {errorMsg && (
            <p className="text-xs font-medium text-[#EF4444]">{errorMsg}</p>
          )}
        </div>

        <div className="pt-2 border-t border-slate-200">
          {confirmReset ? (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 space-y-2.5">
              <p className="text-xs font-medium text-red-800">
                Isso substituirá seus itens atuais pelos 8 itens iniciais e preços de exemplo. Continuar?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="flex-1 min-h-[42px] rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onResetDemo();
                    setConfirmReset(false);
                    onClose();
                  }}
                  className="flex-1 min-h-[42px] rounded-lg bg-[#EF4444] text-xs font-semibold text-white"
                >
                  Restaurar exemplo
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="w-full min-h-[44px] px-4 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 flex items-center justify-center gap-2 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurar itens iniciais de exemplo</span>
            </button>
          )}

          <SupportContactSection variant="card" />

          {onOpenAdmin && (
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdmin();
                }}
                className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-700 inline-flex items-center gap-1.5 transition-colors"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Admin</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
