import { useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertTriangle,
  Barcode,
  Calculator,
  Calendar,
  Camera,
  Car,
  Check,
  ExternalLink,
  FileText,
  Fuel,
  Gauge,
  ImagePlus,
  Link2,
  Loader2,
  Pencil,
  Plus,
  QrCode,
  ReceiptText,
  RefreshCw,
  Trash2,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import {
  CasualExpense,
  ExtraShoppingItem,
  FUEL_TYPES,
  FuelRecord,
  FuelReferencePrices,
  FuelType,
  ImportedReceiptEntry,
  Vehicle,
  VehicleDocument,
  VehicleMaintenance,
} from '../types';
import { formatQuantityBR, formatShortDateBR, getTodayISO } from '../utils/dates';
import { formatCurrencyBR } from '../utils/pricing';
import {
  extractNfceAccessKey,
  findDuplicateReceipt,
  inferFuelTypeFromName,
  parseNfcePhotoWithGemini,
  parseNfceUrlWithFallback,
  sanitizeAiErrorMessage,
} from '../utils/nfce';
import {
  classifyCameraError,
  cleanupHtml5QrcodeInstance,
  isLiveCameraSupported,
  startHtml5QrcodeWithFallback,
} from '../utils/cameraScanner';
import {
  evaluateDocumentStatus,
  evaluateMaintenanceStatus,
  getAllVehicleOdometersMap,
  matchVehicleFromHints,
  resolveVehicleKey,
} from '../utils/vehicles';
import { BottomSheet } from '../components/BottomSheet';
import {
  ConfirmDeletePayload,
  ConfirmDeleteSheet,
} from '../components/ConfirmDeleteSheet';
import { PriceComparisonTag } from '../components/PriceComparisonTag';
import { VehicleDocumentsPanel } from '../components/VehicleDocumentsPanel';
import { VehicleMaintenancePanel } from '../components/VehicleMaintenancePanel';

type VehiclesSubTab = 'abastecimentos' | 'manutencao' | 'documentos';

interface FuelViewProps {
  fuelRecords: FuelRecord[];
  fuelReferencePrices: FuelReferencePrices;
  vehicles: Vehicle[];
  vehicleMaintenances?: VehicleMaintenance[];
  vehicleDocuments?: VehicleDocument[];
  casualExpenses?: CasualExpense[];
  extraItems?: ExtraShoppingItem[];
  availableCategories?: string[];
  importedReceiptKeys?: ImportedReceiptEntry[];
  onAddFuelRecord: (
    record: Omit<FuelRecord, 'id' | 'createdAt'>,
    receiptIdentity?: {
      accessKey?: string | null;
      sourceUrl?: string | null;
    } | null
  ) => void;
  onUpdateFuelRecordOdometer?: (recordId: string, odometerKm: number) => void;
  onDeleteFuelRecord: (recordId: string) => void;
  onUpdateFuelReferencePrice: (fuelType: FuelType, price: number | null) => void;
  onSaveVehicles: (vehicles: Vehicle[]) => void;
  onAddVehicleMaintenance?: (
    payload: Omit<VehicleMaintenance, 'id' | 'createdAt'>
  ) => void;
  onDeleteVehicleMaintenance?: (maintenanceId: string) => void;
  onAddVehicleDocument?: (
    payload: Omit<VehicleDocument, 'id' | 'createdAt'>
  ) => void;
  onUpdateVehicleDocument?: (
    docId: string,
    patch: Partial<Omit<VehicleDocument, 'id'>>
  ) => void;
  onDeleteVehicleDocument?: (docId: string) => void;
  onViewExistingReceipt?: (entry: ImportedReceiptEntry) => void;
}

interface ComputedFuelStats {
  kmDriven: number | null;
  kmPerLiter: number | null;
  costPerKm: number | null;
}

const TANK_SIZE_LITERS = 45;

export function FuelView({
  fuelRecords,
  fuelReferencePrices,
  vehicles,
  vehicleMaintenances = [],
  vehicleDocuments = [],
  casualExpenses = [],
  extraItems = [],
  availableCategories = [],
  importedReceiptKeys = [],
  onAddFuelRecord,
  onUpdateFuelRecordOdometer,
  onDeleteFuelRecord,
  onUpdateFuelReferencePrice,
  onSaveVehicles,
  onAddVehicleMaintenance,
  onDeleteVehicleMaintenance,
  onAddVehicleDocument,
  onUpdateVehicleDocument,
  onDeleteVehicleDocument,
  onViewExistingReceipt,
}: FuelViewProps) {
  const todayISO = getTodayISO();
  const currentMonthKey = todayISO.slice(0, 7);

  // Selected vehicle filter ('all' or vehicle.id) and internal sub-tab
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('all');
  const [activeSubTab, setActiveSubTab] =
    useState<VehiclesSubTab>('abastecimentos');
  const [showMaintenanceForm, setShowMaintenanceForm] = useState(false);
  const [showDocumentForm, setShowDocumentForm] = useState(false);

  useEffect(() => {
    if (
      selectedVehicleId !== 'all' &&
      !vehicles.some((v) => v.id === selectedVehicleId)
    ) {
      setSelectedVehicleId('all');
    }
  }, [selectedVehicleId, vehicles]);

  const vehicleOdometers = useMemo(
    () =>
      getAllVehicleOdometersMap(vehicles, fuelRecords, vehicleMaintenances),
    [vehicles, fuelRecords, vehicleMaintenances]
  );

  const selectedVehicle =
    selectedVehicleId === 'all'
      ? null
      : vehicles.find((v) => v.id === selectedVehicleId) ?? null;

  const selectedVehicleOdometer = selectedVehicle
    ? vehicleOdometers.get(selectedVehicle.id) ?? 0
    : 0;

  const maintenanceAlertCount = useMemo(() => {
    const scoped =
      selectedVehicleId === 'all'
        ? vehicleMaintenances
        : vehicleMaintenances.filter(
            (m) => resolveVehicleKey(m, vehicles) === selectedVehicleId
          );
    let count = 0;
    for (const m of scoped) {
      const odo =
        vehicleOdometers.get(resolveVehicleKey(m, vehicles)) ?? m.odometerKm;
      const ev = evaluateMaintenanceStatus(m, odo, todayISO);
      if (ev.status === 'critical' || ev.status === 'warning') count += 1;
    }
    return count;
  }, [
    vehicleMaintenances,
    selectedVehicleId,
    vehicles,
    vehicleOdometers,
    todayISO,
  ]);

  const documentAlertCount = useMemo(() => {
    const scoped =
      selectedVehicleId === 'all'
        ? vehicleDocuments
        : vehicleDocuments.filter((d) => {
            if (!d.vehicleId) return d.docType === 'CNH';
            return resolveVehicleKey(d, vehicles) === selectedVehicleId;
          });
    let count = 0;
    for (const d of scoped) {
      const ev = evaluateDocumentStatus(d, todayISO);
      if (ev.status === 'critical' || ev.status === 'warning') count += 1;
    }
    return count;
  }, [vehicleDocuments, selectedVehicleId, vehicles, todayISO]);

  const getRecordVehicleKey = (rec: FuelRecord): string => {
    if (rec.vehicleId) {
      const found = vehicles.find((v) => v.id === rec.vehicleId);
      if (found) return found.id;
      return rec.vehicleId;
    }
    if (rec.vehicleName) {
      const byName = vehicles.find(
        (v) => v.name.trim().toLowerCase() === rec.vehicleName?.trim().toLowerCase()
      );
      if (byName) return byName.id;
      return `name:${rec.vehicleName.trim().toLowerCase()}`;
    }
    return 'unassigned';
  };

  const getRecordVehicleLabel = (rec: FuelRecord): string => {
    if (rec.vehicleId) {
      const found = vehicles.find((v) => v.id === rec.vehicleId);
      if (found) return found.name;
    }
    if (rec.vehicleName && rec.vehicleName.trim()) {
      return rec.vehicleName.trim();
    }
    return 'Veículo não informado';
  };

  const latestGas = useMemo(
    () =>
      [...fuelRecords]
        .sort((a, b) => b.date.localeCompare(a.date))
        .find(
          (r) =>
            r.fuelType === 'Gasolina Comum' || r.fuelType === 'Gasolina Aditivada'
        )?.pricePerLiter ??
      fuelReferencePrices['Gasolina Comum'] ??
      5.89,
    [fuelRecords, fuelReferencePrices]
  );

  const latestEthanol = useMemo(
    () =>
      [...fuelRecords]
        .sort((a, b) => b.date.localeCompare(a.date))
        .find((r) => r.fuelType === 'Etanol')?.pricePerLiter ??
      fuelReferencePrices.Etanol ??
      3.79,
    [fuelRecords, fuelReferencePrices]
  );

  // 1. Calculadora Álcool vs Gasolina
  const [calcEthanolInput, setCalcEthanolInput] = useState<string>(
    latestEthanol.toFixed(2)
  );
  const [calcGasInput, setCalcGasInput] = useState<string>(latestGas.toFixed(2));

  const ethNum = Number(calcEthanolInput.replace(',', '.')) || 0;
  const gasNum = Number(calcGasInput.replace(',', '.')) || 0;
  const ratioPercent =
    ethNum > 0 && gasNum > 0 ? (ethNum / gasNum) * 100 : null;
  const ethanolWins = ratioPercent !== null ? ratioPercent <= 70 : false;

  // Economia para um tanque de 45L considerando equivalência energética (70%)
  const tankGasCost = gasNum > 0 ? TANK_SIZE_LITERS * gasNum : 0;
  const tankEthEquivalentCost =
    ethNum > 0 ? (TANK_SIZE_LITERS / 0.7) * ethNum : 0;
  const tankEquivalentSavings =
    ratioPercent !== null
      ? Math.round(Math.abs(tankGasCost - tankEthEquivalentCost) * 100) / 100
      : 0;
  const tankDirectPumpDiff =
    ratioPercent !== null
      ? Math.round(Math.abs(gasNum - ethNum) * TANK_SIZE_LITERS * 100) / 100
      : 0;

  // 2. Formulário de Abastecimento + Veículo selecionado
  const [showForm, setShowForm] = useState(false);
  const [formVehicleId, setFormVehicleId] = useState<string>(
    vehicles[0]?.id ?? ''
  );
  const [formDate, setFormDate] = useState(todayISO);
  const [stationName, setStationName] = useState('');
  const [fuelType, setFuelType] = useState<FuelType>('Gasolina Comum');
  const [pricePerLiterInput, setPricePerLiterInput] = useState(
    latestGas.toFixed(2)
  );
  const [litersInput, setLitersInput] = useState('');
  const [totalAmountInput, setTotalAmountInput] = useState('');
  const [odometerInput, setOdometerInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedVehicleId !== 'all') {
      setFormVehicleId(selectedVehicleId);
    } else if (!vehicles.some((v) => v.id === formVehicleId)) {
      setFormVehicleId(vehicles[0]?.id ?? '');
    }
  }, [selectedVehicleId, vehicles, formVehicleId]);

  const highestOdometerForFormVehicle =
    vehicleOdometers.get(formVehicleId) ?? 0;

  // Reference price inline editing
  const [editingRefType, setEditingRefType] = useState<FuelType | null>(null);
  const [editingRefValue, setEditingRefValue] = useState('');

  // Inline odometer edit for records without odometer (e.g. from NFC-e)
  const [editingOdometerId, setEditingOdometerId] = useState<string | null>(null);
  const [editingOdometerValue, setEditingOdometerValue] = useState('');

  // Confirm delete state (fuel record or vehicle)
  const [deleteTarget, setDeleteTarget] = useState<{
    kind?: 'fuel' | 'vehicle';
    id: string;
    payload: ConfirmDeletePayload;
  } | null>(null);

  // Quick "+ Novo Carro" / inline edit vehicle form state
  const [showNewVehicleForm, setShowNewVehicleForm] = useState<boolean>(
    () => vehicles.length === 0
  );
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [quickVehName, setQuickVehName] = useState('');
  const [quickVehPlate, setQuickVehPlate] = useState('');
  const [quickVehYear, setQuickVehYear] = useState('');
  const [quickVehOdo, setQuickVehOdo] = useState('');

  useEffect(() => {
    if (vehicles.length === 0) {
      setShowNewVehicleForm(true);
      setEditingVehicleId(null);
    }
  }, [vehicles.length]);

  // Manage Vehicles modal state
  const [vehiclesModalOpen, setVehiclesModalOpen] = useState(false);
  const [vehicleDrafts, setVehicleDrafts] = useState<Vehicle[]>(vehicles);
  const [newVehicleName, setNewVehicleName] = useState('');
  const [newVehiclePlate, setNewVehiclePlate] = useState('');
  const [newVehicleYear, setNewVehicleYear] = useState('');
  const [newVehicleOdo, setNewVehicleOdo] = useState('');

  useEffect(() => {
    if (vehiclesModalOpen) {
      setVehicleDrafts(vehicles.map((v) => ({ ...v })));
      setNewVehicleName('');
      setNewVehiclePlate('');
      setNewVehicleYear('');
      setNewVehicleOdo('');
    }
  }, [vehiclesModalOpen, vehicles]);

  // Fuel NFC-e reader modal
  const [fuelScannerOpen, setFuelScannerOpen] = useState(false);
  const [scanMode, setScanMode] = useState<'camera' | 'url' | 'photo'>('url');
  const [scanUrlInput, setScanUrlInput] = useState('');
  const [isScanningUrl, setIsScanningUrl] = useState(false);
  const [isScanningPhoto, setIsScanningPhoto] = useState(false);
  const [scanStatusMsg, setScanStatusMsg] = useState<string | null>(null);
  const [duplicateFuelEntry, setDuplicateFuelEntry] =
    useState<ImportedReceiptEntry | null>(null);
  const [pendingFuelReceiptIdentity, setPendingFuelReceiptIdentity] = useState<{
    accessKey?: string | null;
    sourceUrl?: string | null;
  } | null>(null);
  const [fuelCameraStatus, setFuelCameraStatus] = useState<
    'idle' | 'starting' | 'active' | 'error'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [fuelCameraErrorReason, setFuelCameraErrorReason] = useState<
    string | null
  >(null);
  const [fuelPhotoRetryMessage, setFuelPhotoRetryMessage] = useState<string | null>(
    null
  );

  const qrScannerRef = useRef<Html5Qrcode | null>(null);
  const qrContainerRef = useRef<HTMLDivElement | null>(null);
  const fuelCameraEpochRef = useRef(0);
  const fuelPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const fuelGalleryInputRef = useRef<HTMLInputElement | null>(null);
  const fuelUrlAbortRef = useRef<AbortController | null>(null);
  const fuelUrlEpochRef = useRef(0);
  const fuelPhotoAbortRef = useRef<AbortController | null>(null);
  const fuelPhotoEpochRef = useRef(0);
  const qrReaderId = 'repoe-ai-fuel-qr-reader';

  const cancelFuelUrlRequest = () => {
    fuelUrlEpochRef.current += 1;
    if (fuelUrlAbortRef.current) {
      fuelUrlAbortRef.current.abort();
      fuelUrlAbortRef.current = null;
    }
    setIsScanningUrl(false);
  };

  const cancelFuelPhotoRequest = () => {
    fuelPhotoEpochRef.current += 1;
    if (fuelPhotoAbortRef.current) {
      fuelPhotoAbortRef.current.abort();
      fuelPhotoAbortRef.current = null;
    }
    setIsScanningPhoto(false);
    setFuelPhotoRetryMessage(null);
  };

  const stopFuelQrCamera = async () => {
    fuelCameraEpochRef.current += 1;
    const activeScanner = qrScannerRef.current;
    qrScannerRef.current = null;
    await cleanupHtml5QrcodeInstance(activeScanner);
  };

  useEffect(() => {
    return () => {
      fuelUrlEpochRef.current += 1;
      fuelPhotoEpochRef.current += 1;
      fuelUrlAbortRef.current?.abort();
      fuelPhotoAbortRef.current?.abort();
      void stopFuelQrCamera();
    };
  }, []);

  useEffect(() => {
    if (!fuelScannerOpen) {
      cancelFuelUrlRequest();
      cancelFuelPhotoRequest();
      void stopFuelQrCamera();
      setScanStatusMsg(null);
      setDuplicateFuelEntry(null);
      setFuelCameraStatus('idle');
      setCameraError(null);
      setFuelCameraErrorReason(null);
    }
  }, [fuelScannerOpen]);

  useEffect(() => {
    if (!fuelScannerOpen || scanMode !== 'camera') {
      void stopFuelQrCamera();
      setFuelCameraStatus('idle');
      setCameraError(null);
      setFuelCameraErrorReason(null);
    }
  }, [fuelScannerOpen, scanMode]);

  const handleStartFuelLiveCamera = async () => {
    if (!fuelScannerOpen || scanMode !== 'camera') return;

    const containerEl =
      qrContainerRef.current ?? document.getElementById(qrReaderId);
    if (
      !containerEl ||
      !containerEl.isConnected ||
      containerEl.clientWidth === 0
    ) {
      setFuelCameraStatus('error');
      setCameraError(
        'O container do leitor ao vivo ainda não está pronto na tela. Toque em "Tentar câmera novamente" ou use a câmera nativa.'
      );
      setFuelCameraErrorReason(
        !containerEl
          ? `Elemento #${qrReaderId} ausente no DOM`
          : !containerEl.isConnected
          ? `Elemento #${qrReaderId} desconectado do DOM`
          : `Container #${qrReaderId} com largura 0`
      );
      return;
    }

    if (qrScannerRef.current) {
      await stopFuelQrCamera();
    }

    const sessionEpoch = fuelCameraEpochRef.current + 1;
    fuelCameraEpochRef.current = sessionEpoch;
    const isStale = () => fuelCameraEpochRef.current !== sessionEpoch;

    setCameraError(null);
    setFuelCameraErrorReason(null);
    setFuelCameraStatus('starting');

    let hasDecoded = false;
    let scanner: Html5Qrcode | null = null;

    try {
      scanner = new Html5Qrcode(qrReaderId, {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.ITF,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.EAN_13,
        ],
        useBarCodeDetectorIfSupported: true,
        verbose: false,
      });
      qrScannerRef.current = scanner;

      await startHtml5QrcodeWithFallback({
        scanner,
        containerId: qrReaderId,
        config: {
          fps: 12,
          qrbox: (viewfinderWidth, viewfinderHeight) => ({
            width: Math.min(Math.round(viewfinderWidth * 0.88), 340),
            height: Math.min(Math.round(viewfinderHeight * 0.56), 200),
          }),
        },
        isCancelled: isStale,
        onSuccess: async (decoded) => {
          if (isStale() || hasDecoded) return;
          hasDecoded = true;
          await stopFuelQrCamera();
          setFuelCameraStatus('idle');
          setScanUrlInput(decoded);
          await handleConsultFuelNfce(decoded);
        },
        onError: () => {},
      });

      if (isStale()) {
        await cleanupHtml5QrcodeInstance(scanner);
        if (qrScannerRef.current === scanner) {
          qrScannerRef.current = null;
        }
        return;
      }

      setFuelCameraStatus('active');
    } catch (err) {
      if (scanner) {
        await cleanupHtml5QrcodeInstance(scanner);
        if (qrScannerRef.current === scanner) {
          qrScannerRef.current = null;
        }
      }
      if (!isStale()) {
        const classified = classifyCameraError(err);
        setFuelCameraStatus('error');
        setCameraError(classified.message);
        setFuelCameraErrorReason(classified.reason);
      }
    }
  };

  const handleOpenFuelNativeCameraFromScanner = () => {
    fuelPhotoInputRef.current?.click();
    void stopFuelQrCamera();
    setFuelCameraStatus('idle');
    setCameraError(null);
    setFuelCameraErrorReason(null);
    setScanMode('photo');
  };

  const applyExtractedReceiptToForm = (parsed: {
    marketName: string;
    date: string;
    accessKey?: string | null;
    sourceUrl?: string | null;
    totalAmount?: number | null;
    odometerKm?: number | null;
    detectedOdometerKm?: number | null;
    detectedVehiclePlate?: string | null;
    detectedVehicleModel?: string | null;
    items: Array<{
      rawName: string;
      quantity: number;
      unitPrice: number;
    }>;
    sourceNote?: string;
  }) => {
    // Find the fuel line item (typically unit L or fuel keywords, or largest total)
    const fuelLine =
      parsed.items.find((it) =>
        /(gasolina|etanol|alcool|diesel|combust|aditiv)/i.test(it.rawName)
      ) || parsed.items[0];

    setShowForm(true);
    setPendingFuelReceiptIdentity(
      parsed.accessKey || parsed.sourceUrl
        ? {
            accessKey: parsed.accessKey ?? null,
            sourceUrl: parsed.sourceUrl ?? null,
          }
        : null
    );
    const matchedVeh = matchVehicleFromHints(vehicles, {
      plate: parsed.detectedVehiclePlate,
      model: parsed.detectedVehicleModel,
    });
    if (matchedVeh) {
      setFormVehicleId(matchedVeh.id);
    }
    const detectedOdo = parsed.detectedOdometerKm ?? parsed.odometerKm;
    if (detectedOdo && detectedOdo > 0) {
      setOdometerInput(String(Math.round(detectedOdo)));
    }
    if (parsed.marketName) {
      setStationName(parsed.marketName);
    }
    if (parsed.date) {
      setFormDate(parsed.date);
    }

    if (fuelLine) {
      setFuelType(inferFuelTypeFromName(fuelLine.rawName));
      const qty = fuelLine.quantity > 0 ? fuelLine.quantity : 0;
      const unitP = fuelLine.unitPrice > 0 ? fuelLine.unitPrice : 0;
      const tot =
        parsed.totalAmount && parsed.totalAmount > 0
          ? parsed.totalAmount
          : qty > 0 && unitP > 0
          ? Math.round(qty * unitP * 100) / 100
          : 0;

      if (unitP > 0) setPricePerLiterInput(unitP.toFixed(2));
      if (qty > 0) setLitersInput(qty.toFixed(2));
      if (tot > 0) setTotalAmountInput(tot.toFixed(2));
      setFuelScannerOpen(false);
      setScanStatusMsg(null);
      setDuplicateFuelEntry(null);
      return true;
    }

    if (parsed.totalAmount && parsed.totalAmount > 0) {
      setTotalAmountInput(parsed.totalAmount.toFixed(2));
    }

    setScanStatusMsg(
      parsed.sourceNote ||
        'Não foi possível extrair os itens automaticamente. Tente "Foto / PDF (IA)" ou preencha os campos manualmente.'
    );
    return false;
  };

  const handleConsultFuelNfce = async (rawInput: string) => {
    const trimmed = rawInput.replace(/[\r\n\t]+/g, ' ').trim();
    if (!trimmed) return;
    setScanStatusMsg(null);
    setDuplicateFuelEntry(null);

    const dup = findDuplicateReceipt(
      { rawInput: trimmed },
      importedReceiptKeys
    );
    if (dup) {
      setDuplicateFuelEntry(dup);
      return;
    }

    cancelFuelUrlRequest();
    const epoch = fuelUrlEpochRef.current + 1;
    fuelUrlEpochRef.current = epoch;
    const controller = new AbortController();
    fuelUrlAbortRef.current = controller;
    setIsScanningUrl(true);

    try {
      const draft = await parseNfceUrlWithFallback(trimmed, [], [], [], {
        signal: controller.signal,
      });

      if (fuelUrlEpochRef.current !== epoch || draft.aborted) {
        return;
      }

      const dupAfterParse = findDuplicateReceipt(
        {
          rawInput: trimmed,
          accessKey: draft.accessKey,
          sourceUrl: draft.sourceUrl,
        },
        importedReceiptKeys
      );
      if (dupAfterParse) {
        setDuplicateFuelEntry(dupAfterParse);
        return;
      }

      if (draft.items.length > 0) {
        applyExtractedReceiptToForm(draft);
      } else {
        if (draft.marketName && draft.marketName !== 'Estabelecimento') {
          setStationName(draft.marketName);
        }
        if (draft.date) setFormDate(draft.date);
        setScanStatusMsg(
          draft.sourceNote ||
            'Não foi possível ler os itens automaticamente do portal estadual. Tente Foto / PDF (IA) ou preencha manualmente.'
        );
      }
    } catch (err) {
      if (fuelUrlEpochRef.current !== epoch) {
        return;
      }
      setScanStatusMsg(
        sanitizeAiErrorMessage(err instanceof Error ? err.message : String(err))
      );
    } finally {
      if (fuelUrlAbortRef.current === controller) {
        fuelUrlAbortRef.current = null;
      }
      if (fuelUrlEpochRef.current === epoch) {
        setIsScanningUrl(false);
      }
    }
  };

  const handleFuelPhotoSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isSupported =
      file.type.startsWith('image/') ||
      file.type === 'application/pdf' ||
      /\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(file.name);
    if (!isSupported) {
      setScanStatusMsg(
        'Formato não suportado. Envie uma imagem (JPG, PNG, WEBP, HEIC) ou PDF da nota.'
      );
      return;
    }

    await stopFuelQrCamera();
    cancelFuelPhotoRequest();
    const epoch = fuelPhotoEpochRef.current + 1;
    fuelPhotoEpochRef.current = epoch;
    const controller = new AbortController();
    fuelPhotoAbortRef.current = controller;

    setIsScanningPhoto(true);
    setFuelPhotoRetryMessage(null);
    setScanStatusMsg(null);
    setDuplicateFuelEntry(null);

    try {
      const { draft, error, aborted } = await parseNfcePhotoWithGemini(
        file,
        [],
        [],
        [],
        {
          signal: controller.signal,
          onRetryStatus: (status) => {
            if (fuelPhotoEpochRef.current === epoch) {
              setFuelPhotoRetryMessage(status.message);
            }
          },
        }
      );

      if (fuelPhotoEpochRef.current !== epoch || aborted) {
        return;
      }

      const effectiveAccessKey =
        draft.accessKey || extractNfceAccessKey(scanUrlInput);

      const dupAfterAi = findDuplicateReceipt(
        {
          accessKey: effectiveAccessKey,
          sourceUrl: draft.sourceUrl,
        },
        importedReceiptKeys
      );
      if (dupAfterAi) {
        setDuplicateFuelEntry(dupAfterAi);
        return;
      }

      if (draft.items.length > 0) {
        applyExtractedReceiptToForm({
          ...draft,
          accessKey: effectiveAccessKey,
        });
      } else {
        setScanStatusMsg(
          sanitizeAiErrorMessage(
            error ||
              draft.sourceNote ||
              'Não foi possível ler o cupom ou PDF. Tente uma imagem mais nítida ou preencha manualmente.'
          )
        );
      }
    } catch (err) {
      if (fuelPhotoEpochRef.current !== epoch) {
        return;
      }
      setScanStatusMsg(
        sanitizeAiErrorMessage(err instanceof Error ? err.message : String(err))
      );
    } finally {
      if (fuelPhotoAbortRef.current === controller) {
        fuelPhotoAbortRef.current = null;
      }
      if (fuelPhotoEpochRef.current === epoch) {
        setIsScanningPhoto(false);
        setFuelPhotoRetryMessage(null);
      }
    }
  };

  const handlePriceOrLitersChange = (
    nextPriceStr: string,
    nextLitersStr: string,
    changedField: 'price' | 'liters'
  ) => {
    if (changedField === 'price') setPricePerLiterInput(nextPriceStr);
    if (changedField === 'liters') setLitersInput(nextLitersStr);

    const p = Number(nextPriceStr.replace(',', '.')) || 0;
    const l = Number(nextLitersStr.replace(',', '.')) || 0;
    const t = Number(totalAmountInput.replace(',', '.')) || 0;

    if (p > 0 && l > 0) {
      setTotalAmountInput((Math.round(p * l * 100) / 100).toFixed(2));
    } else if (changedField === 'price' && p > 0 && t > 0) {
      setLitersInput((Math.round((t / p) * 100) / 100).toFixed(2));
    }
  };

  const handleTotalChange = (nextTotalStr: string) => {
    setTotalAmountInput(nextTotalStr);
    const p = Number(pricePerLiterInput.replace(',', '.')) || 0;
    const t = Number(nextTotalStr.replace(',', '.')) || 0;
    if (p > 0 && t > 0) {
      setLitersInput((Math.round((t / p) * 100) / 100).toFixed(2));
    }
  };

  const handleSubmitFuel = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanStation = stationName.trim();
    const price = Number(pricePerLiterInput.replace(',', '.'));
    let liters = Number(litersInput.replace(',', '.'));
    let total = Number(totalAmountInput.replace(',', '.'));
    const odometer = odometerInput.trim()
      ? Number(odometerInput.replace(',', '.'))
      : 0;

    if (!cleanStation) {
      setFormError('Informe o nome do posto.');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setFormError('Informe um valor por litro válido.');
      return;
    }
    if ((!Number.isFinite(liters) || liters <= 0) && Number.isFinite(total) && total > 0) {
      liters = Math.round((total / price) * 100) / 100;
    }
    if ((!Number.isFinite(total) || total <= 0) && Number.isFinite(liters) && liters > 0) {
      total = Math.round(liters * price * 100) / 100;
    }
    if (!Number.isFinite(liters) || liters <= 0 || !Number.isFinite(total) || total <= 0) {
      setFormError('Informe a quantidade em litros ou o valor total pago.');
      return;
    }
    if (!Number.isFinite(odometer) || odometer < 0) {
      setFormError('Informe o odômetro (km) válido.');
      return;
    }

    const chosenVehicle =
      vehicles.find((v) => v.id === formVehicleId) ?? vehicles[0];

    onAddFuelRecord(
      {
        date: formDate || todayISO,
        stationName: cleanStation,
        fuelType,
        pricePerLiter: Math.round(price * 1000) / 1000,
        liters: Math.round(liters * 100) / 100,
        totalAmount: Math.round(total * 100) / 100,
        odometerKm: Math.round(odometer),
        vehicleId: chosenVehicle?.id,
        vehicleName: chosenVehicle?.name,
      },
      pendingFuelReceiptIdentity
    );

    setStationName('');
    setLitersInput('');
    setTotalAmountInput('');
    setOdometerInput('');
    setPendingFuelReceiptIdentity(null);
    setShowForm(false);
  };

  // 3. Cálculo consecutivo de consumo (km/L) e custo por km agrupado ESTRITAMENTE por veículo
  const statsByIdAllVehicles = useMemo(() => {
    const grouped = new Map<string, FuelRecord[]>();
    for (const rec of fuelRecords) {
      const key = getRecordVehicleKey(rec);
      const list = grouped.get(key) || [];
      list.push(rec);
      grouped.set(key, list);
    }

    const statsMap = new Map<string, ComputedFuelStats>();
    for (const [, list] of grouped.entries()) {
      const withOdometer = list
        .filter((r) => r.odometerKm > 0)
        .sort((a, b) => {
          if (a.odometerKm !== b.odometerKm) return a.odometerKm - b.odometerKm;
          return a.date.localeCompare(b.date);
        });

      for (let i = 0; i < withOdometer.length; i++) {
        const curr = withOdometer[i];
        if (i === 0) {
          statsMap.set(curr.id, {
            kmDriven: null,
            kmPerLiter: null,
            costPerKm: null,
          });
          continue;
        }
        const prev = withOdometer[i - 1];
        const kmDriven = curr.odometerKm - prev.odometerKm;
        if (kmDriven > 0 && curr.liters > 0) {
          const kmPerLiter = Math.round((kmDriven / curr.liters) * 100) / 100;
          const costPerKm = Math.round((curr.totalAmount / kmDriven) * 100) / 100;
          statsMap.set(curr.id, { kmDriven, kmPerLiter, costPerKm });
        } else {
          statsMap.set(curr.id, {
            kmDriven: null,
            kmPerLiter: null,
            costPerKm: null,
          });
        }
      }
    }

    return statsMap;
  }, [fuelRecords, vehicles]);

  const filteredRecords = useMemo(() => {
    if (selectedVehicleId === 'all') return fuelRecords;
    return fuelRecords.filter(
      (r) => getRecordVehicleKey(r) === selectedVehicleId
    );
  }, [fuelRecords, selectedVehicleId, vehicles]);

  const {
    orderedNewestFirst,
    avgKmPerLiter,
    avgCostPerKm,
    totalKmMonitored,
    totalSpent,
    currentMonthSpent,
    currentMonthCount,
  } = useMemo(() => {
    let sumKm = 0;
    let sumLitersForAvg = 0;
    let sumCostForAvg = 0;
    let monthSpent = 0;
    let monthCount = 0;

    for (const rec of filteredRecords) {
      if (rec.date.startsWith(`${currentMonthKey}-`)) {
        monthSpent += rec.totalAmount;
        monthCount += 1;
      }
      const st = statsByIdAllVehicles.get(rec.id);
      if (st?.kmDriven != null && st.kmDriven > 0 && rec.liters > 0) {
        sumKm += st.kmDriven;
        sumLitersForAvg += rec.liters;
        sumCostForAvg += rec.totalAmount;
      }
    }

    const desc = [...filteredRecords].sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      return b.odometerKm - a.odometerKm;
    });

    return {
      orderedNewestFirst: desc,
      avgKmPerLiter:
        sumKm > 0 && sumLitersForAvg > 0
          ? Math.round((sumKm / sumLitersForAvg) * 100) / 100
          : null,
      avgCostPerKm:
        sumKm > 0 && sumCostForAvg > 0
          ? Math.round((sumCostForAvg / sumKm) * 100) / 100
          : null,
      totalKmMonitored: sumKm,
      totalSpent:
        Math.round(
          filteredRecords.reduce((acc, r) => acc + r.totalAmount, 0) * 100
        ) / 100,
      currentMonthSpent: Math.round(monthSpent * 100) / 100,
      currentMonthCount: monthCount,
    };
  }, [filteredRecords, statsByIdAllVehicles, currentMonthKey]);

  const activeVehicleLabel =
    selectedVehicleId === 'all'
      ? 'Todos os veículos'
      : vehicles.find((v) => v.id === selectedVehicleId)?.name ?? 'Veículo';

  // Menor preço de referência efetivo por tipo (menor entre o cadastrado e o histórico, ou editado manualmente)
  const getEffectiveReferencePrice = (type: FuelType): number | null => {
    const manualRef = fuelReferencePrices[type];
    if (manualRef != null && manualRef > 0) return manualRef;
    const typePrices = fuelRecords
      .filter((r) => r.fuelType === type && r.pricePerLiter > 0)
      .map((r) => r.pricePerLiter);
    return typePrices.length > 0 ? Math.min(...typePrices) : null;
  };

  const latestRecord = orderedNewestFirst[0] ?? null;
  const latestRefPrice = latestRecord
    ? getEffectiveReferencePrice(latestRecord.fuelType)
    : null;

  const formRefPrice = getEffectiveReferencePrice(fuelType);
  const parsedFormPrice = Number(pricePerLiterInput.replace(',', '.')) || 0;

  const openCreateQuickVehicle = () => {
    setEditingVehicleId(null);
    setQuickVehName('');
    setQuickVehPlate('');
    setQuickVehYear('');
    setQuickVehOdo('');
    setShowNewVehicleForm(true);
  };

  const openEditQuickVehicle = (veh: Vehicle) => {
    const knownOdo =
      veh.odometerKm != null && veh.odometerKm > 0
        ? veh.odometerKm
        : vehicleOdometers.get(veh.id) ?? 0;
    setEditingVehicleId(veh.id);
    setQuickVehName(veh.name);
    setQuickVehPlate(veh.plate || '');
    setQuickVehYear(veh.year || '');
    setQuickVehOdo(knownOdo > 0 ? String(knownOdo) : '');
    setShowNewVehicleForm(true);
  };

  const handleSubmitQuickVehicle = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = quickVehName.trim();
    if (!cleanName) return;

    const cleanPlate = quickVehPlate.trim().toUpperCase();
    const cleanYear = quickVehYear.trim();
    const parsedOdo = Number(quickVehOdo.replace(',', '.'));
    const cleanOdo =
      Number.isFinite(parsedOdo) && parsedOdo > 0
        ? Math.round(parsedOdo)
        : undefined;

    if (editingVehicleId) {
      const updatedList = vehicles.map((v) =>
        v.id === editingVehicleId
          ? {
              ...v,
              name: cleanName,
              plate: cleanPlate || undefined,
              year: cleanYear || undefined,
              odometerKm: cleanOdo,
            }
          : v
      );
      onSaveVehicles(updatedList);
      setEditingVehicleId(null);
      setShowNewVehicleForm(false);
    } else {
      const created: Vehicle = {
        id: `veh-${Date.now().toString(36)}`,
        name: cleanName,
        plate: cleanPlate || undefined,
        year: cleanYear || undefined,
        odometerKm: cleanOdo,
      };
      const updatedList = [...vehicles, created];
      onSaveVehicles(updatedList);
      setSelectedVehicleId(created.id);
      setShowNewVehicleForm(false);
    }

    setQuickVehName('');
    setQuickVehPlate('');
    setQuickVehYear('');
    setQuickVehOdo('');
  };

  const handleAddDraftVehicle = () => {
    const cleanName = newVehicleName.trim();
    if (!cleanName) return;
    const parsedOdo = Number(newVehicleOdo.replace(',', '.'));
    const newVeh: Vehicle = {
      id: `veh-${Date.now().toString(36)}`,
      name: cleanName,
      plate: newVehiclePlate.trim().toUpperCase() || undefined,
      year: newVehicleYear.trim() || undefined,
      odometerKm:
        Number.isFinite(parsedOdo) && parsedOdo > 0
          ? Math.round(parsedOdo)
          : undefined,
    };
    setVehicleDrafts((prev) => [...prev, newVeh]);
    setNewVehicleName('');
    setNewVehiclePlate('');
    setNewVehicleYear('');
    setNewVehicleOdo('');
  };

  const handleConfirmSaveVehicles = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = vehicleDrafts
      .map((v) => ({
        ...v,
        name: v.name.trim(),
        plate: v.plate?.trim().toUpperCase() || undefined,
        year: v.year?.trim() || undefined,
        odometerKm:
          v.odometerKm != null && v.odometerKm > 0
            ? Math.round(v.odometerKm)
            : undefined,
      }))
      .filter((v) => v.name.length > 0);

    const pendingName = newVehicleName.trim();
    if (pendingName) {
      const parsedOdo = Number(newVehicleOdo.replace(',', '.'));
      cleaned.push({
        id: `veh-${Date.now().toString(36)}`,
        name: pendingName,
        plate: newVehiclePlate.trim().toUpperCase() || undefined,
        year: newVehicleYear.trim() || undefined,
        odometerKm:
          Number.isFinite(parsedOdo) && parsedOdo > 0
            ? Math.round(parsedOdo)
            : undefined,
      });
    }

    onSaveVehicles(cleaned);
    setVehiclesModalOpen(false);
  };

  const renderQuickVehicleForm = (isEmptyState: boolean) => (
    <section
      aria-label={editingVehicleId ? 'Editar veículo' : 'Novo carro da casa'}
      className={`p-4 sm:p-5 rounded-2xl border-2 transition-all space-y-4 ${
        isEmptyState
          ? 'bg-emerald-50/40 border-[#10B981]'
          : 'bg-white border-emerald-200 shadow-xs'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#059669] text-white flex items-center justify-center shrink-0">
            <Car className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {editingVehicleId ? 'Editar Veículo' : '+ Novo Carro'}
            </h3>
            <p className="text-xs text-slate-500">
              {editingVehicleId
                ? 'Atualize os dados do carro selecionado'
                : 'Informe modelo, placa (opcional), ano e odômetro inicial'}
            </p>
          </div>
        </div>

        {!isEmptyState && (
          <button
            type="button"
            onClick={() => {
              setShowNewVehicleForm(false);
              setEditingVehicleId(null);
            }}
            aria-label="Fechar formulário de veículo"
            className="min-h-[36px] min-w-[36px] rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <form onSubmit={handleSubmitQuickVehicle} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-5">
            <label
              htmlFor="quick-veh-name"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Nome / Modelo *
            </label>
            <input
              id="quick-veh-name"
              type="text"
              required
              autoFocus={isEmptyState || showNewVehicleForm}
              value={quickVehName}
              onChange={(e) => setQuickVehName(e.target.value)}
              placeholder="Ex.: Honda Civic / Fiat Strada"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            />
          </div>

          <div className="sm:col-span-3">
            <label
              htmlFor="quick-veh-plate"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Placa (opcional)
            </label>
            <input
              id="quick-veh-plate"
              type="text"
              maxLength={10}
              value={quickVehPlate}
              onChange={(e) => setQuickVehPlate(e.target.value.toUpperCase())}
              placeholder="ABC-1D23"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="quick-veh-year"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Ano
            </label>
            <input
              id="quick-veh-year"
              type="text"
              maxLength={9}
              inputMode="numeric"
              value={quickVehYear}
              onChange={(e) => setQuickVehYear(e.target.value)}
              placeholder="2022"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="quick-veh-odo"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Odômetro inicial
            </label>
            <input
              id="quick-veh-odo"
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              value={quickVehOdo}
              onChange={(e) => setQuickVehOdo(e.target.value)}
              placeholder="45000"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {!isEmptyState && (
            <button
              type="button"
              onClick={() => {
                setShowNewVehicleForm(false);
                setEditingVehicleId(null);
              }}
              className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50"
            >
              Cancelar
            </button>
          )}
          <button
            type="submit"
            disabled={!quickVehName.trim()}
            className="min-h-[44px] px-5 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1.5 shadow-xs"
          >
            <Check className="w-4 h-4" />
            <span>
              {editingVehicleId ? 'Salvar Alterações' : 'Cadastrar Veículo'}
            </span>
          </button>
        </div>
      </form>
    </section>
  );

  return (
    <div className="space-y-5 min-w-0">
      {/* Header + Contextual Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-slate-900 tracking-tight truncate">
            Veículos
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {vehicles.length === 0
              ? 'Cadastre os veículos desta casa para acompanhar abastecimentos, revisões e alertas'
              : 'Abastecimentos, trocas de óleo, revisões, documentos e odômetro'}
          </p>
        </div>

        {vehicles.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            <button
              type="button"
              onClick={() => setVehiclesModalOpen(true)}
              className="min-h-[44px] max-w-full min-w-0 px-3 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs sm:text-sm font-semibold flex items-center gap-1.5 hover:bg-slate-50 transition-all"
            >
              <Car className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="truncate">Carros ({vehicles.length})</span>
            </button>

            {activeSubTab === 'abastecimentos' && (
              <>
                <button
                  type="button"
                  onClick={() => setFuelScannerOpen(true)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs sm:text-sm font-semibold flex items-center gap-1.5 hover:bg-slate-50 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-4 h-4 text-[#059669]" />
                  <span>Ler NFC-e do Posto</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowForm((prev) => !prev)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  <span>{showForm ? 'Fechar' : 'Abastecer'}</span>
                </button>
              </>
            )}

            {activeSubTab === 'manutencao' && (
              <button
                type="button"
                onClick={() => setShowMaintenanceForm((prev) => !prev)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>{showMaintenanceForm ? 'Fechar' : 'Nova Manutenção'}</span>
              </button>
            )}

            {activeSubTab === 'documentos' && (
              <button
                type="button"
                onClick={() => setShowDocumentForm((prev) => !prev)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>{showDocumentForm ? 'Fechar' : 'Novo Documento'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {vehicles.length === 0 ? (
        <div className="space-y-4">
          <div className="p-6 sm:p-8 rounded-2xl bg-white border border-slate-200/80 text-center space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-[#059669] flex items-center justify-center mx-auto">
              <Car className="w-6 h-6" />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              Nenhum veículo cadastrado nesta casa
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
              Cadastre o primeiro carro usando o formulário abaixo para acompanhar consumo por km/L, trocas de óleo, revisões e vencimentos de documentos.
            </p>
          </div>

          {renderQuickVehicleForm(true)}
        </div>
      ) : (
        <>
          {/* Quick Vehicle Selector (Todos / dynamic vehicles + "+ Novo Carro") */}
          <div
            role="tablist"
            aria-label="Selecionar veículo"
            className="w-full max-w-full min-w-0 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedVehicleId === 'all'}
              onClick={() => setSelectedVehicleId('all')}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-1.5 ${
                selectedVehicleId === 'all'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>Todos</span>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  selectedVehicleId === 'all' ? 'text-emerald-300' : 'text-slate-400'
                }`}
              >
                ({vehicles.length})
              </span>
            </button>

            {vehicles.map((veh) => {
              const isSelected = selectedVehicleId === veh.id;

              return (
                <button
                  key={veh.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedVehicleId(veh.id)}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Car
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isSelected ? 'text-emerald-300' : 'text-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{veh.name}</span>
                  {veh.year && (
                    <span
                      className={`font-mono text-[10px] ${
                        isSelected ? 'text-emerald-300' : 'text-slate-400'
                      }`}
                    >
                      {veh.year}
                    </span>
                  )}
                  {veh.plate && (
                    <span
                      className={`font-mono text-[10px] ${
                        isSelected ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      · {veh.plate}
                    </span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={openCreateQuickVehicle}
              className="min-h-[40px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-1.5 border border-dashed border-emerald-400 bg-emerald-50/70 text-[#059669] hover:bg-emerald-100/70"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Novo Carro</span>
            </button>
          </div>

          {showNewVehicleForm && renderQuickVehicleForm(false)}

          {/* Latest Registered Odometer Strip */}
          <section
            aria-label="Odômetro registrado"
            className="p-3.5 sm:px-4 rounded-2xl bg-white border border-slate-200/80 flex flex-wrap items-center justify-between gap-3"
          >
            {selectedVehicle ? (
              <>
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
                    <Gauge className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-xs font-medium text-slate-500 truncate">
                      Último odômetro · {selectedVehicle.name}
                      {selectedVehicle.year ? ` (${selectedVehicle.year})` : ''}
                      {selectedVehicle.plate ? ` · ${selectedVehicle.plate}` : ''}
                    </span>
                    <span className="block text-lg font-extrabold font-mono tabular-nums text-slate-900">
                      {selectedVehicleOdometer > 0
                        ? `${selectedVehicleOdometer.toLocaleString('pt-BR')} km`
                        : 'Ainda não informado'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditQuickVehicle(selectedVehicle)}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Editar veículo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTarget({
                        kind: 'vehicle',
                        id: selectedVehicle.id,
                        payload: {
                          itemName: selectedVehicle.name,
                          details: [
                            selectedVehicle.year
                              ? `Ano ${selectedVehicle.year}`
                              : null,
                            selectedVehicle.plate
                              ? `Placa ${selectedVehicle.plate}`
                              : null,
                            selectedVehicleOdometer > 0
                              ? `${selectedVehicleOdometer.toLocaleString('pt-BR')} km`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Remover veículo desta casa',
                        },
                      })
                    }
                    className="min-h-[36px] px-3 rounded-xl border border-red-200 bg-red-50/70 text-xs font-semibold text-[#DC2626] hover:bg-red-100 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Excluir</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="w-full flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Gauge className="w-4 h-4 text-[#059669] shrink-0" />
                  <span className="text-xs font-semibold text-slate-700">
                    Odômetro atual:
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                  {vehicles.map((veh) => {
                    const odo = vehicleOdometers.get(veh.id) ?? 0;
                    return (
                      <button
                        key={veh.id}
                        type="button"
                        onClick={() => setSelectedVehicleId(veh.id)}
                        className="inline-flex items-center gap-1.5 text-slate-700 hover:text-[#059669]"
                      >
                        <span className="font-semibold">{veh.name}:</span>
                        <span className="font-mono font-bold tabular-nums text-slate-900">
                          {odo > 0 ? `${odo.toLocaleString('pt-BR')} km` : '—'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Internal Sub-Tabs (Abastecimentos / Óleo e Revisões / Documentos/Alertas) */}
          <div
            role="tablist"
            aria-label="Seções de veículos"
            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 min-w-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'abastecimentos'}
              onClick={() => setActiveSubTab('abastecimentos')}
              className={`min-h-[42px] min-w-0 px-1.5 sm:px-2.5 rounded-lg text-[11px] sm:text-sm font-semibold flex items-center justify-center gap-1 sm:gap-1.5 transition-all whitespace-nowrap ${
                activeSubTab === 'abastecimentos'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Fuel className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-[#059669]" />
              <span className="truncate">Abastecimentos</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'manutencao'}
              onClick={() => setActiveSubTab('manutencao')}
              className={`min-h-[42px] min-w-0 px-1.5 sm:px-2.5 rounded-lg text-[11px] sm:text-sm font-semibold flex items-center justify-center gap-1 sm:gap-1.5 transition-all whitespace-nowrap ${
                activeSubTab === 'manutencao'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wrench className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-slate-600" />
              <span className="truncate">Óleo e Revisões</span>
              {maintenanceAlertCount > 0 && (
                <span className="font-mono text-[10px] sm:text-[11px] font-bold tabular-nums text-[#DC2626] shrink-0">
                  ({maintenanceAlertCount})
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'documentos'}
              onClick={() => setActiveSubTab('documentos')}
              className={`min-h-[42px] min-w-0 px-1.5 sm:px-2.5 rounded-lg text-[11px] sm:text-sm font-semibold flex items-center justify-center gap-1 sm:gap-1.5 transition-all whitespace-nowrap ${
                activeSubTab === 'documentos'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-[#F59E0B]" />
              <span className="truncate">Documentos e Alertas</span>
              {documentAlertCount > 0 && (
                <span className="font-mono text-[10px] sm:text-[11px] font-bold tabular-nums text-[#DC2626] shrink-0">
                  ({documentAlertCount})
                </span>
              )}
            </button>
          </div>

      {activeSubTab === 'abastecimentos' && (
        <>
      {/* 1. Indicadores de Desempenho por Veículo */}
      <section
        aria-label="Indicadores de combustível"
        className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 min-w-0"
      >
        <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              Consumo médio
            </span>
            <Gauge className="w-4 h-4 text-[#059669]" aria-hidden="true" />
          </div>
          <span className="block text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {avgKmPerLiter !== null
              ? `${formatQuantityBR(avgKmPerLiter)} km/L`
              : '—'}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums truncate">
            {totalKmMonitored > 0
              ? `${totalKmMonitored.toLocaleString('pt-BR')} km · ${activeVehicleLabel}`
              : `2+ c/ odômetro (${activeVehicleLabel})`}
          </span>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 truncate">
              Gasto no mês
            </span>
            <Calendar className="w-4 h-4 text-[#059669] shrink-0" aria-hidden="true" />
          </div>
          <span className="block text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1 truncate">
            {formatCurrencyBR(currentMonthSpent)}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums truncate">
            {currentMonthCount}{' '}
            {currentMonthCount === 1 ? 'abastecimento' : 'abastecimentos'} ·{' '}
            {activeVehicleLabel}
          </span>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 truncate">
              Custo por km
            </span>
            <Wallet className="w-4 h-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
          </div>
          <span className="block text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1 truncate">
            {avgCostPerKm !== null
              ? `${formatCurrencyBR(avgCostPerKm)}/km`
              : '—'}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums truncate">
            Total: {formatCurrencyBR(totalSpent)}
          </span>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200/80 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500">
              Último preço pago
            </span>
            <Fuel className="w-4 h-4 text-slate-500" aria-hidden="true" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mt-1">
            <span className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900">
              {latestRecord
                ? `${formatCurrencyBR(latestRecord.pricePerLiter)}/L`
                : '—'}
            </span>
            {latestRecord && (
              <PriceComparisonTag
                currentPrice={latestRecord.pricePerLiter}
                referencePrice={latestRefPrice}
                compact
              />
            )}
          </div>
          <span className="block text-[11px] text-slate-500 mt-0.5 truncate">
            {latestRecord
              ? `${latestRecord.fuelType}${
                  latestRefPrice
                    ? ` · Ref: ${formatCurrencyBR(latestRefPrice)}/L`
                    : ''
                }`
              : 'Nenhum abastecimento salvo'}
          </span>
        </div>
      </section>

      {/* 2. Registro de Abastecimento (Form) */}
      {showForm && (
        <form
          onSubmit={handleSubmitFuel}
          className="p-4 sm:p-5 rounded-2xl bg-white border border-emerald-200 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Novo Registro de Abastecimento
            </h3>
            <button
              type="button"
              onClick={() => setFuelScannerOpen(true)}
              className="min-h-[36px] px-3 rounded-lg bg-emerald-50 border border-emerald-200 text-[#059669] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-100"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Preencher via NFC-e / Foto</span>
            </button>
          </div>

          {/* Seletor rápido de veículo */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-700">
              Qual veículo foi abastecido?
            </span>
            <div
              className="flex flex-wrap items-center gap-2"
              role="radiogroup"
              aria-label="Qual veículo foi abastecido?"
            >
              {vehicles.map((veh) => {
                const isSelected = formVehicleId === veh.id;
                return (
                  <button
                    key={veh.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setFormVehicleId(veh.id)}
                    className={`min-h-[42px] px-3.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                      isSelected
                        ? 'bg-[#059669] text-white border-[#059669] shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Car className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{veh.name}</span>
                    {veh.plate && (
                      <span
                        className={`font-mono text-[11px] ${
                          isSelected ? 'text-emerald-100' : 'text-slate-400'
                        }`}
                      >
                        ({veh.plate})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="fuel-date"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Data
              </label>
              <input
                id="fuel-date"
                type="date"
                max={getTodayISO()}
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                required
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>

            <div>
              <label
                htmlFor="fuel-station"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Nome do Posto
              </label>
              <input
                id="fuel-station"
                type="text"
                required
                placeholder="Ex.: Posto Shell Avenida"
                value={stationName}
                onChange={(e) => setStationName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>

            <div>
              <label
                htmlFor="fuel-type"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Combustível
              </label>
              <select
                id="fuel-type"
                value={fuelType}
                onChange={(e) => setFuelType(e.target.value as FuelType)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              >
                {FUEL_TYPES.map((ft) => (
                  <option key={ft} value={ft}>
                    {ft}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="fuel-price-liter"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Valor por litro
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                  R$
                </span>
                <input
                  id="fuel-price-liter"
                  type="number"
                  step="0.001"
                  min="0.01"
                  required
                  value={pricePerLiterInput}
                  onChange={(e) =>
                    handlePriceOrLitersChange(
                      e.target.value,
                      litersInput,
                      'price'
                    )
                  }
                  className="w-full min-h-[44px] pl-8 pr-2.5 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
              </div>
              {parsedFormPrice > 0 && formRefPrice != null && (
                <div className="mt-1.5">
                  <PriceComparisonTag
                    currentPrice={parsedFormPrice}
                    referencePrice={formRefPrice}
                    compact
                  />
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="fuel-liters"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Litros (L)
              </label>
              <input
                id="fuel-liters"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="Ex.: 40"
                value={litersInput}
                onChange={(e) =>
                  handlePriceOrLitersChange(
                    pricePerLiterInput,
                    e.target.value,
                    'liters'
                  )
                }
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>

            <div>
              <label
                htmlFor="fuel-total"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Valor total
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                  R$
                </span>
                <input
                  id="fuel-total"
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="Ex.: 200,00"
                  value={totalAmountInput}
                  onChange={(e) => handleTotalChange(e.target.value)}
                  className="w-full min-h-[44px] pl-8 pr-2.5 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="fuel-odometer"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Odômetro (km)
              </label>
              <input
                id="fuel-odometer"
                type="number"
                step="1"
                min="0"
                placeholder={
                  highestOdometerForFormVehicle > 0
                    ? `Último: ${highestOdometerForFormVehicle.toLocaleString('pt-BR')} km`
                    : 'Opcional (ex.: 43200)'
                }
                value={odometerInput}
                onChange={(e) => setOdometerInput(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
          </div>

          {formError && (
            <p className="text-xs font-medium text-[#DC2626]">{formError}</p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl bg-[#059669] text-white text-sm font-semibold flex items-center gap-2 hover:bg-emerald-700 active:scale-[0.98] transition-all shadow-xs"
            >
              <Check className="w-4 h-4" />
              <span>Salvar Abastecimento</span>
            </button>
          </div>
        </form>
      )}

      {/* 3. Calculadora Rápida Álcool vs. Gasolina (Regra dos 70%) */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Calculadora Álcool vs. Gasolina
            </h3>
            <p className="text-xs text-slate-500">
              Regra dos 70% e economia estimada para tanque de 45 litros
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="calc-ethanol"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Preço do Etanol (L)
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                R$
              </span>
              <input
                id="calc-ethanol"
                type="number"
                step="0.01"
                min="0"
                value={calcEthanolInput}
                onChange={(e) => setCalcEthanolInput(e.target.value)}
                className="w-full min-h-[46px] pl-9 pr-3 rounded-xl border border-slate-300 text-base font-bold font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="calc-gasoline"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Gasolina Comum/Adit. (L)
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                R$
              </span>
              <input
                id="calc-gasoline"
                type="number"
                step="0.01"
                min="0"
                value={calcGasInput}
                onChange={(e) => setCalcGasInput(e.target.value)}
                className="w-full min-h-[46px] pl-9 pr-3 rounded-xl border border-slate-300 text-base font-bold font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
          </div>
        </div>

        {ratioPercent !== null && (
          <div
            className={`p-3.5 rounded-xl border space-y-2.5 ${
              ethanolWins
                ? 'bg-emerald-50/80 border-emerald-200'
                : 'bg-amber-50/70 border-amber-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`text-sm font-extrabold ${
                  ethanolWins ? 'text-[#059669]' : 'text-amber-800'
                }`}
              >
                {ethanolWins
                  ? 'Compensa mais: Etanol'
                  : 'Compensa mais: Gasolina'}
              </span>
              <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                Relação: {ratioPercent.toFixed(1).replace('.', ',')}% (limite 70%)
              </span>
            </div>

            {/* 70% threshold indicator bar */}
            <div className="relative h-2.5 w-full rounded-full bg-white/90 border border-slate-200/80 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  ethanolWins ? 'bg-[#10B981]' : 'bg-[#F59E0B]'
                }`}
                style={{ width: `${Math.min(100, Math.max(5, ratioPercent))}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-slate-900/70"
                style={{ left: '70%' }}
                title="Limite dos 70%"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
              <span>
                Economia estimada (tanque de 45 L equivalentes):{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatCurrencyBR(tankEquivalentSavings)}
                </strong>
              </span>
              <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                Dif. na bomba (45 L): {formatCurrencyBR(tankDirectPumpDiff)}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* 4. Preços de Referência por Combustível (editáveis) */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Menor Preço de Referência (por litro)
          </h3>
          <p className="text-xs text-slate-500">
            Atualizado automaticamente quando você abastece mais barato ou editável ao tocar
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 min-w-0">
          {FUEL_TYPES.map((type) => {
            const refVal = getEffectiveReferencePrice(type);
            const isEditing = editingRefType === type;

            return (
              <div
                key={type}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5 min-w-0"
              >
                <span className="block text-[11px] font-semibold text-slate-600 truncate">
                  {type}
                </span>

                {isEditing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const cleaned = editingRefValue.replace(',', '.').trim();
                      if (!cleaned) {
                        onUpdateFuelReferencePrice(type, null);
                      } else {
                        const n = Number(cleaned);
                        if (Number.isFinite(n) && n > 0) {
                          onUpdateFuelReferencePrice(
                            type,
                            Math.round(n * 1000) / 1000
                          );
                        }
                      }
                      setEditingRefType(null);
                    }}
                    className="flex items-center gap-1"
                  >
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      autoFocus
                      value={editingRefValue}
                      onChange={(e) => setEditingRefValue(e.target.value)}
                      className="w-full min-h-[34px] px-2 rounded-lg border border-emerald-400 bg-white text-xs font-mono tabular-nums text-slate-900"
                    />
                    <button
                      type="submit"
                      aria-label={`Salvar referência de ${type}`}
                      className="min-h-[34px] min-w-[32px] rounded-lg bg-[#059669] text-white flex items-center justify-center shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingRefType(null)}
                      aria-label="Cancelar"
                      className="min-h-[34px] min-w-[32px] rounded-lg border border-slate-200 bg-white text-slate-600 flex items-center justify-center shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRefType(type);
                      setEditingRefValue(refVal ? String(refVal) : '');
                    }}
                    className="w-full min-h-[34px] flex items-center justify-between gap-1 text-left group"
                  >
                    <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                      {refVal != null ? `${formatCurrencyBR(refVal)}/L` : 'Definir'}
                    </span>
                    <Pencil className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#059669] shrink-0" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 5. Histórico de Abastecimentos */}
      <section className="rounded-2xl bg-white border border-slate-200/80 overflow-hidden min-w-0">
        <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2 min-w-0">
          <h3 className="text-sm font-bold text-slate-900 truncate min-w-0">
            Histórico de Abastecimentos · {activeVehicleLabel}
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
            {orderedNewestFirst.length}{' '}
            {orderedNewestFirst.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {orderedNewestFirst.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900">
              Nenhum abastecimento registrado ainda
            </p>
            <p className="text-xs text-slate-500">
              Toque em &ldquo;Abastecer&rdquo; ou leia o QR Code / foto da NFC-e do posto para acompanhar o consumo deste veículo.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {orderedNewestFirst.map((rec) => {
              const stats = statsByIdAllVehicles.get(rec.id);
              const refPrice = getEffectiveReferencePrice(rec.fuelType);
              const vehicleLabel = getRecordVehicleLabel(rec);
              const isEditingOdom = editingOdometerId === rec.id;

              return (
                <li
                  key={rec.id}
                  className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {rec.stationName}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700">
                        {vehicleLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{rec.fuelType}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatShortDateBR(rec.date)}
                      </span>
                      <span aria-hidden="true">·</span>
                      {isEditingOdom ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const n = Number(
                              editingOdometerValue.replace(',', '.')
                            );
                            if (
                              onUpdateFuelRecordOdometer &&
                              Number.isFinite(n) &&
                              n > 0
                            ) {
                              onUpdateFuelRecordOdometer(
                                rec.id,
                                Math.round(n)
                              );
                            }
                            setEditingOdometerId(null);
                          }}
                          className="inline-flex items-center gap-1"
                        >
                          <input
                            type="number"
                            min="1"
                            step="1"
                            autoFocus
                            value={editingOdometerValue}
                            onChange={(e) =>
                              setEditingOdometerValue(e.target.value)
                            }
                            placeholder="km"
                            className="w-24 min-h-[28px] px-2 rounded-md border border-emerald-400 text-xs font-mono tabular-nums text-slate-900"
                          />
                          <button
                            type="submit"
                            className="min-h-[28px] px-2 rounded-md bg-[#059669] text-white text-[11px] font-semibold"
                          >
                            Salvar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingOdometerId(null)}
                            className="min-h-[28px] px-1.5 rounded-md border border-slate-200 text-slate-500 text-[11px]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </form>
                      ) : rec.odometerKm > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (!onUpdateFuelRecordOdometer) return;
                            setEditingOdometerId(rec.id);
                            setEditingOdometerValue(String(rec.odometerKm));
                          }}
                          className="font-mono tabular-nums hover:text-[#059669] transition-colors"
                          title="Editar odômetro"
                        >
                          {rec.odometerKm.toLocaleString('pt-BR')} km
                        </button>
                      ) : onUpdateFuelRecordOdometer ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingOdometerId(rec.id);
                            setEditingOdometerValue('');
                          }}
                          className="text-[11px] font-semibold text-[#059669] hover:underline"
                        >
                          + Informar km
                        </button>
                      ) : (
                        <span>Sem odômetro</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatQuantityBR(rec.liters)} L
                      </span>
                      {stats?.kmPerLiter != null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-semibold tabular-nums text-[#059669]">
                            {formatQuantityBR(stats.kmPerLiter)} km/L
                          </span>
                        </>
                      )}
                      {stats?.costPerKm != null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-slate-700">
                            {formatCurrencyBR(stats.costPerKm)}/km
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="sm:text-right space-y-1">
                      <div className="flex sm:justify-end items-center gap-2">
                        <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                          {formatCurrencyBR(rec.totalAmount)}
                        </span>
                        <span className="font-mono text-xs tabular-nums text-slate-600">
                          ({formatCurrencyBR(rec.pricePerLiter)}/L)
                        </span>
                      </div>
                      <div className="flex sm:justify-end">
                        <PriceComparisonTag
                          currentPrice={rec.pricePerLiter}
                          referencePrice={refPrice}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          id: rec.id,
                          payload: {
                            itemName: `${rec.stationName} · ${vehicleLabel}`,
                            details: `${rec.fuelType} · ${formatShortDateBR(
                              rec.date
                            )} · ${formatQuantityBR(rec.liters)} L · ${formatCurrencyBR(
                              rec.totalAmount
                            )}`,
                          },
                        })
                      }
                      aria-label={`Remover abastecimento em ${rec.stationName}`}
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
        </>
      )}

      {activeSubTab === 'manutencao' && (
        <VehicleMaintenancePanel
          vehicles={vehicles}
          selectedVehicleId={selectedVehicleId}
          vehicleOdometers={vehicleOdometers}
          maintenances={vehicleMaintenances}
          casualExpenses={casualExpenses}
          extraItems={extraItems}
          availableCategories={availableCategories}
          showForm={showMaintenanceForm}
          onToggleForm={setShowMaintenanceForm}
          onAddMaintenance={(payload) => onAddVehicleMaintenance?.(payload)}
          onDeleteMaintenance={(id) => onDeleteVehicleMaintenance?.(id)}
        />
      )}

      {activeSubTab === 'documentos' && (
        <VehicleDocumentsPanel
          vehicles={vehicles}
          selectedVehicleId={selectedVehicleId}
          documents={vehicleDocuments}
          showForm={showDocumentForm}
          onToggleForm={setShowDocumentForm}
          onAddDocument={(payload) => onAddVehicleDocument?.(payload)}
          onUpdateDocument={(id, patch) => onUpdateVehicleDocument?.(id, patch)}
          onDeleteDocument={(id) => onDeleteVehicleDocument?.(id)}
        />
      )}
        </>
      )}

      {/* Modal: Ler NFC-e do Posto (QR Code / URL / Foto IA) */}
      <BottomSheet
        open={fuelScannerOpen}
        onClose={() => setFuelScannerOpen(false)}
        title="Ler Nota do Posto (NFC-e / DANFE / PDF)"
        subtitle="Leia QR Code, código de barras de 44 dígitos, foto ou arquivo PDF"
      >
        <input
          ref={fuelPhotoInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFuelPhotoSelected}
          className="hidden"
        />
        <input
          ref={fuelGalleryInputRef}
          type="file"
          accept="image/*,.heic,.heif,application/pdf,.pdf"
          onChange={handleFuelPhotoSelected}
          className="hidden"
        />

        <div className="space-y-4">
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-700">
              Qual veículo foi abastecido?
            </span>
            <div className="flex flex-wrap gap-2">
              {vehicles.map((veh) => {
                const isSelected = formVehicleId === veh.id;
                return (
                  <button
                    key={veh.id}
                    type="button"
                    onClick={() => setFormVehicleId(veh.id)}
                    className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
                      isSelected
                        ? 'bg-[#059669] text-white border-[#059669]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Car className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{veh.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100">
            <button
              type="button"
              onClick={() => {
                cancelFuelUrlRequest();
                cancelFuelPhotoRequest();
                setScanMode('camera');
              }}
              className={`min-h-[42px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                scanMode === 'camera'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Barcode className="w-3.5 h-3.5" />
              <span>QR / Barras</span>
            </button>
            <button
              type="button"
              onClick={() => {
                cancelFuelUrlRequest();
                cancelFuelPhotoRequest();
                setScanMode('url');
              }}
              className={`min-h-[42px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                scanMode === 'url'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>URL / Chave</span>
            </button>
            <button
              type="button"
              onClick={() => {
                cancelFuelUrlRequest();
                cancelFuelPhotoRequest();
                setScanMode('photo');
              }}
              className={`min-h-[42px] px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                scanMode === 'photo'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Foto / PDF</span>
            </button>
          </div>

          {scanMode === 'camera' ? (
            <div className="space-y-2.5">
              <div className="rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 min-h-[240px] flex flex-col items-center justify-center relative">
                <div
                  id={qrReaderId}
                  ref={qrContainerRef}
                  className="w-full min-h-[240px]"
                />
                {isScanningUrl && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="absolute inset-0 bg-slate-950/90 backdrop-blur-xs flex flex-col items-center justify-center p-5 text-center space-y-3 z-20"
                  >
                    <Loader2 className="w-8 h-8 animate-spin text-[#10B981]" />
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-white">
                        QR Code lido! Consultando nota...
                      </p>
                      <p className="text-xs text-slate-300">
                        Extraindo dados do abastecimento na SEFAZ.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        cancelFuelUrlRequest();
                        void handleStartFuelLiveCamera();
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      Cancelar e ler outro código
                    </button>
                  </div>
                )}

                {!isScanningUrl && fuelCameraStatus === 'idle' && (
                  <div className="absolute inset-0 bg-slate-900/95 flex flex-col items-center justify-center p-5 text-center space-y-3 z-10">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-[#10B981] flex items-center justify-center">
                      <QrCode className="w-6 h-6" />
                    </div>
                    <div className="space-y-1 max-w-xs">
                      <p className="text-sm font-bold text-white">
                        Leitor ao vivo de QR Code / Barras
                      </p>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {isLiveCameraSupported()
                          ? 'Toque para iniciar a câmera ao vivo ou tire uma foto direta do cupom pela câmera nativa.'
                          : 'Este navegador embutido / WebView não expõe vídeo ao vivo (getUserMedia indisponível). Tire foto pela câmera nativa.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleStartFuelLiveCamera()}
                        className="min-h-[42px] px-4 rounded-xl bg-[#059669] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Ativar câmera ao vivo</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleOpenFuelNativeCameraFromScanner}
                        className="min-h-[42px] px-3.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-700"
                      >
                        <Camera className="w-4 h-4 text-[#10B981]" />
                        <span>Tirar foto (câmera nativa)</span>
                      </button>
                    </div>
                  </div>
                )}

                {!isScanningUrl && fuelCameraStatus === 'starting' && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="absolute inset-0 bg-slate-950/80 backdrop-blur-xs flex flex-col items-center justify-center p-5 text-center space-y-2.5 z-10"
                  >
                    <Loader2 className="w-7 h-7 animate-spin text-[#10B981]" />
                    <p className="text-xs font-semibold text-white">
                      Abrindo câmera ao vivo...
                    </p>
                  </div>
                )}

                {!isScanningUrl &&
                  fuelCameraStatus === 'error' &&
                  cameraError && (
                    <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center p-4 sm:p-5 text-center space-y-3 z-10 overflow-y-auto">
                      <Barcode className="w-7 h-7 text-amber-400 shrink-0" />
                      <div className="space-y-1.5 max-w-sm">
                        <p className="text-xs text-slate-100 leading-relaxed font-medium">
                          {cameraError}
                        </p>
                        {fuelCameraErrorReason && (
                          <p className="text-[11px] font-mono text-amber-300/90 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 break-words">
                            Motivo real: {fuelCameraErrorReason}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={handleOpenFuelNativeCameraFromScanner}
                          className="min-h-[40px] px-3.5 rounded-lg bg-[#059669] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-700"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Tirar foto pela câmera nativa</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleStartFuelLiveCamera()}
                          className="min-h-[40px] px-3 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-700"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Tentar câmera novamente</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setScanMode('url')}
                          className="min-h-[40px] px-3 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-700"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Colar URL / Chave</span>
                        </button>
                      </div>
                    </div>
                  )}
              </div>

              {fuelCameraStatus === 'active' && !isScanningUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleOpenFuelNativeCameraFromScanner}
                    className="flex-1 min-h-[38px] px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[#059669] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-emerald-100"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Tirar foto pela câmera nativa</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void stopFuelQrCamera();
                      setFuelCameraStatus('idle');
                    }}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-50"
                  >
                    Parar câmera
                  </button>
                </div>
              )}

              <p className="text-[11px] text-slate-500 text-center">
                Aponte para o QR Code da NFC-e ou para o código de barras (Code-128) de 44 dígitos da DANFE.
              </p>
            </div>
          ) : scanMode === 'url' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleConsultFuelNfce(scanUrlInput);
              }}
              className="space-y-3"
            >
              <div>
                <label
                  htmlFor="fuel-nfce-url"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  URL do QR Code ou Chave de Acesso (44 dígitos)
                </label>
                <input
                  id="fuel-nfce-url"
                  type="text"
                  value={scanUrlInput}
                  onChange={(e) => setScanUrlInput(e.target.value)}
                  placeholder="https://www.nfce.fazenda... ou 44 dígitos"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
              </div>
              <button
                type="submit"
                disabled={isScanningUrl || !scanUrlInput.trim()}
                className="w-full min-h-[46px] px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50"
              >
                {isScanningUrl ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ReceiptText className="w-4 h-4" />
                )}
                <span>
                  {isScanningUrl
                    ? 'Consultando nota no servidor...'
                    : 'Consultar Nota do Posto'}
                </span>
              </button>
            </form>
          ) : (
            <div className="p-4 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center mx-auto">
                {isScanningPhoto ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <ImagePlus className="w-5 h-5" />
                )}
              </div>
              <p className="text-xs text-slate-600">
                {isScanningPhoto
                  ? 'Extraindo posto, litros, valor e odômetro com IA...'
                  : 'Tire foto do cupom do posto ou selecione uma imagem / arquivo PDF (DANFE ou recibo).'}
              </p>
              {isScanningPhoto && fuelPhotoRetryMessage && (
                <div
                  role="status"
                  aria-live="polite"
                  className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium inline-flex items-center justify-center gap-1.5 mx-auto"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700 shrink-0" />
                  <span>{fuelPhotoRetryMessage}</span>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isScanningPhoto}
                  onClick={() => fuelPhotoInputRef.current?.click()}
                  className="min-h-[44px] px-3 rounded-xl bg-[#059669] text-white text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Camera className="w-4 h-4" />
                  <span>Tirar Foto</span>
                </button>
                <button
                  type="button"
                  disabled={isScanningPhoto}
                  onClick={() => fuelGalleryInputRef.current?.click()}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50 disabled:opacity-50"
                >
                  <FileText className="w-4 h-4" />
                  <span>PDF ou Imagem</span>
                </button>
              </div>
            </div>
          )}

          {duplicateFuelEntry && (
            <div
              role="alert"
              className="p-4 rounded-2xl bg-red-50 border-2 border-[#EF4444] space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm font-bold text-[#991B1B]">
                    Esta nota fiscal já foi lançada anteriormente nesta casa
                  </h3>
                  <p className="text-xs text-red-900/90 leading-relaxed">
                    Para evitar lançamentos duplicados, esta nota não pode ser confirmada novamente. Se precisar relançar, exclua o registro original na aba <strong>Finanças</strong>.
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/90 border border-red-200 text-xs text-slate-700 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 truncate">
                    {duplicateFuelEntry.marketName}
                  </span>
                  {duplicateFuelEntry.totalAmount > 0 && (
                    <span className="font-mono font-bold tabular-nums text-slate-900 shrink-0">
                      {formatCurrencyBR(duplicateFuelEntry.totalAmount)}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                  <span className="font-mono tabular-nums">
                    {formatShortDateBR(duplicateFuelEntry.date)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>por {duplicateFuelEntry.importedBy || 'Casa'}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDuplicateFuelEntry(null);
                    setFuelScannerOpen(false);
                  }}
                  className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  Cancelar
                </button>
                {onViewExistingReceipt && (
                  <button
                    type="button"
                    onClick={() => {
                      const entry = duplicateFuelEntry;
                      setDuplicateFuelEntry(null);
                      setFuelScannerOpen(false);
                      onViewExistingReceipt(entry);
                    }}
                    className="flex-[1.5] min-h-[42px] px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Visualizar lançamento existente</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {scanStatusMsg && !duplicateFuelEntry && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
              <p>{scanStatusMsg}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isScanningPhoto}
                  onClick={() => fuelPhotoInputRef.current?.click()}
                  className="min-h-[38px] px-3 rounded-lg bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Tirar Foto (IA)</span>
                </button>
                <button
                  type="button"
                  disabled={isScanningPhoto}
                  onClick={() => fuelGalleryInputRef.current?.click()}
                  className="min-h-[38px] px-3 rounded-lg border border-amber-300 bg-white text-amber-900 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-amber-100/50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Enviar PDF / Imagem</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Modal: Gerenciar Veículos da Casa */}
      <BottomSheet
        open={vehiclesModalOpen}
        onClose={() => setVehiclesModalOpen(false)}
        title="Veículos da Casa"
        subtitle="Edite modelo, placa, ano e odômetro ou exclua/adicione carros sincronizados na casa"
      >
        <form onSubmit={handleConfirmSaveVehicles} className="space-y-4">
          {vehicleDrafts.length === 0 ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-600">
              Nenhum veículo na lista. Preencha abaixo para cadastrar um carro ou salve para manter a casa sem veículos.
            </div>
          ) : (
            <div className="space-y-2.5">
              {vehicleDrafts.map((veh, idx) => (
                <div
                  key={veh.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2"
                >
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-5">
                      <label
                        htmlFor={`veh-name-${veh.id}`}
                        className="block text-[11px] font-semibold text-slate-600 mb-0.5"
                      >
                        Veículo {idx + 1}
                      </label>
                      <input
                        id={`veh-name-${veh.id}`}
                        type="text"
                        required
                        value={veh.name}
                        onChange={(e) =>
                          setVehicleDrafts((prev) =>
                            prev.map((item) =>
                              item.id === veh.id
                                ? { ...item, name: e.target.value }
                                : item
                            )
                          )
                        }
                        placeholder="Ex.: Honda Civic / Fiat Strada"
                        className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label
                        htmlFor={`veh-plate-${veh.id}`}
                        className="block text-[11px] font-semibold text-slate-600 mb-0.5"
                      >
                        Placa
                      </label>
                      <input
                        id={`veh-plate-${veh.id}`}
                        type="text"
                        maxLength={10}
                        value={veh.plate || ''}
                        onChange={(e) =>
                          setVehicleDrafts((prev) =>
                            prev.map((item) =>
                              item.id === veh.id
                                ? { ...item, plate: e.target.value.toUpperCase() }
                                : item
                            )
                          )
                        }
                        placeholder="ABC-1D23"
                        className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`veh-year-${veh.id}`}
                        className="block text-[11px] font-semibold text-slate-600 mb-0.5"
                      >
                        Ano
                      </label>
                      <input
                        id={`veh-year-${veh.id}`}
                        type="text"
                        maxLength={9}
                        value={veh.year || ''}
                        onChange={(e) =>
                          setVehicleDrafts((prev) =>
                            prev.map((item) =>
                              item.id === veh.id
                                ? { ...item, year: e.target.value }
                                : item
                            )
                          )
                        }
                        placeholder="2022"
                        className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`veh-odo-${veh.id}`}
                        className="block text-[11px] font-semibold text-slate-600 mb-0.5"
                      >
                        KM atual
                      </label>
                      <input
                        id={`veh-odo-${veh.id}`}
                        type="number"
                        min="0"
                        step="1"
                        value={
                          veh.odometerKm != null && veh.odometerKm > 0
                            ? veh.odometerKm
                            : vehicleOdometers.get(veh.id) || ''
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          const num = raw ? Math.max(0, Math.round(Number(raw))) : 0;
                          setVehicleDrafts((prev) =>
                            prev.map((item) =>
                              item.id === veh.id
                                ? { ...item, odometerKm: num }
                                : item
                            )
                          );
                        }}
                        placeholder="45000"
                        className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setVehicleDrafts((prev) =>
                        prev.filter((item) => item.id !== veh.id)
                      )
                    }
                    aria-label={`Remover ${veh.name}`}
                    className="min-h-[40px] min-w-[40px] mt-4 rounded-lg text-slate-400 hover:text-[#EF4444] hover:bg-red-50 flex items-center justify-center shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 space-y-2">
            <span className="block text-xs font-semibold text-slate-700">
              + Novo Carro
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={newVehicleName}
                onChange={(e) => setNewVehicleName(e.target.value)}
                placeholder="Modelo (Ex.: Onix / Strada)"
                className="sm:col-span-4 min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
              <input
                type="text"
                maxLength={10}
                value={newVehiclePlate}
                onChange={(e) => setNewVehiclePlate(e.target.value.toUpperCase())}
                placeholder="Placa (opc.)"
                className="sm:col-span-2 min-h-[42px] px-2.5 rounded-xl border border-slate-300 text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
              <input
                type="text"
                maxLength={9}
                value={newVehicleYear}
                onChange={(e) => setNewVehicleYear(e.target.value)}
                placeholder="Ano"
                className="sm:col-span-2 min-h-[42px] px-2.5 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
              <input
                type="number"
                min="0"
                step="1"
                value={newVehicleOdo}
                onChange={(e) => setNewVehicleOdo(e.target.value)}
                placeholder="KM inicial"
                className="sm:col-span-2 min-h-[42px] px-2.5 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
              <button
                type="button"
                disabled={!newVehicleName.trim()}
                onClick={handleAddDraftVehicle}
                className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-slate-100 text-slate-800 text-xs font-semibold hover:bg-slate-200 disabled:opacity-50 inline-flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Incluir</span>
              </button>
            </div>
          </div>

          <div className="pt-2 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setVehiclesModalOpen(false)}
              className="flex-1 min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="flex-[1.5] min-h-[46px] px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 active:scale-[0.98] transition-all"
            >
              Salvar Veículos
            </button>
          </div>
        </form>
      </BottomSheet>

      <ConfirmDeleteSheet
        target={deleteTarget?.payload ?? null}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          if (deleteTarget.kind === 'vehicle') {
            onSaveVehicles(vehicles.filter((v) => v.id !== deleteTarget.id));
            if (selectedVehicleId === deleteTarget.id) {
              setSelectedVehicleId('all');
            }
          } else {
            onDeleteFuelRecord(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
