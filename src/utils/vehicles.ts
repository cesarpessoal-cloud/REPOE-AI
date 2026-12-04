import {
  FuelRecord,
  StockStatus,
  Vehicle,
  VehicleDocument,
  VehicleMaintenance,
} from '../types';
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
  badgeLabel: 'Em dia' | 'Próximo do vencimento' | 'Vencido';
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
      ? 'Próximo do vencimento'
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

  if (daysLeft < DOCUMENT_WARNING_DAYS) {
    return {
      status: 'warning',
      badgeLabel: 'Próximo do vencimento',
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
