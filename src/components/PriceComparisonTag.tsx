import { Check, TrendingDown, TrendingUp } from 'lucide-react';
import { formatCurrencyBR } from '../utils/pricing';

interface PriceComparisonTagProps {
  currentPrice?: number | null;
  referencePrice?: number | null;
  compact?: boolean;
}

export function PriceComparisonTag({
  currentPrice,
  referencePrice,
  compact = false,
}: PriceComparisonTagProps) {
  if (
    currentPrice == null ||
    currentPrice <= 0 ||
    referencePrice == null ||
    referencePrice <= 0
  ) {
    return null;
  }

  const diff = Math.round((currentPrice - referencePrice) * 100) / 100;

  if (diff < -0.005) {
    return (
      <span
        title={`Mais barato que a referência (${formatCurrencyBR(referencePrice)})`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-emerald-200/90 bg-emerald-50 text-[#059669] text-[11px] font-semibold font-mono tabular-nums whitespace-nowrap"
      >
        <TrendingDown className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>
          -{formatCurrencyBR(Math.abs(diff))}
          {compact ? '' : ' vs menor'}
        </span>
      </span>
    );
  }

  if (Math.abs(diff) <= 0.005) {
    return (
      <span
        title={`Igual ao menor preço registrado (${formatCurrencyBR(referencePrice)})`}
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-emerald-200/90 bg-emerald-50 text-[#059669] text-[11px] font-semibold whitespace-nowrap"
      >
        <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{compact ? 'Menor' : 'Menor preço'}</span>
      </span>
    );
  }

  const pctAbove = diff / referencePrice;
  const isHigh = pctAbove >= 0.15;

  return (
    <span
      title={`Acima do menor preço registrado (${formatCurrencyBR(referencePrice)})`}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-semibold font-mono tabular-nums whitespace-nowrap ${
        isHigh
          ? 'border-red-200/90 bg-red-50 text-[#DC2626]'
          : 'border-amber-200/90 bg-amber-50 text-amber-700'
      }`}
    >
      <TrendingUp className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>
        +{formatCurrencyBR(diff)}
        {compact ? '' : ' vs menor'}
      </span>
    </span>
  );
}
