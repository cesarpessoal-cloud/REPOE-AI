import { AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import { StockStatus } from '../types';
import { getStatusLabel } from '../utils/forecast';

interface StatusIndicatorProps {
  status: StockStatus;
  daysRemaining: number;
  manuallyOutOfStock: boolean;
}

export function StatusIndicator({
  status,
  daysRemaining,
  manuallyOutOfStock,
}: StatusIndicatorProps) {
  const label = getStatusLabel(status, daysRemaining, manuallyOutOfStock);

  if (status === 'critical') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-[#DC2626] whitespace-nowrap shrink-0 min-w-0 max-w-full">
        <AlertCircle className="w-3.5 h-3.5 text-[#EF4444] shrink-0" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </span>
    );
  }

  if (status === 'warning') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-amber-700 whitespace-nowrap shrink-0 min-w-0 max-w-full">
        <Clock className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-[#059669] whitespace-nowrap shrink-0 min-w-0 max-w-full">
      <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </span>
  );
}
