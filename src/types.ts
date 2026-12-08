export const CATEGORIES = [
  'Mercearia',
  'Hortifruti',
  'Açougue e Frios',
  'Padaria',
  'Bebidas',
  'Limpeza',
  'Higiene',
  'Saúde/Farmácia',
  'Combustível',
  'Veículos / Manutenção',
  'Outros',
] as const;

export type Category = string;

export const UNITS = ['un', 'kg', 'g', 'L', 'ml', 'pct'] as const;

export type Unit = (typeof UNITS)[number];

export type StockStatus = 'critical' | 'warning' | 'ok';

export type HistoryEventType = 'purchase' | 'finished';

export interface HistoryRecord {
  id: string;
  date: string; // YYYY-MM-DD
  quantity: number;
  type: HistoryEventType;
}

export interface PantryItem {
  id: string;
  name: string;
  category: Category;
  currentQuantity: number;
  lastPurchaseQuantity: number;
  unit: Unit;
  lastPurchaseDate: string; // YYYY-MM-DD
  history: HistoryRecord[];
  warningMarginDays: number; // default 3
  initialEstimatedDays: number; // default 15
  manuallyOutOfStock: boolean;
  referencePrice?: number | null;
  lastPaidPrice?: number | null;
}

export interface PriceRecord {
  id: string;
  itemId: string;
  marketName: string;
  unitPrice: number;
  quantity: number;
  date: string; // YYYY-MM-DD
  addedBy?: string;
}

export interface IgnoredItem {
  id: string;
  name: string;
  normalizedName: string;
  category: Category;
  unit: Unit;
  ignoredAt: string; // YYYY-MM-DD
}

export interface CasualExpense {
  id: string;
  name: string;
  category: Category;
  marketName: string;
  quantity: number;
  unit: Unit;
  unitPrice: number;
  totalPrice: number;
  date: string; // YYYY-MM-DD
  addedBy?: string;
}

export interface ExtraShoppingItem {
  id: string;
  name: string;
  category: Category;
  quantity: number;
  unit: Unit;
  checked: boolean;
  addedAt: string; // YYYY-MM-DD
  unitPrice?: number | null;
  marketName?: string;
  addedBy?: string;
}

export interface ItemForecast {
  status: StockStatus;
  daysRemaining: number;
  expectedCycleDays: number;
  averageIntervalDays: number | null;
  dailyConsumption: number;
  estimatedEndDate: string; // YYYY-MM-DD
  progressPercent: number;
  daysSinceLastPurchase: number;
  purchaseCount: number;
  isEstimatedFromSingleRecord: boolean;
}

export const FUEL_TYPES = [
  'Gasolina Comum',
  'Gasolina Aditivada',
  'Etanol',
  'Diesel',
] as const;

export type FuelType = (typeof FUEL_TYPES)[number];

export interface Vehicle {
  id: string;
  name: string;
  plate?: string;
  year?: string;
  odometerKm?: number;
}

export interface FuelRecord {
  id: string;
  date: string; // YYYY-MM-DD
  stationName: string;
  fuelType: FuelType;
  pricePerLiter: number;
  liters: number;
  totalAmount: number;
  odometerKm: number;
  vehicleId?: string;
  vehicleName?: string;
  createdAt?: string;
}

export const MAINTENANCE_TYPES = [
  'Troca de Óleo e Filtros',
  'Alinhamento e Balanceamento',
  'Pneus / Rodízio',
  'Freios',
  'Bateria',
  'Correia / Arrefecimento',
  'Revisão Geral',
  'Outro',
] as const;

export type MaintenanceType = (typeof MAINTENANCE_TYPES)[number];

export interface VehicleMaintenance {
  id: string;
  vehicleId: string;
  vehicleName?: string;
  type: MaintenanceType;
  date: string; // YYYY-MM-DD
  odometerKm: number;
  nextDueKm?: number | null;
  nextDueDate?: string | null; // YYYY-MM-DD
  notes?: string;
  workshop?: string;
  amount: number;
  skipFinanceTotal?: boolean;
  sourceExpenseIds?: string[];
  createdAt?: string;
}

export const VEHICLE_DOCUMENT_TYPES = [
  'IPVA',
  'Licenciamento',
  'Seguro',
  'CNH',
] as const;

export type VehicleDocumentType = (typeof VEHICLE_DOCUMENT_TYPES)[number];

export interface VehicleDocument {
  id: string;
  vehicleId?: string | null;
  vehicleName?: string;
  docType: VehicleDocumentType;
  holderOrLabel?: string;
  dueDate: string; // YYYY-MM-DD
  amount?: number | null;
  paid?: boolean;
  paidDate?: string | null;
  notes?: string;
  createdAt?: string;
}

export type FuelReferencePrices = Partial<Record<FuelType, number>>;

export type AppTab =
  | 'painel'
  | 'compras'
  | 'despensa'
  | 'combustivel'
  | 'metricas';

export interface HouseholdSyncState {
  inviteCode: string | null;
  householdId: string | null;
  accessPin?: string | null;
  memberName: string;
  lastUpdatedBy: string | null;
  lastUpdatedAt: string | null;
}

export interface LinkedHousehold {
  id: string;
  invite_code: string;
  label: string;
}

export interface HouseholdMember {
  id: string;
  name: string;
  joinedAt?: string | null;
  lastSeenAt?: string | null;
  role?: string | null;
  source?: 'members' | 'profiles';
}

export interface AdminHouseholdSummary {
  id: string;
  inviteCode: string;
  lastUpdatedAt: string | null;
  lastUpdatedBy: string | null;
  createdAt: string | null;
  itemsCount: number;
  purchaseHistoryCount: number;
  members: HouseholdMember[];
}

export interface ImportedReceiptEntry {
  key: string; // 44-digit accessKey (preferred) or normalized URL
  accessKey?: string | null;
  normalizedUrl?: string | null;
  marketName: string;
  date: string; // YYYY-MM-DD
  totalAmount: number;
  importedAt: string; // ISO timestamp
  importedBy?: string;
  priceRecordIds?: string[];
  casualExpenseIds?: string[];
  fuelRecordIds?: string[];
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  items: PantryItem[];
  extraItems: ExtraShoppingItem[];
  priceRecords?: PriceRecord[];
  ignoredItems?: IgnoredItem[];
  casualExpenses?: CasualExpense[];
  fuelRecords?: FuelRecord[];
  fuelReferencePrices?: FuelReferencePrices;
  vehicles?: Vehicle[];
  vehicleMaintenances?: VehicleMaintenance[];
  vehicleDocuments?: VehicleDocument[];
  categories?: string[];
  importedReceiptKeys?: ImportedReceiptEntry[];
}

export type NfceTriageAction = 'restock' | 'casual' | 'add_routine' | 'ignore';

export interface NfceDraftItem {
  id: string;
  rawName: string;
  code?: string | null;
  matchedItemId: string | null;
  autoIgnored: boolean;
  triageAction: NfceTriageAction;
  category: Category;
  quantity: number;
  unit: Unit;
  unitPrice: number;
  lineKind?: 'product' | 'fee' | 'discount' | 'adjustment';
}

export interface NfceReceiptDraft {
  marketName: string;
  date: string;
  accessKey?: string | null;
  sourceUrl?: string | null;
  subtotalAmount?: number | null;
  deliveryFee?: number | null;
  serviceFee?: number | null;
  otherFees?: number | null;
  discountAmount?: number | null;
  totalAmount?: number | null;
  reconciliationNote?: string | null;
  sourceNote?: string;
  technicalError?: string | null;
  vehicleId?: string;
  vehicleName?: string;
  odometerKm?: number | null;
  isVehicleService?: boolean;
  detectedVehiclePlate?: string | null;
  detectedVehicleModel?: string | null;
  detectedOdometerKm?: number | null;
  createVehicleMaintenanceRecord?: boolean;
  items: NfceDraftItem[];
}
