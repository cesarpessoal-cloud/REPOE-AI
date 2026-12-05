import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Clock,
  FileDown,
  Plus,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  CasualExpense,
  ExtraShoppingItem,
  MAINTENANCE_TYPES,
  MaintenanceType,
  Vehicle,
  VehicleMaintenance,
} from '../types';
import { formatShortDateBR, getTodayISO } from '../utils/dates';
import { formatCurrencyBR } from '../utils/pricing';
import {
  addMonthsISO,
  evaluateMaintenanceStatus,
  findUnlinkedFinanceMaintenances,
  resolveVehicleKey,
  resolveVehicleLabel,
  suggestNextMaintenanceDue,
} from '../utils/vehicles';
import {
  ConfirmDeletePayload,
  ConfirmDeleteSheet,
} from './ConfirmDeleteSheet';
import { VehicleStatusBadge } from './VehicleStatusBadge';

interface VehicleMaintenancePanelProps {
  vehicles: Vehicle[];
  selectedVehicleId: string;
  vehicleOdometers: Map<string, number>;
  maintenances: VehicleMaintenance[];
  casualExpenses?: CasualExpense[];
  extraItems?: ExtraShoppingItem[];
  availableCategories?: string[];
  showForm: boolean;
  onToggleForm: (open: boolean) => void;
  onAddMaintenance: (
    payload: Omit<VehicleMaintenance, 'id' | 'createdAt'>
  ) => void;
  onDeleteMaintenance: (maintenanceId: string) => void;
}

export function VehicleMaintenancePanel({
  vehicles,
  selectedVehicleId,
  vehicleOdometers,
  maintenances,
  casualExpenses = [],
  extraItems = [],
  availableCategories = [],
  showForm,
  onToggleForm,
  onAddMaintenance,
  onDeleteMaintenance,
}: VehicleMaintenancePanelProps) {
  const todayISO = getTodayISO();

  const [formVehicleId, setFormVehicleId] = useState<string>(
    selectedVehicleId !== 'all'
      ? selectedVehicleId
      : vehicles[0]?.id ?? 'veh-clio'
  );
  const [formType, setFormType] = useState<MaintenanceType>(
    'Troca de Óleo e Filtros'
  );
  const [formDate, setFormDate] = useState(todayISO);
  const [formKm, setFormKm] = useState('');
  const [nextDueKm, setNextDueKm] = useState('');
  const [nextDueDate, setNextDueDate] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formWorkshop, setFormWorkshop] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [showFinanceImport, setShowFinanceImport] = useState(false);
  const [candidateOverrides, setCandidateOverrides] = useState<
    Record<
      string,
      { vehicleId?: string; type?: MaintenanceType; odometerKm?: string }
    >
  >({});

  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    payload: ConfirmDeletePayload;
  } | null>(null);

  useEffect(() => {
    if (selectedVehicleId !== 'all') {
      setFormVehicleId(selectedVehicleId);
    } else if (!vehicles.some((v) => v.id === formVehicleId) && vehicles[0]) {
      setFormVehicleId(vehicles[0].id);
    }
  }, [selectedVehicleId, vehicles, formVehicleId]);

  const currentFormVehicleOdometer = vehicleOdometers.get(formVehicleId) ?? 0;

  useEffect(() => {
    if (showForm && !formKm && currentFormVehicleOdometer > 0) {
      setFormKm(String(currentFormVehicleOdometer));
    }
  }, [showForm, currentFormVehicleOdometer, formKm]);

  const applyKmOffset = (offsetKm: number) => {
    const baseKm =
      Number(formKm.replace(',', '.')) || currentFormVehicleOdometer || 0;
    if (baseKm > 0) {
      setNextDueKm(String(Math.round(baseKm + offsetKm)));
    } else {
      setNextDueKm(String(offsetKm));
    }
  };

  const applyMonthsOffset = (months: number) => {
    const baseDate = formDate || todayISO;
    setNextDueDate(addMonthsISO(baseDate, months));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const chosenVehicle =
      vehicles.find((v) => v.id === formVehicleId) ?? vehicles[0];
    if (!chosenVehicle) {
      setFormError('Selecione um veículo.');
      return;
    }

    const parsedKm = formKm.trim() ? Number(formKm.replace(',', '.')) : 0;
    if (!Number.isFinite(parsedKm) || parsedKm < 0) {
      setFormError('Informe uma quilometragem válida.');
      return;
    }

    const parsedNextKm = nextDueKm.trim()
      ? Number(nextDueKm.replace(',', '.'))
      : null;
    if (
      parsedNextKm !== null &&
      (!Number.isFinite(parsedNextKm) || parsedNextKm <= 0)
    ) {
      setFormError('Informe um KM válido para a próxima troca.');
      return;
    }

    const parsedAmount = formAmount.trim()
      ? Number(formAmount.replace(',', '.'))
      : 0;
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setFormError('Informe um valor válido.');
      return;
    }

    onAddMaintenance({
      vehicleId: chosenVehicle.id,
      vehicleName: chosenVehicle.name,
      type: formType,
      date: formDate || todayISO,
      odometerKm: Math.round(parsedKm),
      nextDueKm: parsedNextKm !== null ? Math.round(parsedNextKm) : null,
      nextDueDate: nextDueDate.trim() || null,
      notes: formNotes.trim() || undefined,
      workshop: formWorkshop.trim() || undefined,
      amount: Math.round(parsedAmount * 100) / 100,
    });

    setFormNotes('');
    setFormWorkshop('');
    setFormAmount('');
    setNextDueKm('');
    setNextDueDate('');
    setFormKm('');
    onToggleForm(false);
  };

  const filteredMaintenances = useMemo(() => {
    const scoped =
      selectedVehicleId === 'all'
        ? maintenances
        : maintenances.filter(
            (m) => resolveVehicleKey(m, vehicles) === selectedVehicleId
          );

    return scoped
      .map((m) => {
        const vehKey = resolveVehicleKey(m, vehicles);
        const currentOdo = vehicleOdometers.get(vehKey) ?? m.odometerKm ?? 0;
        const evalResult = evaluateMaintenanceStatus(m, currentOdo, todayISO);
        return {
          item: m,
          currentOdo,
          evaluation: evalResult,
        };
      })
      .sort((a, b) => {
        if (b.item.date !== a.item.date) {
          return b.item.date.localeCompare(a.item.date);
        }
        return b.item.odometerKm - a.item.odometerKm;
      });
  }, [maintenances, selectedVehicleId, vehicles, vehicleOdometers, todayISO]);

  const summary = useMemo(() => {
    let overdue = 0;
    let upcoming = 0;
    let ok = 0;
    let totalSpent = 0;

    for (const row of filteredMaintenances) {
      totalSpent += row.item.amount || 0;
      if (row.evaluation.status === 'critical') overdue += 1;
      else if (row.evaluation.status === 'warning') upcoming += 1;
      else ok += 1;
    }

    return {
      overdue,
      upcoming,
      ok,
      totalSpent: Math.round(totalSpent * 100) / 100,
    };
  }, [filteredMaintenances]);

  const activeVehicleLabel =
    selectedVehicleId === 'all'
      ? 'Todos os veículos'
      : vehicles.find((v) => v.id === selectedVehicleId)?.name ?? 'Veículo';

  const unlinkedFinanceCandidates = useMemo(
    () =>
      findUnlinkedFinanceMaintenances({
        casualExpenses,
        extraItems,
        maintenances,
        vehicles,
        availableCategories,
      }),
    [casualExpenses, extraItems, maintenances, vehicles, availableCategories]
  );

  const handleConvertCandidate = (
    candidate: (typeof unlinkedFinanceCandidates)[number]
  ) => {
    const override = candidateOverrides[candidate.groupKey];
    const targetVehId =
      override?.vehicleId ||
      candidate.suggestedVehicleId ||
      (selectedVehicleId !== 'all' ? selectedVehicleId : vehicles[0]?.id) ||
      'veh-clio';
    const targetVeh =
      vehicles.find((v) => v.id === targetVehId) ?? vehicles[0];
    const targetType = override?.type ?? candidate.suggestedType;
    const defaultOdo = vehicleOdometers.get(targetVehId) ?? 0;
    const rawOdo = override?.odometerKm?.trim();
    const parsedOdo = rawOdo
      ? Number(rawOdo.replace(',', '.'))
      : defaultOdo;
    const effectiveOdo =
      Number.isFinite(parsedOdo) && parsedOdo > 0 ? Math.round(parsedOdo) : 0;

    const suggestedDue = suggestNextMaintenanceDue(
      targetType,
      candidate.date,
      effectiveOdo
    );

    onAddMaintenance({
      vehicleId: targetVeh?.id ?? targetVehId,
      vehicleName: targetVeh?.name,
      type: targetType,
      date: candidate.date,
      odometerKm: effectiveOdo,
      nextDueKm: suggestedDue.nextDueKm,
      nextDueDate: suggestedDue.nextDueDate,
      workshop: candidate.establishment,
      notes: candidate.itemsSummary.slice(0, 220),
      amount: candidate.totalAmount,
      skipFinanceTotal: true,
      sourceExpenseIds: candidate.expenseIds,
    });
  };

  return (
    <div className="space-y-5">
      {/* Status Summary Strip */}
      <section
        aria-label="Resumo de revisões e manutenções"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#DC2626]">
              Vencidos
            </span>
            <AlertCircle className="w-4 h-4 text-[#EF4444]" aria-hidden="true" />
          </div>
          <span className="block text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {summary.overdue}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5 truncate">
            revisões atrasadas
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-amber-700">
              Próximo
            </span>
            <Clock className="w-4 h-4 text-[#F59E0B]" aria-hidden="true" />
          </div>
          <span className="block text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {summary.upcoming}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5 truncate">
            até 1.000 km ou 30d
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#059669]">Em dia</span>
            <CheckCircle2
              className="w-4 h-4 text-[#10B981]"
              aria-hidden="true"
            />
          </div>
          <span className="block text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {summary.ok}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5 truncate">
            serviços regulares
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              Total investido
            </span>
            <Wrench className="w-4 h-4 text-slate-500" aria-hidden="true" />
          </div>
          <span className="block text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {formatCurrencyBR(summary.totalSpent)}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5 truncate">
            {activeVehicleLabel}
          </span>
        </div>
      </section>

      {/* Form: Nova Manutenção / Troca de Óleo */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="p-4 sm:p-5 rounded-2xl bg-white border border-emerald-200 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Registrar Troca de Óleo ou Manutenção
            </h3>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-700">
              Veículo
            </span>
            <div
              className="flex flex-wrap items-center gap-2"
              role="radiogroup"
              aria-label="Veículo da manutenção"
            >
              {vehicles.map((veh) => {
                const isSelected = formVehicleId === veh.id;
                return (
                  <button
                    key={veh.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => {
                      setFormVehicleId(veh.id);
                      const nextOdo = vehicleOdometers.get(veh.id) ?? 0;
                      if (nextOdo > 0) setFormKm(String(nextOdo));
                    }}
                    className={`min-h-[42px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                      isSelected
                        ? 'bg-[#059669] text-white border-[#059669] shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Car className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{veh.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="maint-type"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Tipo de serviço
              </label>
              <select
                id="maint-type"
                value={formType}
                onChange={(e) =>
                  setFormType(e.target.value as MaintenanceType)
                }
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              >
                {MAINTENANCE_TYPES.map((mt) => (
                  <option key={mt} value={mt}>
                    {mt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="maint-date"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Data do serviço
              </label>
              <input
                id="maint-date"
                type="date"
                max={todayISO}
                required
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>

            <div>
              <label
                htmlFor="maint-km"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                KM atual
              </label>
              <input
                id="maint-km"
                type="number"
                min="0"
                step="1"
                value={formKm}
                onChange={(e) => setFormKm(e.target.value)}
                placeholder={
                  currentFormVehicleOdometer > 0
                    ? `Atual: ${currentFormVehicleOdometer.toLocaleString('pt-BR')}`
                    : 'Ex.: 45200'
                }
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label
                  htmlFor="maint-next-km"
                  className="text-xs font-semibold text-slate-700"
                >
                  Próxima troca por KM
                </label>
                <div className="flex items-center gap-1">
                  {[5000, 10000, 15000].map((offset) => (
                    <button
                      key={offset}
                      type="button"
                      onClick={() => applyKmOffset(offset)}
                      className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-mono font-semibold text-slate-700 hover:border-emerald-400 hover:text-[#059669]"
                    >
                      +{offset / 1000}k
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="maint-next-km"
                type="number"
                min="0"
                step="1"
                value={nextDueKm}
                onChange={(e) => setNextDueKm(e.target.value)}
                placeholder="Ex.: 55200 (KM previsto)"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label
                  htmlFor="maint-next-date"
                  className="text-xs font-semibold text-slate-700"
                >
                  Próxima data prevista
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => applyMonthsOffset(6)}
                    className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 hover:border-emerald-400 hover:text-[#059669]"
                  >
                    +6 meses
                  </button>
                  <button
                    type="button"
                    onClick={() => applyMonthsOffset(12)}
                    className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-700 hover:border-emerald-400 hover:text-[#059669]"
                  >
                    +1 ano
                  </button>
                </div>
              </div>
              <input
                id="maint-next-date"
                type="date"
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="maint-workshop"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Oficina / Local
              </label>
              <input
                id="maint-workshop"
                type="text"
                value={formWorkshop}
                onChange={(e) => setFormWorkshop(e.target.value)}
                placeholder="Ex.: Oficina Central / Concessionária"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>

            <div>
              <label
                htmlFor="maint-amount"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Valor (R$)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                  R$
                </span>
                <input
                  id="maint-amount"
                  type="number"
                  step="0.01"
                  min="0"
                  value={formAmount}
                  onChange={(e) => setFormAmount(e.target.value)}
                  placeholder="0,00"
                  className="w-full min-h-[44px] pl-8 pr-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="maint-notes"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Especificação / Observação
              </label>
              <input
                id="maint-notes"
                type="text"
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                placeholder="Ex.: Óleo 0W30 ou 5W30, filtro, O.S. 1234"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
          </div>

          {formError && (
            <p className="text-xs font-medium text-[#DC2626]">{formError}</p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onToggleForm(false)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl bg-[#059669] text-white text-sm font-semibold flex items-center gap-2 hover:bg-emerald-700 active:scale-[0.98] transition-all shadow-xs"
            >
              <Check className="w-4 h-4" />
              <span>Salvar Manutenção</span>
            </button>
          </div>
        </form>
      )}

      {/* List of Maintenances */}
      <section className="rounded-2xl bg-white border border-slate-200/80 overflow-hidden">
        <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 truncate">
            Histórico de Óleo e Revisões · {activeVehicleLabel}
          </h3>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowFinanceImport((prev) => !prev)}
              className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                showFinanceImport
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Importar das Finanças</span>
              {unlinkedFinanceCandidates.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold tabular-nums ${
                    showFinanceImport
                      ? 'bg-white/20 text-white'
                      : 'bg-emerald-50 text-[#059669]'
                  }`}
                >
                  {unlinkedFinanceCandidates.length}
                </span>
              )}
            </button>

            {!showForm && (
              <button
                type="button"
                onClick={() => onToggleForm(true)}
                className="min-h-[34px] px-3 rounded-lg bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-emerald-700 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Registrar</span>
              </button>
            )}
          </div>
        </div>

        {showFinanceImport && (
          <div className="p-4 bg-emerald-50/40 border-b border-emerald-100 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-slate-900">
                  Lançamentos automotivos encontrados em Finanças
                </p>
                <p className="text-[11px] text-slate-600">
                  Converta notas de oficina, troca de óleo ou peças já lançadas em Finanças para o histórico do carro — o valor não será somado duas vezes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFinanceImport(false)}
                aria-label="Fechar importação das Finanças"
                className="min-h-[30px] min-w-[30px] rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {unlinkedFinanceCandidates.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-white border border-slate-200/80 text-xs text-slate-600">
                Todos os lançamentos de oficina/manutenção já registrados em Finanças já possuem cartão correspondente em Óleo e Revisões.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {unlinkedFinanceCandidates.map((cand) => {
                  const ov = candidateOverrides[cand.groupKey];
                  const vehId =
                    ov?.vehicleId ||
                    cand.suggestedVehicleId ||
                    (selectedVehicleId !== 'all'
                      ? selectedVehicleId
                      : vehicles[0]?.id) ||
                    'veh-clio';
                  const maintType = ov?.type ?? cand.suggestedType;
                  const defaultOdo = vehicleOdometers.get(vehId) ?? 0;
                  const odoInput =
                    ov?.odometerKm !== undefined
                      ? ov.odometerKm
                      : defaultOdo > 0
                      ? String(defaultOdo)
                      : '';
                  const numericOdo = Number(odoInput.replace(',', '.')) || 0;
                  const previewDue = suggestNextMaintenanceDue(
                    maintType,
                    cand.date,
                    numericOdo
                  );

                  return (
                    <li
                      key={cand.groupKey}
                      className="p-3.5 rounded-xl bg-white border border-emerald-200/80 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <span className="block text-xs sm:text-sm font-bold text-slate-900 truncate">
                            {cand.establishment}
                          </span>
                          <span className="block text-[11px] text-slate-500">
                            {formatShortDateBR(cand.date)} · {cand.itemsSummary}
                          </span>
                        </div>
                        <span className="font-mono text-sm font-bold tabular-nums text-slate-900 shrink-0">
                          {formatCurrencyBR(cand.totalAmount)}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                          value={vehId}
                          aria-label={`Veículo para ${cand.establishment}`}
                          onChange={(e) =>
                            setCandidateOverrides((prev) => ({
                              ...prev,
                              [cand.groupKey]: {
                                ...prev[cand.groupKey],
                                vehicleId: e.target.value,
                              },
                            }))
                          }
                          className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
                        >
                          {vehicles.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name}
                            </option>
                          ))}
                        </select>

                        <select
                          value={maintType}
                          aria-label={`Tipo de manutenção para ${cand.establishment}`}
                          onChange={(e) =>
                            setCandidateOverrides((prev) => ({
                              ...prev,
                              [cand.groupKey]: {
                                ...prev[cand.groupKey],
                                type: e.target.value as MaintenanceType,
                              },
                            }))
                          }
                          className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
                        >
                          {MAINTENANCE_TYPES.map((mt) => (
                            <option key={mt} value={mt}>
                              {mt}
                            </option>
                          ))}
                        </select>

                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={odoInput}
                          onChange={(e) =>
                            setCandidateOverrides((prev) => ({
                              ...prev,
                              [cand.groupKey]: {
                                ...prev[cand.groupKey],
                                odometerKm: e.target.value,
                              },
                            }))
                          }
                          placeholder="KM (opcional)"
                          aria-label={`KM do serviço em ${cand.establishment}`}
                          className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono tabular-nums text-slate-900"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-slate-500">
                          {previewDue.nextDueKm || previewDue.nextDueDate
                            ? `Próxima sugerida: ${[
                                previewDue.nextDueKm
                                  ? `${previewDue.nextDueKm.toLocaleString('pt-BR')} km`
                                  : null,
                                previewDue.nextDueDate
                                  ? formatShortDateBR(previewDue.nextDueDate)
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' ou ')}`
                            : 'Sem vencimento automático sugerido'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleConvertCandidate(cand)}
                          className="min-h-[36px] px-3 rounded-lg bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Converter em Revisão</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {filteredMaintenances.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900">
              Nenhuma manutenção registrada ainda
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Registre trocas de óleo, revisões ou pneus para acompanhar o próximo vencimento por km ou data e lançar automaticamente em Finanças.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filteredMaintenances.map(({ item, evaluation }) => {
              const vehicleLabel = resolveVehicleLabel(item, vehicles);

              return (
                <li
                  key={item.id}
                  className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {item.type}
                      </span>
                      <VehicleStatusBadge
                        status={evaluation.status}
                        label={evaluation.badgeLabel}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700">
                        {vehicleLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatShortDateBR(item.date)}
                      </span>
                      {item.odometerKm > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {item.odometerKm.toLocaleString('pt-BR')} km
                          </span>
                        </>
                      )}
                      {item.workshop && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.workshop}</span>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span
                        className={`font-medium ${
                          evaluation.status === 'critical'
                            ? 'text-[#DC2626]'
                            : evaluation.status === 'warning'
                            ? 'text-amber-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {evaluation.detailLabel}
                      </span>
                      {item.notes && (
                        <>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="text-slate-600">{item.notes}</span>
                        </>
                      )}
                    </div>

                    {(item.nextDueKm || item.nextDueDate) && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        <span>
                          Próxima:{' '}
                          {[
                            item.nextDueKm
                              ? `${item.nextDueKm.toLocaleString('pt-BR')} km`
                              : null,
                            item.nextDueDate
                              ? formatShortDateBR(item.nextDueDate)
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' ou ')}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                    <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                      {item.amount > 0 ? formatCurrencyBR(item.amount) : 'Sem custo'}
                    </span>

                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          id: item.id,
                          payload: {
                            itemName: `${item.type} · ${vehicleLabel}`,
                            details: `${formatShortDateBR(item.date)}${
                              item.amount > 0
                                ? ` · ${formatCurrencyBR(item.amount)}`
                                : ''
                            }`,
                          },
                        })
                      }
                      aria-label={`Excluir ${item.type} de ${vehicleLabel}`}
                      className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-[#EF4444] hover:bg-red-50 flex items-center justify-center transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ConfirmDeleteSheet
        target={deleteTarget?.payload ?? null}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteMaintenance(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
}
