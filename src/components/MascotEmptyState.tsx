import { useState } from 'react';
import { Camera, FileText, QrCode, ReceiptText } from 'lucide-react';

interface MascotEmptyStateProps {
  title: string;
  description: string;
  onOpenScanner: () => void;
  scannerLabel?: string;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

export function MascotEmptyState({
  title,
  description,
  onOpenScanner,
  scannerLabel = 'Ler nota (QR Code, foto ou PDF)',
  secondaryActionLabel,
  onSecondaryAction,
}: MascotEmptyStateProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <div className="p-5 sm:p-8 rounded-2xl bg-slate-900 border border-emerald-500/25 text-slate-100 text-center space-y-4 min-w-0 overflow-hidden">
      <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-3xl bg-slate-950 border border-emerald-500/35 p-2 flex items-center justify-center mx-auto shadow-[0_12px_26px_rgba(16,185,129,0.18)]">
        {!imgError ? (
          <img
            src="/coruja-mascote.png"
            alt="Coruja mascote do Repõe Aí"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-contain"
          />
        ) : (
          <ReceiptText className="w-10 h-10 text-[#10B981]" aria-hidden="true" />
        )}
      </div>

      <div className="space-y-1.5 max-w-md mx-auto min-w-0">
        <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-white">
          {title}
        </h3>
        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
          {description}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1 min-w-0">
        <button
          type="button"
          onClick={onOpenScanner}
          className="min-h-[44px] max-w-full min-w-0 px-4 py-2.5 rounded-xl bg-[#10B981] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-emerald-400 active:scale-[0.98] transition-all"
        >
          <QrCode className="w-4 h-4 shrink-0" />
          <span>{scannerLabel}</span>
        </button>

        {secondaryActionLabel && onSecondaryAction && (
          <button
            type="button"
            onClick={onSecondaryAction}
            className="min-h-[44px] max-w-full min-w-0 px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-950 text-slate-200 text-xs sm:text-sm font-semibold hover:bg-slate-800 active:scale-[0.98] transition-all"
          >
            {secondaryActionLabel}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1">
          <QrCode className="w-3.5 h-3.5 text-[#10B981]" />
          <span>QR Code NFC-e</span>
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1">
          <Camera className="w-3.5 h-3.5 text-[#10B981]" />
          <span>Foto do cupom</span>
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1">
          <FileText className="w-3.5 h-3.5 text-[#10B981]" />
          <span>PDF / DANFE</span>
        </span>
      </div>
    </div>
  );
}
