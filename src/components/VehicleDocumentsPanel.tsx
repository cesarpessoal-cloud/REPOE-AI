import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  VEHICLE_DOCUMENT_TYPES,
  Vehicle,
  VehicleDocument,
  VehicleDocumentType,
} from '../types';
import { formatFullDateBR, getTodayISO } from '../utils/dates';
import { formatCurrencyBR } from '../utils/pricing';
import {
  evaluateDocumentStatus,
  resolveVehicleKey,
  resolveVehicleLabel,
} from '../utils/vehicles';
import {
  ConfirmDeletePayload,
  ConfirmDeleteSheet,
} from './ConfirmDeleteSheet';
import { VehicleStatusBadge } from './VehicleStatusBadge';

interface VehicleDocumentsPanelProps {
  vehicles: Vehicle[];
  selectedVehicleId: string;
  documents: VehicleDocument[];
  showForm: boolean;
  onToggleForm: (open: boolean) => void;
  onAddDocument: (
    payload: Omit<VehicleDocument, 'id' | 'createdAt'>
  ) => void;
  onUpdateDocument: (
    docId: string,
    patch: Partial<Omit<VehicleDocument, 'id'>>
  ) => void;
  onDeleteDocument: (docId: string) => void;
}

export function VehicleDocumentsPanel({
  vehicles,
  selectedVehicleId,
  documents,
  showForm,
  onToggleForm,
  onAddDocument,
  onUpdateDocument,
  onDeleteDocument,
}: VehicleDocumentsPanelProps) {
  const todayISO = getTodayISO();

  const [docType, setDocType] = useState<VehicleDocumentType>('IPVA');
  const [formVehicleId, setFormVehicleId] = useState<string>(
    selectedVehicleId !== 'all' ? selectedVehicleId : vehicles[0]?.id ?? ''
  );
  const [holderOrLabel, setHolderOrLabel] = useState('');
  const [dueDate, setDueDate] = useState(todayISO);
  const [amountInput, setAmountInput] = useState('');
  const [paid, setPaid] = useState(false);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    payload: ConfirmDeletePayload;
  } | null>(null);

  useEffect(() => {
    if (selectedVehicleId !== 'all') {
      setFormVehicleId(selectedVehicleId);
    } else if (
      formVehicleId &&
      formVehicleId !== 'driver' &&
      !vehicles.some((v) => v.id === formVehicleId) &&
      vehicles[0]
    ) {
      setFormVehicleId(vehicles[0].id);
    }
  }, [selectedVehicleId, vehicles, formVehicleId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!dueDate) {
      setFormError('Informe a data de vencimento.');
      return;
    }

    const parsedAmount = amountInput.trim()
      ? Number(amountInput.replace(',', '.'))
      : null;
    if (
      parsedAmount !== null &&
      (!Number.isFinite(parsedAmount) || parsedAmount < 0)
    ) {
      setFormError('Informe um valor válido.');
      return;
    }

    const isDriverOnly = formVehicleId === 'driver' || !formVehicleId;
    const chosenVehicle = isDriverOnly
      ? null
      : vehicles.find((v) => v.id === formVehicleId) ?? null;

    onAddDocument({
      docType,
      vehicleId: chosenVehicle ? chosenVehicle.id : null,
      vehicleName: chosenVehicle ? chosenVehicle.name : undefined,
      holderOrLabel: holderOrLabel.trim() || undefined,
      dueDate,
      amount:
        parsedAmount !== null ? Math.round(parsedAmount * 100) / 100 : null,
      paid,
      paidDate: paid ? todayISO : null,
      notes: notes.trim() || undefined,
    });

    setHolderOrLabel('');
    setAmountInput('');
    setPaid(false);
    setNotes('');
    onToggleForm(false);
  };

  const evaluatedDocuments = useMemo(() => {
    const scoped =
      selectedVehicleId === 'all'
        ? documents
        : documents.filter((d) => {
            if (!d.vehicleId) return d.docType === 'CNH';
            return resolveVehicleKey(d, vehicles) === selectedVehicleId;
          });

    return scoped
      .map((doc) => ({
        doc,
        evaluation: evaluateDocumentStatus(doc, todayISO),
      }))
      .sort((a, b) => {
        const order = { critical: 0, warning: 1, ok: 2 };
        if (order[a.evaluation.status] !== order[b.evaluation.status]) {
          return order[a.evaluation.status] - order[b.evaluation.status];
        }
        return a.doc.dueDate.localeCompare(b.doc.dueDate);
      });
  }, [documents, selectedVehicleId, vehicles, todayISO]);

  const summary = useMemo(() => {
    let overdue = 0;
    let under30Days = 0;
    let ok = 0;

    for (const row of evaluatedDocuments) {
      if (row.evaluation.status === 'critical') overdue += 1;
      else if (row.evaluation.status === 'warning') under30Days += 1;
      else ok += 1;
    }

    return { overdue, under30Days, ok };
  }, [evaluatedDocuments]);

  const activeVehicleLabel =
    selectedVehicleId === 'all'
      ? 'Todos os veículos e motoristas'
      : vehicles.find((v) => v.id === selectedVehicleId)?.name ?? 'Veículo';

  return (
    <div className="space-y-5">
      {/* Status KPI Strip */}
      <section
        aria-label="Resumo de documentos e obrigações"
        className="grid grid-cols-3 gap-2.5 sm:gap-3"
      >
        <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold text-[#DC2626] truncate">
              Vencidos
            </span>
            <AlertCircle
              className="w-4 h-4 text-[#EF4444] shrink-0"
              aria-hidden="true"
            />
          </div>
          <span className="block text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {summary.overdue}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5 truncate">
            atenção imediata
          </span>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold text-amber-700 truncate">
              &lt; 30 dias
            </span>
            <Clock
              className="w-4 h-4 text-[#F59E0B] shrink-0"
              aria-hidden="true"
            />
          </div>
          <span className="block text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {summary.under30Days}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5 truncate">
            próximos do prazo
          </span>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold text-[#059669] truncate">
              Em dia
            </span>
            <CheckCircle2
              className="w-4 h-4 text-[#10B981] shrink-0"
              aria-hidden="true"
            />
          </div>
          <span className="block text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {summary.ok}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5 truncate">
            regulares / pagos
          </span>
        </div>
      </section>

      {/* Form: Novo Documento / Obrigação */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="p-4 sm:p-5 rounded-2xl bg-white border border-emerald-200 space-y-4"
        >
          <h3 className="text-sm font-bold text-slate-900">
            Cadastrar Vencimento Anual (IPVA, Licenciamento, Seguro ou CNH)
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="doc-type"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Obrigação / Documento
              </label>
              <select
                id="doc-type"
                value={docType}
                onChange={(e) => {
                  const next = e.target.value as VehicleDocumentType;
                  setDocType(next);
                  if (next === 'CNH') {
                    setFormVehicleId('driver');
                  } else if (formVehicleId === 'driver' && vehicles[0]) {
                    setFormVehicleId(vehicles[0].id);
                  }
                }}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              >
                {VEHICLE_DOCUMENT_TYPES.map((dt) => (
                  <option key={dt} value={dt}>
                    {dt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="doc-vehicle"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Veículo / Motorista
              </label>
              <select
                id="doc-vehicle"
                value={formVehicleId}
                onChange={(e) => setFormVehicleId(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              >
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {v.plate ? ` (${v.plate})` : ''}
                  </option>
                ))}
                <option value="driver">Motorista / Geral (CNH)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="doc-due-date"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Data de vencimento
              </label>
              <input
                id="doc-due-date"
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="doc-label"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {docType === 'CNH'
                  ? 'Nome do motorista'
                  : 'Descrição / Seguradora (opc.)'}
              </label>
              <input
                id="doc-label"
                type="text"
                value={holderOrLabel}
                onChange={(e) => setHolderOrLabel(e.target.value)}
                placeholder={
                  docType === 'CNH'
                    ? 'Ex.: César / Ana'
                    : 'Ex.: Porto Seguro / Cota única'
                }
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>

            <div>
              <label
                htmlFor="doc-amount"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Valor (R$ - opcional)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                  R$
                </span>
                <input
                  id="doc-amount"
                  type="number"
                  step="0.01"
                  min="0"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0,00"
                  className="w-full min-h-[44px] pl-8 pr-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="doc-notes"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Observação (opc.)
              </label>
              <input
                id="doc-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex.: Apólice 1234 / Detran RS"
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/80 cursor-pointer">
            <input
              type="checkbox"
              checked={paid}
              onChange={(e) => setPaid(e.target.checked)}
              className="w-4 h-4 accent-[#059669] rounded shrink-0"
            />
            <span className="text-xs text-slate-800">
              <strong>Marcar como já pago / renovado</strong> (se houver valor informado, contabiliza automaticamente em Finanças)
            </span>
          </label>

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
              <span>Salvar Documento</span>
            </button>
          </div>
        </form>
      )}

      {/* Documents List */}
      <section className="rounded-2xl bg-white border border-slate-200/80 overflow-hidden">
        <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-slate-500 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 truncate">
              Documentos e Vencimentos · {activeVehicleLabel}
            </h3>
          </div>
          {!showForm && (
            <button
              type="button"
              onClick={() => onToggleForm(true)}
              className="min-h-[34px] px-3 rounded-lg bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-emerald-700 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Cadastrar</span>
            </button>
          )}
        </div>

        {evaluatedDocuments.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900">
              Nenhum documento ou vencimento cadastrado
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Cadastre IPVA, Licenciamento, Seguro e CNH para receber alertas automáticos quando faltar menos de 30 dias para o vencimento.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {evaluatedDocuments.map(({ doc, evaluation }) => {
              const targetLabel = doc.vehicleId
                ? resolveVehicleLabel(doc, vehicles)
                : doc.holderOrLabel?.trim() || 'Motorista';

              return (
                <li
                  key={doc.id}
                  className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {doc.docType}
                      </span>
                      <VehicleStatusBadge
                        status={evaluation.status}
                        label={doc.paid ? 'Pago / Em dia' : evaluation.badgeLabel}
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700">
                        {targetLabel}
                      </span>
                      {doc.vehicleId && doc.holderOrLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{doc.holderOrLabel}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <CalendarClock className="w-3 h-3 text-slate-400" />
                        <span>Venc. {formatFullDateBR(doc.dueDate)}</span>
                      </span>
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
                      {doc.notes && (
                        <>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="text-slate-600">{doc.notes}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                    {doc.amount != null && doc.amount > 0 && (
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900 mr-1">
                        {formatCurrencyBR(doc.amount)}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDocument(doc.id, {
                          paid: !doc.paid,
                          paidDate: !doc.paid ? todayISO : null,
                        })
                      }
                      className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                        doc.paid
                          ? 'bg-emerald-50 border-emerald-200 text-[#059669] hover:bg-emerald-100'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {doc.paid ? 'Pago' : 'Marcar pago'}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          id: doc.id,
                          payload: {
                            itemName: `${doc.docType} · ${targetLabel}`,
                            details: `Vencimento ${formatFullDateBR(
                              doc.dueDate
                            )}${
                              doc.amount && doc.amount > 0
                                ? ` · ${formatCurrencyBR(doc.amount)}`
                                : ''
                            }`,
                          },
                        })
                      }
                      aria-label={`Excluir ${doc.docType} de ${targetLabel}`}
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
            onDeleteDocument(deleteTarget.id);
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
}
