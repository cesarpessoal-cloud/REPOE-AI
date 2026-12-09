import { useEffect, useState } from 'react';
import { AlertTriangle, Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import {
  DEFAULT_INITIAL_PIN,
  isValidPersonalFourDigitPin,
  sanitizeFourDigitPinInput,
} from '../services/syncService';

interface ForcePinChangeModalProps {
  open: boolean;
  inviteCode: string | null;
  houseLabel: string;
  isSaving?: boolean;
  onSaveNewPin: (newPin: string) => Promise<void>;
}

export function ForcePinChangeModal({
  open,
  inviteCode,
  houseLabel,
  isSaving = false,
  onSaveNewPin,
}: ForcePinChangeModalProps) {
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);
  const [showConfirmPin, setShowConfirmPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setNewPin('');
    setConfirmPin('');
    setShowNewPin(false);
    setShowConfirmPin(false);
    setErrorMsg(null);
  }, [open, inviteCode]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;

  const busy = isSaving || submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanPin = sanitizeFourDigitPinInput(newPin);
    const cleanConfirm = sanitizeFourDigitPinInput(confirmPin);

    if (!/^\d{4}$/.test(cleanPin)) {
      setErrorMsg('Informe um PIN numérico de exatamente 4 dígitos.');
      return;
    }

    if (cleanPin === DEFAULT_INITIAL_PIN) {
      setErrorMsg(
        `Escolha um PIN pessoal diferente do padrão inicial (${DEFAULT_INITIAL_PIN}).`
      );
      return;
    }

    if (cleanPin !== cleanConfirm) {
      setErrorMsg('A confirmação do PIN não confere. Digite os mesmos 4 dígitos.');
      return;
    }

    setSubmitting(true);
    try {
      await onSaveNewPin(cleanPin);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar seu novo PIN no Supabase.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const canSubmit =
    !busy &&
    isValidPersonalFourDigitPin(newPin) &&
    sanitizeFourDigitPinInput(confirmPin) === sanitizeFourDigitPinInput(newPin);

  return (
    <div
      className="min-h-dvh bg-[#090D16] text-slate-100 bg-[radial-gradient(circle_at_top,rgba(16,185,129,0.14),transparent_58%)] flex items-center justify-center px-4 py-8"
      role="dialog"
      aria-modal="true"
      aria-labelledby="force-pin-title"
    >
      <div className="w-full max-w-md bg-slate-900 rounded-2xl border border-emerald-500/30 shadow-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-3.5">
          <div className="w-14 h-14 rounded-2xl bg-slate-950 border border-emerald-500/35 p-1.5 flex items-center justify-center shrink-0">
            <img
              src="/coruja-mascote.png"
              alt="Coruja mascote do Repõe Aí"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          </div>
          <div className="min-w-0">
            <h1
              id="force-pin-title"
              className="text-lg font-extrabold tracking-tight text-white"
            >
              Defina seu PIN pessoal
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
              Casa <strong className="text-white">{houseLabel}</strong>
              {inviteCode && houseLabel !== inviteCode ? (
                <span className="font-mono text-[#10B981]"> ({inviteCode})</span>
              ) : null}
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-amber-950/50 border border-amber-500/35 flex items-start gap-2.5 text-xs text-amber-100">
          <KeyRound className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
          <div className="space-y-1 leading-relaxed">
            <p className="font-semibold text-white">
              Troca obrigatória de senha no primeiro acesso
            </p>
            <p className="text-amber-200/90">
              Esta casa ainda usa o PIN inicial padrão{' '}
              <span className="font-mono font-bold text-[#10B981]">0000</span>. Crie um PIN
              pessoal de <strong>4 dígitos</strong> (diferente de 0000) para
              proteger a privacidade dos itens e finanças antes de continuar.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label
              htmlFor="force-new-pin"
              className="block text-xs font-semibold text-slate-200 mb-1"
            >
              Novo PIN pessoal (4 dígitos) *
            </label>
            <div className="relative">
              <input
                id="force-new-pin"
                type={showNewPin ? 'text' : 'password'}
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                required
                autoFocus
                value={newPin}
                onChange={(e) =>
                  setNewPin(sanitizeFourDigitPinInput(e.target.value))
                }
                placeholder="Ex.: 4829"
                className="w-full min-h-[46px] pl-3.5 pr-11 rounded-xl bg-slate-950 border border-slate-700 font-mono text-base tracking-widest text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#10B981] focus:border-[#10B981]"
              />
              <button
                type="button"
                onClick={() => setShowNewPin((prev) => !prev)}
                aria-label={showNewPin ? 'Ocultar novo PIN' : 'Mostrar novo PIN'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-white"
              >
                {showNewPin ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="force-confirm-pin"
              className="block text-xs font-semibold text-slate-200 mb-1"
            >
              Confirmar novo PIN (4 dígitos) *
            </label>
            <div className="relative">
              <input
                id="force-confirm-pin"
                type={showConfirmPin ? 'text' : 'password'}
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                required
                value={confirmPin}
                onChange={(e) =>
                  setConfirmPin(sanitizeFourDigitPinInput(e.target.value))
                }
                placeholder="Repita os 4 dígitos"
                className="w-full min-h-[46px] pl-3.5 pr-11 rounded-xl bg-slate-950 border border-slate-700 font-mono text-base tracking-widest text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#10B981] focus:border-[#10B981]"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPin((prev) => !prev)}
                aria-label={
                  showConfirmPin
                    ? 'Ocultar confirmação de PIN'
                    : 'Mostrar confirmação de PIN'
                }
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-white"
              >
                {showConfirmPin ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 flex items-start gap-2 text-xs text-red-200"
            >
              <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full min-h-[48px] px-4 rounded-xl bg-[#10B981] text-slate-950 text-sm font-bold flex items-center justify-center gap-2 hover:bg-emerald-400 active:scale-[0.98] transition-all disabled:opacity-50"
          >
            <Lock className="w-4 h-4" />
            <span>
              {busy
                ? 'Salvando PIN no Supabase...'
                : 'Salvar PIN Pessoal e Entrar'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
