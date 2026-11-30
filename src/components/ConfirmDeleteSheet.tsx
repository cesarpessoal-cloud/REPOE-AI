import { AlertTriangle, Trash2 } from 'lucide-react';
import { BottomSheet } from './BottomSheet';

export interface ConfirmDeletePayload {
  title?: string;
  question?: string;
  itemName: string;
  details?: string;
  confirmLabel?: string;
}

interface ConfirmDeleteSheetProps {
  target: ConfirmDeletePayload | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDeleteSheet({
  target,
  onCancel,
  onConfirm,
}: ConfirmDeleteSheetProps) {
  return (
    <BottomSheet
      open={target !== null}
      onClose={onCancel}
      title={target?.title || 'Excluir lançamento'}
      subtitle="A alteração será sincronizada imediatamente com todos os celulares da casa"
    >
      {target && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-red-50/70 border border-red-200/80 flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-white border border-red-200 text-[#EF4444] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">
                {target.question || 'Deseja excluir este lançamento?'}
              </p>
              <p className="text-xs font-semibold text-slate-800 mt-1 truncate">
                {target.itemName}
              </p>
              {target.details && (
                <p className="text-xs text-slate-600 mt-0.5">{target.details}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="flex-[1.3] min-h-[46px] px-4 rounded-xl bg-[#EF4444] text-white text-sm font-semibold hover:bg-red-600 active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>{target.confirmLabel || 'Confirmar exclusão'}</span>
            </button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
