import {
  CasualExpense,
  ExtraShoppingItem,
  FuelRecord,
  MaintenanceType,
  StockStatus,
  Vehicle,
  VehicleDocument,
  VehicleMaintenance,
} from '../types';
import { canonicalizeCategory, normalizeCategoryKey } from './categories';
import { diffDaysISO, formatDateISO, formatShortDateBR, getTodayISO, parseLocalDate } from './dates';

export function addMonthsISO(isoDate: string, months: number): string {
  const date = parseLocalDate(isoDate);
  date.setMonth(date.getMonth() + months);
  return formatDateISO(date);
}

export function resolveVehicleKey(
  entry: { vehicleId?: string | null; vehicleName?: string | null },
  vehicles: Vehicle[]
): string {
  if (entry.vehicleId) {
    const found = vehicles.find((v) => v.id === entry.vehicleId);
    if (found) return found.id;
    return entry.vehicleId;
  }
  if (entry.vehicleName && entry.vehicleName.trim()) {
    const target = entry.vehicleName.trim().toLowerCase();
    const byName = vehicles.find((v) => v.name.trim().toLowerCase() === target);
    if (byName) return byName.id;
    return `name:${target}`;
  }
  return 'unassigned';
}

export function resolveVehicleLabel(
  entry: { vehicleId?: string | null; vehicleName?: string | null },
  vehicles: Vehicle[],
  fallback = 'Veículo não informado'
): string {
  if (entry.vehicleId) {
    const found = vehicles.find((v) => v.id === entry.vehicleId);
    if (found) return found.name;
  }
  if (entry.vehicleName && entry.vehicleName.trim()) {
    return entry.vehicleName.trim();
  }
  return fallback;
}

function normalizeMatchToken(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchVehicleFromHints(
  vehicles: Vehicle[],
  hints: {
    plate?: string | null;
    model?: string | null;
  }
): Vehicle | null {
  if (!vehicles.length) return null;

  const cleanPlate = (hints.plate || '')
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase()
    .trim();
  if (cleanPlate.length >= 6) {
    const byPlate = vehicles.find((v) => {
      const vp = (v.plate || '')
        .replace(/[^a-z0-9]/gi, '')
        .toUpperCase()
        .trim();
      return vp.length >= 6 && (vp === cleanPlate || vp.includes(cleanPlate) || cleanPlate.includes(vp));
    });
    if (byPlate) return byPlate;
  }

  const cleanModel = normalizeMatchToken(hints.model || '');
  if (cleanModel) {
    const modelTokens = cleanModel.split(' ').filter((t) => t.length >= 3);
    let bestMatch: Vehicle | null = null;
    let bestScore = 0;

    for (const v of vehicles) {
      const vNorm = normalizeMatchToken(v.name);
      if (!vNorm) continue;
      if (vNorm === cleanModel || vNorm.includes(cleanModel) || cleanModel.includes(vNorm)) {
        return v;
      }
      const vTokens = vNorm.split(' ').filter((t) => t.length >= 3);
      let hits = 0;
      for (const vt of vTokens) {
        if (modelTokens.some((mt) => mt === vt || mt.includes(vt) || vt.includes(mt))) {
          hits++;
        }
      }
      if (hits > bestScore) {
        bestScore = hits;
        bestMatch = v;
      }
    }

    if (bestMatch && bestScore >= 1) {
      return bestMatch;
    }
  }

  return null;
}

export function getLatestVehicleOdometer(
  vehicleId: string,
  vehicles: Vehicle[],
  fuelRecords: FuelRecord[],
  maintenances: VehicleMaintenance[]
): number {
  const veh = vehicles.find((v) => v.id === vehicleId);
  let maxKm = veh?.odometerKm && veh.odometerKm > 0 ? veh.odometerKm : 0;

  for (const r of fuelRecords) {
    if (resolveVehicleKey(r, vehicles) === vehicleId && r.odometerKm > maxKm) {
      maxKm = r.odometerKm;
    }
  }

  for (const m of maintenances) {
    if (resolveVehicleKey(m, vehicles) === vehicleId && m.odometerKm > maxKm) {
      maxKm = m.odometerKm;
    }
  }

  return maxKm;
}

export function getAllVehicleOdometersMap(
  vehicles: Vehicle[],
  fuelRecords: FuelRecord[],
  maintenances: VehicleMaintenance[]
): Map<string, number> {
  const map = new Map<string, number>();
  for (const v of vehicles) {
    map.set(
      v.id,
      getLatestVehicleOdometer(v.id, vehicles, fuelRecords, maintenances)
    );
  }
  return map;
}

export interface VehicleStatusEvaluation {
  status: StockStatus;
  badgeLabel: 'Em dia' | 'Próximo' | 'Vencido';
  detailLabel: string;
}

export const MAINTENANCE_WARNING_KM = 1000;
export const MAINTENANCE_WARNING_DAYS = 30;
export const DOCUMENT_WARNING_DAYS = 30;

export function evaluateMaintenanceStatus(
  maintenance: VehicleMaintenance,
  currentVehicleOdometerKm: number,
  todayISO = getTodayISO()
): VehicleStatusEvaluation {
  const hasDueKm =
    maintenance.nextDueKm != null &&
    Number.isFinite(maintenance.nextDueKm) &&
    maintenance.nextDueKm > 0;
  const hasDueDate = Boolean(
    maintenance.nextDueDate && /^\d{4}-\d{2}-\d{2}$/.test(maintenance.nextDueDate)
  );

  let kmStatus: StockStatus = 'ok';
  let kmDetail = '';

  if (hasDueKm) {
    const targetKm = maintenance.nextDueKm as number;
    if (currentVehicleOdometerKm > 0) {
      const remainingKm = targetKm - currentVehicleOdometerKm;
      if (remainingKm <= 0) {
        kmStatus = 'critical';
        kmDetail =
          remainingKm === 0
            ? `Atingiu ${targetKm.toLocaleString('pt-BR')} km`
            : `Passou ${Math.abs(remainingKm).toLocaleString('pt-BR')} km`;
      } else if (remainingKm <= MAINTENANCE_WARNING_KM) {
        kmStatus = 'warning';
        kmDetail = `Faltam ${remainingKm.toLocaleString('pt-BR')} km`;
      } else {
        kmDetail = `Faltam ${remainingKm.toLocaleString('pt-BR')} km`;
      }
    } else {
      kmDetail = `Próx. em ${targetKm.toLocaleString('pt-BR')} km`;
    }
  }

  let dateStatus: StockStatus = 'ok';
  let dateDetail = '';

  if (hasDueDate) {
    const targetDate = maintenance.nextDueDate as string;
    const daysLeft = diffDaysISO(targetDate, todayISO);
    if (daysLeft <= 0) {
      dateStatus = 'critical';
      dateDetail =
        daysLeft === 0
          ? 'Vence hoje'
          : `Venceu há ${Math.abs(daysLeft)}d`;
    } else if (daysLeft <= MAINTENANCE_WARNING_DAYS) {
      dateStatus = 'warning';
      dateDetail = `Vence em ${daysLeft}d (${formatShortDateBR(targetDate)})`;
    } else {
      dateDetail = `Prev. ${formatShortDateBR(targetDate)}`;
    }
  }

  const finalStatus: StockStatus =
    kmStatus === 'critical' || dateStatus === 'critical'
      ? 'critical'
      : kmStatus === 'warning' || dateStatus === 'warning'
      ? 'warning'
      : 'ok';

  const badgeLabel =
    finalStatus === 'critical'
      ? 'Vencido'
      : finalStatus === 'warning'
      ? 'Próximo'
      : 'Em dia';

  const parts = [kmDetail, dateDetail].filter(Boolean);
  const detailLabel =
    parts.length > 0 ? parts.join(' · ') : 'Sem previsão cadastrada';

  return {
    status: finalStatus,
    badgeLabel,
    detailLabel,
  };
}

export function evaluateDocumentStatus(
  doc: VehicleDocument,
  todayISO = getTodayISO()
): VehicleStatusEvaluation {
  if (doc.paid) {
    return {
      status: 'ok',
      badgeLabel: 'Em dia',
      detailLabel: doc.paidDate
        ? `Pago em ${formatShortDateBR(doc.paidDate)}`
        : `Pago (${formatShortDateBR(doc.dueDate)})`,
    };
  }

  const daysLeft = diffDaysISO(doc.dueDate, todayISO);
  if (daysLeft <= 0) {
    return {
      status: 'critical',
      badgeLabel: 'Vencido',
      detailLabel:
        daysLeft === 0
          ? 'Vence hoje'
          : `Venceu há ${Math.abs(daysLeft)} ${
              Math.abs(daysLeft) === 1 ? 'dia' : 'dias'
            }`,
    };
  }

  if (daysLeft <= DOCUMENT_WARNING_DAYS) {
    return {
      status: 'warning',
      badgeLabel: 'Próximo',
      detailLabel:
        daysLeft === 1
          ? 'Vence amanhã'
          : `Faltam ${daysLeft} dias (${formatShortDateBR(doc.dueDate)})`,
    };
  }

  return {
    status: 'ok',
    badgeLabel: 'Em dia',
    detailLabel: `Vence em ${daysLeft}d (${formatShortDateBR(doc.dueDate)})`,
  };
}

export interface UrgentVehicleAlertItem {
  key: string;
  kind: 'maintenance' | 'document';
  status: 'critical' | 'warning';
  label: string;
  detail: string;
}

export function collectUrgentVehicleAlerts(params: {
  vehicles: Vehicle[];
  fuelRecords: FuelRecord[];
  maintenances: VehicleMaintenance[];
  documents: VehicleDocument[];
  todayISO?: string;
}): UrgentVehicleAlertItem[] {
  const todayISO = params.todayISO || getTodayISO();
  const odoMap = getAllVehicleOdometersMap(
    params.vehicles,
    params.fuelRecords,
    params.maintenances
  );

  const alerts: UrgentVehicleAlertItem[] = [];

  for (const m of params.maintenances) {
    const vehKey = resolveVehicleKey(m, params.vehicles);
    const currentOdo = odoMap.get(vehKey) ?? 0;
    const evaluation = evaluateMaintenanceStatus(m, currentOdo, todayISO);
    if (evaluation.status === 'critical' || evaluation.status === 'warning') {
      const vehLabel = resolveVehicleLabel(m, params.vehicles, '');
      alerts.push({
        key: `maint:${m.id}:${evaluation.status}`,
        kind: 'maintenance',
        status: evaluation.status,
        label: vehLabel ? `${m.type} (${vehLabel})` : m.type,
        detail: evaluation.detailLabel,
      });
    }
  }

  for (const d of params.documents) {
    const evaluation = evaluateDocumentStatus(d, todayISO);
    if (evaluation.status === 'critical' || evaluation.status === 'warning') {
      const vehLabel = d.vehicleId
        ? resolveVehicleLabel(d, params.vehicles, '')
        : d.holderOrLabel?.trim() || '';
      alerts.push({
        key: `doc:${d.id}:${evaluation.status}`,
        kind: 'document',
        status: evaluation.status,
        label: vehLabel ? `${d.docType} (${vehLabel})` : d.docType,
        detail: evaluation.detailLabel,
      });
    }
  }

  return alerts.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'critical' ? -1 : 1;
    return a.label.localeCompare(b.label, 'pt-BR');
  });
}

export function inferMaintenanceTypeFromText(text: string): MaintenanceType {
  const norm = normalizeMatchToken(text);
  if (
    /\b(oleo|lubrificante|5w30|0w30|5w40|10w40|15w40|filtro|filtros)\b/.test(
      norm
    )
  ) {
    return 'Troca de Óleo e Filtros';
  }
  if (/\b(alinhamento|balanceamento|cambagem|geometria)\b/.test(norm)) {
    return 'Alinhamento e Balanceamento';
  }
  if (/\b(pneu|pneus|rodizio|vulcanizacao)\b/.test(norm)) {
    return 'Pneus / Rodízio';
  }
  if (/\b(correia|dentada|radiador|arrefecimento|aditivo|bomba)\b/.test(norm)) {
    return 'Correia / Arrefecimento';
  }
  if (/\b(freio|freios|pastilha|pastilhas|disco de freio|lona)\b/.test(norm)) {
    return 'Freios';
  }
  if (/\b(bateria|moura|heliar|acumulador)\b/.test(norm)) {
    return 'Bateria';
  }
  if (
    /\b(revisao|diagnostico|scanner|inspecao|oficina|mecanica|mao de obra|peca|pecas)\b/.test(
      norm
    )
  ) {
    return 'Revisão Geral';
  }
  return 'Revisão Geral';
}

export function suggestNextMaintenanceDue(
  type: MaintenanceType,
  dateISO: string,
  odometerKm: number
): { nextDueKm: number | null; nextDueDate: string | null } {
  const safeDate =
    dateISO && /^\d{4}-\d{2}-\d{2}$/.test(dateISO) ? dateISO : getTodayISO();
  if (type === 'Troca de Óleo e Filtros' || type === 'Revisão Geral') {
    return {
      nextDueKm: odometerKm > 0 ? Math.round(odometerKm + 10000) : null,
      nextDueDate: addMonthsISO(safeDate, 12),
    };
  }
  if (type === 'Alinhamento e Balanceamento' || type === 'Pneus / Rodízio') {
    return {
      nextDueKm: odometerKm > 0 ? Math.round(odometerKm + 10000) : null,
      nextDueDate: addMonthsISO(safeDate, 6),
    };
  }
  return {
    nextDueKm: null,
    nextDueDate: null,
  };
}

const FUEL_EXCLUSION_REGEX =
  /\b(gasolina|etanol|alcool|diesel|gnv|combustivel|abastecimento)\b/;

const VEHICLE_MAINTENANCE_TEXT_REGEX =
  /\b(oleo|lubrificante|5w30|0w30|5w40|10w40|15w40|filtro|revisao|alinhamento|balanceamento|cambagem|geometria|freio|freios|pastilha|bateria|pneu|pneus|rodizio|correia|arrefecimento|oficina|mecanica|auto center|autocenter|auto pecas|autopecas|concessionaria|mao de obra)\b/;

export interface FinanceMaintenanceCandidate {
  groupKey: string;
  date: string;
  establishment: string;
  itemsSummary: string;
  totalAmount: number;
  expenseIds: string[];
  suggestedType: MaintenanceType;
  suggestedVehicleId: string | null;
}

export function findUnlinkedFinanceMaintenances(params: {
  casualExpenses: CasualExpense[];
  extraItems: ExtraShoppingItem[];
  maintenances: VehicleMaintenance[];
  vehicles: Vehicle[];
  availableCategories?: string[];
}): FinanceMaintenanceCandidate[] {
  const {
    casualExpenses,
    extraItems,
    maintenances,
    vehicles,
    availableCategories = [],
  } = params;

  const isMaintenanceCandidateLine = (
    name: string,
    category: string,
    establishment: string
  ): boolean => {
    const normCat = normalizeCategoryKey(
      canonicalizeCategory(category, availableCategories)
    );
    const normName = normalizeMatchToken(name);
    const normEst = normalizeMatchToken(establishment);
    const combined = `${normName} ${normEst}`.trim();

    if (normCat.includes('combustivel') || FUEL_EXCLUSION_REGEX.test(normName)) {
      return false;
    }

    if (
      normCat.includes('veiculo') ||
      normCat.includes('manutencao') ||
      normCat.includes('oficina') ||
      normCat.includes('revisao')
    ) {
      return true;
    }

    return VEHICLE_MAINTENANCE_TEXT_REGEX.test(combined);
  };

  interface RawFinanceLine {
    id: string;
    name: string;
    establishment: string;
    date: string;
    amount: number;
  }

  const rawLines: RawFinanceLine[] = [];

  for (const ce of casualExpenses) {
    const qty = ce.quantity > 0 ? ce.quantity : 1;
    const total =
      ce.totalPrice > 0
        ? ce.totalPrice
        : Math.round(qty * ce.unitPrice * 100) / 100;
    if (total <= 0) continue;
    const est = ce.marketName?.trim() || 'Oficina / Compra avulsa';
    if (!isMaintenanceCandidateLine(ce.name, ce.category, est)) continue;
    rawLines.push({
      id: ce.id,
      name: ce.name.trim(),
      establishment: est,
      date: ce.date || getTodayISO(),
      amount: Math.round(total * 100) / 100,
    });
  }

  for (const ex of extraItems) {
    const qty = ex.quantity > 0 ? ex.quantity : 1;
    const unitP = ex.unitPrice != null && ex.unitPrice > 0 ? ex.unitPrice : 0;
    const total = Math.round(qty * unitP * 100) / 100;
    if (total <= 0) continue;
    const est = ex.marketName?.trim() || 'Oficina / Lista avulsa';
    if (!isMaintenanceCandidateLine(ex.name, ex.category, est)) continue;
    rawLines.push({
      id: ex.id,
      name: ex.name.trim(),
      establishment: est,
      date: ex.addedAt || getTodayISO(),
      amount: total,
    });
  }

  // Group by date + normalized establishment so multi-item workshop receipts map to 1 review card
  const grouped = new Map<
    string,
    {
      date: string;
      establishment: string;
      normEst: string;
      names: string[];
      totalAmount: number;
      expenseIds: string[];
    }
  >();

  for (const line of rawLines) {
    const normEst = normalizeMatchToken(line.establishment) || 'oficina';
    const key = `${line.date}::${normEst}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.names.push(line.name);
      existing.totalAmount =
        Math.round((existing.totalAmount + line.amount) * 100) / 100;
      existing.expenseIds.push(line.id);
    } else {
      grouped.set(key, {
        date: line.date,
        establishment: line.establishment,
        normEst,
        names: [line.name],
        totalAmount: line.amount,
        expenseIds: [line.id],
      });
    }
  }

  const linkedExpenseIds = new Set<string>();
  for (const m of maintenances) {
    if (Array.isArray(m.sourceExpenseIds)) {
      for (const id of m.sourceExpenseIds) {
        linkedExpenseIds.add(id);
      }
    }
  }

  const candidates: FinanceMaintenanceCandidate[] = [];

  for (const [groupKey, g] of grouped.entries()) {
    if (g.expenseIds.some((id) => linkedExpenseIds.has(id))) {
      continue;
    }

    const alreadyMatchedHeuristically = maintenances.some((m) => {
      if (m.date !== g.date) return false;
      const mEst = normalizeMatchToken(m.workshop || '');
      const sameWorkshop =
        mEst.length > 0 &&
        (mEst === g.normEst || mEst.includes(g.normEst) || g.normEst.includes(mEst));
      const closeAmount =
        m.amount > 0 && Math.abs(m.amount - g.totalAmount) <= 1.5;
      if (sameWorkshop && closeAmount) return true;
      if (closeAmount && g.totalAmount > 0) return true;
      if (sameWorkshop && m.notes) {
        const normNotes = normalizeMatchToken(m.notes);
        if (g.names.some((n) => normNotes.includes(normalizeMatchToken(n)))) {
          return true;
        }
      }
      return false;
    });

    if (alreadyMatchedHeuristically) {
      continue;
    }

    const combinedText = `${g.establishment} ${g.names.join(' ')}`;
    const matchedVeh = matchVehicleFromHints(vehicles, {
      plate: combinedText,
      model: combinedText,
    });

    candidates.push({
      groupKey,
      date: g.date,
      establishment: g.establishment,
      itemsSummary: g.names.join(' · ').slice(0, 220),
      totalAmount: g.totalAmount,
      expenseIds: g.expenseIds,
      suggestedType: inferMaintenanceTypeFromText(combinedText),
      suggestedVehicleId: matchedVeh?.id ?? null,
    });
  }

  return candidates.sort((a, b) => b.date.localeCompare(a.date));
}
