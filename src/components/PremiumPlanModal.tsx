import { useEffect, useState } from 'react';
import {
  Check,
  Crown,
  Infinity as InfinityIcon,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  FREE_HOUSEHOLD_LIMIT,
  FREE_MONTHLY_AI_SCAN_LIMIT,
  PREMIUM_PRICING,
  PremiumBillingCycle,
  PremiumTriggerReason,
  useSubscription,
} from '../hooks/useSubscription';

export type { PremiumBillingCycle, PremiumTriggerReason };

interface PremiumOfferCardProps {
  onOpenModal: (initialCycle?: PremiumBillingCycle) => void;
  compact?: boolean;
}

export function PremiumOfferCard({
  onOpenModal,
  compact = false,
}: PremiumOfferCardProps) {
  const [imgError, setImgError] = useState(false);
  const { isPremium, billingCycle, aiScansRemaining } = useSubscription();

  return (
    <section
      aria-label="Oferta do Plano Premium Repõe Aí"
      className={`rounded-2xl bg-slate-900 border border-emerald-500/30 text-slate-100 shadow-sm min-w-0 overflow-hidden ${
        compact ? 'p-4' : 'p-5 sm:p-6'
      }`}
    >
      <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5 min-w-0">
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

        <div className="flex-1 w-full min-w-0 text-center sm:text-left space-y-2">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs text-[#10B981] font-semibold">
              <span>
                {isPremium
                  ? `Repõe Aí Premium (${
                      billingCycle === 'monthly' ? 'Mensal' : 'Anual'
                    })`
                  : 'Repõe Aí Premium'}
              </span>
              <span aria-hidden="true">·</span>
              <span>100% sem anúncios</span>
            </div>
            <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-white">
              {isPremium
                ? 'Assinatura ativa com todos os recursos liberados'
                : 'Controle doméstico completo sem anúncios'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {isPremium
                ? 'Casas compartilhadas ilimitadas, leituras por Foto/PDF via IA ilimitadas e zero anúncios intersticiais ou premiados.'
                : `No plano Grátis você tem ${FREE_HOUSEHOLD_LIMIT} casa e ${FREE_MONTHLY_AI_SCAN_LIMIT} leituras IA/mês (restam ${aiScansRemaining}). Assine para liberar tudo sem anúncios.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1 text-xs sm:text-sm pt-0.5">
            <span className="font-mono tabular-nums font-bold text-white">
              R$ 9,90
              <span className="font-sans font-normal text-slate-400">
                /mês
              </span>
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="font-mono tabular-nums font-bold text-[#10B981]">
              R$ 89,90
              <span className="font-sans font-normal text-emerald-300/90">
                /ano (economize {PREMIUM_PRICING.annual.discountPercent}%)
              </span>
            </span>
          </div>
        </div>

        <div className="w-full sm:w-auto flex flex-col gap-2 shrink-0 min-w-0">
          <button
            type="button"
            onClick={() => onOpenModal(billingCycle ?? 'annual')}
            className="w-full sm:w-auto max-w-full min-w-0 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#10B981] text-slate-950 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-emerald-400 active:scale-[0.98] transition-all"
          >
            <Crown className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {isPremium ? 'Gerenciar Premium' : 'Conhecer Premium'}
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}

const TRIGGER_REASON_COPY: Record<
  PremiumTriggerReason,
  { title: string; body: string } | null
> = {
  general: null,
  multi_house: {
    title: 'Limite do Plano Grátis: 1 casa/residência',
    body: 'Para criar novas casas ou alternar entre múltiplas residências (Casa Cidade, Casa Praia, etc.), assine o Repõe Aí Premium.',
  },
  shared_sync: {
    title: 'Casas Compartilhadas & Sincronização ilimitada',
    body: 'No plano Grátis o uso é limitado a 1 residência. Com o Premium, compartilhe e sincronize casas ilimitadas com sua família sem anúncios.',
  },
  ai_scan_limit: {
    title: `Você atingiu as ${FREE_MONTHLY_AI_SCAN_LIMIT} leituras IA deste mês`,
    body: 'No plano Grátis você tem 5 leituras de Foto/PDF via IA por mês (QR Code e lançamento manual continuam livres). Assine o Premium para leituras ilimitadas e sem anúncios.',
  },
  remove_ads: {
    title: 'Navegue 100% sem anúncios',
    body: 'Remova anúncios intersticiais e premiados e libere casas e leituras por IA ilimitadas.',
  },
};

interface PremiumPlanModalProps {
  open: boolean;
  initialCycle?: PremiumBillingCycle;
  triggerReason?: PremiumTriggerReason;
  onClose: () => void;
  onPlanSelected?: (message: string) => void;
}

export function PremiumPlanModal({
  open,
  initialCycle = 'annual',
  triggerReason = 'general',
  onClose,
  onPlanSelected,
}: PremiumPlanModalProps) {
  const {
    plan_type,
    isPremium,
    billingCycle,
    aiScansUsedThisMonth,
    aiScansRemaining,
    activatePremium,
    downgradeToFree,
  } = useSubscription();

  const [selectedCycle, setSelectedCycle] = useState<PremiumBillingCycle>(
    billingCycle ?? initialCycle
  );
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedCycle(billingCycle ?? initialCycle);
  }, [open, initialCycle, billingCycle]);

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

  const reasonBanner = !isPremium ? TRIGGER_REASON_COPY[triggerReason] : null;

  const handleConfirmPlan = () => {
    activatePremium(selectedCycle);
    const label =
      selectedCycle === 'annual'
        ? `Anual (${PREMIUM_PRICING.annual.label})`
        : `Mensal (${PREMIUM_PRICING.monthly.label})`;
    onPlanSelected?.(
      `Plano Premium ${label} ativado — casas compartilhadas e leituras por IA ilimitadas sem anúncios!`
    );
    onClose();
  };

  const handleSwitchToFree = () => {
    downgradeToFree();
    onPlanSelected?.(
      'Plano alterado para Grátis (1 casa e 5 leituras de Foto/PDF via IA por mês).'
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
          <div className="flex items-center gap-2 text-[#10B981] min-w-0">
            <Crown className="w-5 h-5 shrink-0" />
            <span className="text-xs font-bold tracking-wide truncate">
              Repõe Aí Premium
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="text-xs font-semibold text-slate-300 truncate">
              Plano atual: {plan_type === 'premium' ? 'Premium' : 'Grátis'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar plano Premium"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {reasonBanner && (
            <div
              role="status"
              className="p-3.5 rounded-2xl bg-amber-950/50 border border-amber-500/35 text-xs text-amber-100 space-y-1"
            >
              <p className="font-bold text-amber-300">{reasonBanner.title}</p>
              <p className="leading-relaxed text-amber-100/90">
                {reasonBanner.body}
              </p>
            </div>
          )}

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
                Casas compartilhadas ilimitadas, leituras de nota por Foto/PDF com IA sem limite mensal e experiência livre de anúncios.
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
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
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
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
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

          {/* Free vs Premium Summary */}
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-200">
                Comparativo Grátis vs. Premium
              </p>
              {!isPremium && (
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  Uso IA mês: {aiScansUsedThisMonth} · Restantes: {aiScansRemaining}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1.5">
                <p className="font-bold text-slate-300">Plano Grátis</p>
                <p className="text-slate-400">
                  · {FREE_HOUSEHOLD_LIMIT} casa/residência
                </p>
                <p className="text-slate-400">
                  · {FREE_MONTHLY_AI_SCAN_LIMIT} leituras Foto/PDF IA por mês (+1 por anúncio premiado)
                </p>
                <p className="text-slate-400">
                  · QR Code e lançamento manual livres
                </p>
                <p className="text-slate-400">
                  · Anúncio intersticial após concluir notas
                </p>
              </div>

              <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/35 space-y-1.5">
                <p className="font-bold text-[#10B981]">Plano Premium</p>
                <p className="text-slate-200 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                  <span>Casas compartilhadas ilimitadas</span>
                </p>
                <p className="text-slate-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                  <span>Leituras Foto/PDF por IA ilimitadas</span>
                </p>
                <p className="text-slate-200 flex items-center gap-1.5">
                  <InfinityIcon className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                  <span>QR Code e manual ilimitados</span>
                </p>
                <p className="text-slate-200 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                  <span>Zero anúncios intersticiais ou premiados</span>
                </p>
              </div>
            </div>
          </div>

          {isPremium && (
            <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/35 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#10B981] font-semibold">
                Assinatura Premium ativa:{' '}
                <strong>
                  {billingCycle === 'monthly'
                    ? `Mensal (${PREMIUM_PRICING.monthly.label})`
                    : `Anual (${PREMIUM_PRICING.annual.label})`}
                </strong>
              </span>
              <button
                type="button"
                onClick={handleSwitchToFree}
                className="text-xs font-semibold text-slate-400 hover:text-white underline underline-offset-2"
              >
                Voltar ao plano Grátis
              </button>
            </div>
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
                {isPremium && billingCycle === selectedCycle
                  ? `Renovar / Manter ${
                      selectedCycle === 'annual' ? 'Anual' : 'Mensal'
                    }`
                  : selectedCycle === 'annual'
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
