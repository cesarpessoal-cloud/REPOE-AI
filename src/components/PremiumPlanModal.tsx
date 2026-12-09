import { useEffect, useState } from 'react';
import { Check, Crown, ShieldCheck, X } from 'lucide-react';

export type PremiumBillingCycle = 'monthly' | 'annual';

const PREMIUM_PLAN_STORAGE_KEY = 'repoe_premium_selection_v1';

export function readStoredPremiumSelection(): {
  cycle: PremiumBillingCycle;
  activatedAt: string;
} | null {
  try {
    const raw = localStorage.getItem(PREMIUM_PLAN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      cycle?: PremiumBillingCycle;
      activatedAt?: string;
    };
    if (
      (parsed.cycle === 'monthly' || parsed.cycle === 'annual') &&
      typeof parsed.activatedAt === 'string'
    ) {
      return { cycle: parsed.cycle, activatedAt: parsed.activatedAt };
    }
    return null;
  } catch {
    return null;
  }
}

interface PremiumOfferCardProps {
  onOpenModal: (initialCycle?: PremiumBillingCycle) => void;
  compact?: boolean;
}

export function PremiumOfferCard({
  onOpenModal,
  compact = false,
}: PremiumOfferCardProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <section
      aria-label="Oferta do Plano Premium Repõe Aí"
      className={`rounded-2xl bg-slate-900 border border-emerald-500/30 text-slate-100 shadow-sm ${
        compact ? 'p-4' : 'p-5 sm:p-6'
      }`}
    >
      <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5">
        <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-slate-950 border border-emerald-500/35 p-2 flex items-center justify-center shrink-0">
          {!imgError ? (
            <img
              src="/coruja-mascote.png"
              alt="Coruja mascote do Repõe Aí"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-contain"
            />
          ) : (
            <Crown className="w-9 h-9 text-[#10B981]" aria-hidden="true" />
          )}
        </div>

        <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs text-[#10B981] font-semibold">
              <span>Repõe Aí Premium</span>
              <span aria-hidden="true">·</span>
              <span>100% sem anúncios</span>
            </div>
            <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-white">
              Controle doméstico completo sem anúncios
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Leitura ilimitada de notas por QR Code, foto ou PDF, múltiplas casas sincronizadas e alertas inteligentes.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1 text-xs sm:text-sm pt-0.5">
            <span className="font-mono tabular-nums font-bold text-white">
              R$ 9,90<span className="font-sans font-normal text-slate-400">/mês</span>
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="font-mono tabular-nums font-bold text-[#10B981]">
              R$ 89,90<span className="font-sans font-normal text-emerald-300/90">/ano (economize 24%)</span>
            </span>
          </div>
        </div>

        <div className="w-full sm:w-auto flex flex-col gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenModal('annual')}
            className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-[#10B981] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-emerald-400 active:scale-[0.98] transition-all whitespace-nowrap"
          >
            <Crown className="w-4 h-4 shrink-0" />
            <span>Conhecer Premium</span>
          </button>
        </div>
      </div>
    </section>
  );
}

interface PremiumPlanModalProps {
  open: boolean;
  initialCycle?: PremiumBillingCycle;
  onClose: () => void;
  onPlanSelected?: (message: string) => void;
}

export function PremiumPlanModal({
  open,
  initialCycle = 'annual',
  onClose,
  onPlanSelected,
}: PremiumPlanModalProps) {
  const [selectedCycle, setSelectedCycle] =
    useState<PremiumBillingCycle>(initialCycle);
  const [imgError, setImgError] = useState(false);
  const [savedPlan, setSavedPlan] = useState<{
    cycle: PremiumBillingCycle;
    activatedAt: string;
  } | null>(() => readStoredPremiumSelection());

  useEffect(() => {
    if (!open) return;
    setSelectedCycle(initialCycle);
    setSavedPlan(readStoredPremiumSelection());
  }, [open, initialCycle]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleConfirmPlan = () => {
    const next = {
      cycle: selectedCycle,
      activatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(PREMIUM_PLAN_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
    setSavedPlan(next);
    const label =
      selectedCycle === 'annual' ? 'Anual (R$ 89,90/ano)' : 'Mensal (R$ 9,90/mês)';
    onPlanSelected?.(
      `Plano Premium ${label} selecionado — controle doméstico sem anúncios!`
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="premium-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-slate-950 border border-emerald-500/30 text-slate-100 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-slate-950/95 backdrop-blur-md border-b border-slate-800">
          <div className="flex items-center gap-2 text-[#10B981]">
            <Crown className="w-5 h-5 shrink-0" />
            <span className="text-xs font-bold tracking-wide">
              Repõe Aí Premium
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar plano Premium"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {/* Mascot alongside Premium Offer */}
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-900 border border-emerald-500/25 flex flex-col sm:flex-row items-center gap-4">
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-slate-950 border border-emerald-500/35 p-2 flex items-center justify-center shrink-0">
              {!imgError ? (
                <img
                  src="/coruja-mascote.png"
                  alt="Coruja mascote do Repõe Aí"
                  referrerPolicy="no-referrer"
                  onError={() => setImgError(true)}
                  className="w-full h-full object-contain drop-shadow-[0_8px_16px_rgba(16,185,129,0.2)]"
                />
              ) : (
                <ShieldCheck className="w-10 h-10 text-[#10B981]" />
              )}
            </div>

            <div className="text-center sm:text-left space-y-1.5 min-w-0">
              <h2
                id="premium-modal-title"
                className="text-xl font-extrabold tracking-tight text-white text-balance"
              >
                Controle doméstico total e 100% sem anúncios
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Organize despensa, compras, combustível e finanças da família sem interrupções, com sincronização ilimitada e leitura inteligente de notas.
              </p>
            </div>
          </div>

          {/* Plan Options: R$ 9,90/mês & R$ 89,90/ano */}
          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            role="radiogroup"
            aria-label="Escolha o plano Premium"
          >
            <button
              type="button"
              role="radio"
              aria-checked={selectedCycle === 'monthly'}
              onClick={() => setSelectedCycle('monthly')}
              className={`text-left p-4 rounded-2xl border transition-all space-y-1.5 ${
                selectedCycle === 'monthly'
                  ? 'bg-emerald-950/50 border-[#10B981] ring-2 ring-[#10B981]/30'
                  : 'bg-slate-900 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-300">
                  Plano Mensal
                </span>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                    selectedCycle === 'monthly'
                      ? 'border-[#10B981] bg-[#10B981] text-slate-950'
                      : 'border-slate-600'
                  }`}
                >
                  {selectedCycle === 'monthly' && (
                    <Check className="w-3 h-3 stroke-[3]" />
                  )}
                </span>
              </div>
              <p className="font-mono tabular-nums text-2xl font-extrabold text-white">
                R$ 9,90
                <span className="font-sans text-xs font-medium text-slate-400">
                  /mês
                </span>
              </p>
              <p className="text-xs text-slate-400">
                Flexibilidade mensal, cancele quando quiser.
              </p>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={selectedCycle === 'annual'}
              onClick={() => setSelectedCycle('annual')}
              className={`text-left p-4 rounded-2xl border transition-all space-y-1.5 ${
                selectedCycle === 'annual'
                  ? 'bg-emerald-950/50 border-[#10B981] ring-2 ring-[#10B981]/30'
                  : 'bg-slate-900 border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#10B981]">
                  Plano Anual · Economize 24%
                </span>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                    selectedCycle === 'annual'
                      ? 'border-[#10B981] bg-[#10B981] text-slate-950'
                      : 'border-slate-600'
                  }`}
                >
                  {selectedCycle === 'annual' && (
                    <Check className="w-3 h-3 stroke-[3]" />
                  )}
                </span>
              </div>
              <p className="font-mono tabular-nums text-2xl font-extrabold text-white">
                R$ 89,90
                <span className="font-sans text-xs font-medium text-slate-400">
                  /ano
                </span>
              </p>
              <p className="text-xs text-emerald-300/90 font-mono tabular-nums">
                Equivale a R$ 7,49/mês sem anúncios.
              </p>
            </button>
          </div>

          {/* Benefits list */}
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2.5">
            <p className="text-xs font-bold text-slate-200">
              Incluído na sua assinatura
            </p>
            <ul className="space-y-2 text-xs sm:text-sm text-slate-300">
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white">Zero anúncios</strong> em todas as abas e leituras de notas
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <span>
                  Leitura ilimitada de cupons e DANFEs por QR Code, foto ou PDF com conferência de frete e taxas
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <span>
                  Múltiplas casas compartilhadas com membros ilimitados e proteção por PIN
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <span>
                  Visão financeira consolidada, comparador de mercados e alertas de manutenção veicular
                </span>
              </li>
            </ul>
          </div>

          {savedPlan && (
            <p className="text-xs text-[#10B981] bg-emerald-950/40 border border-emerald-500/30 rounded-xl px-3.5 py-2.5">
              Plano preferido salvo neste aparelho:{' '}
              <strong>
                {savedPlan.cycle === 'annual'
                  ? 'Anual (R$ 89,90/ano)'
                  : 'Mensal (R$ 9,90/mês)'}
              </strong>
              .
            </p>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[48px] px-4 rounded-xl border border-slate-700 bg-slate-900 text-slate-200 text-sm font-semibold hover:bg-slate-800 transition-colors"
            >
              Continuar no plano atual
            </button>
            <button
              type="button"
              onClick={handleConfirmPlan}
              className="flex-[1.5] min-h-[48px] px-4 rounded-xl bg-[#10B981] text-slate-950 text-sm font-bold flex items-center justify-center gap-2 hover:bg-emerald-400 active:scale-[0.98] transition-all"
            >
              <Crown className="w-4 h-4 shrink-0" />
              <span>
                {selectedCycle === 'annual'
                  ? 'Assinar Anual · R$ 89,90/ano'
                  : 'Assinar Mensal · R$ 9,90/mês'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
