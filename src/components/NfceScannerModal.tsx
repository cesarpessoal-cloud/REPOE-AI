import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertTriangle,
  Ban,
  Barcode,
  Camera,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crown,
  Eye,
  FileText,
  Fuel,
  Link2,
  Loader2,
  PenLine,
  PlayCircle,
  Plus,
  QrCode,
  ReceiptText,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  PremiumBillingCycle,
  PremiumTriggerReason,
  useSubscription,
} from '../hooks/useSubscription';
import {
  IgnoredItem,
  ImportedReceiptEntry,
  NfceDraftItem,
  NfceReceiptDraft,
  NfceTriageAction,
  PantryItem,
  PriceRecord,
  UNITS,
  Unit,
  Vehicle,
} from '../types';
import {
  canonicalizeCategory,
  inferCategoryFromName,
  mergeAvailableCategories,
  normalizeCategoryKey,
} from '../utils/categories';
import { formatShortDateBR, getTodayISO } from '../utils/dates';
import {
  buildSimulatedReceiptDraft,
  extractNfceAccessKey,
  findDuplicateReceipt,
  getReceiptTotalsComparison,
  isFuelProductLine,
  isFuelReceiptDraft,
  isFuelStationName,
  isVehicleServiceReceiptDraft,
  normalizeNfceUrl,
  parseNfcePhotoWithGemini,
  parseNfceUrlWithFallback,
  sanitizeAiErrorMessage,
} from '../utils/nfce';
import { formatCurrencyBR } from '../utils/pricing';
import {
  classifyCameraError,
  cleanupHtml5QrcodeInstance,
  isLiveCameraSupported,
  startHtml5QrcodeWithFallback,
} from '../utils/cameraScanner';
import { matchVehicleFromHints } from '../utils/vehicles';
import { BottomSheet } from './BottomSheet';
import { PriceComparisonTag } from './PriceComparisonTag';

interface NfceScannerModalProps {
  open: boolean;
  onClose: () => void;
  pantryItems: PantryItem[];
  ignoredItems: IgnoredItem[];
  priceRecords?: PriceRecord[];
  availableCategories?: string[];
  vehicles?: Vehicle[];
  importedReceiptKeys?: ImportedReceiptEntry[];
  onViewExistingReceipt?: (entry: ImportedReceiptEntry) => void;
  onConfirmReceipt: (draft: NfceReceiptDraft) => void;
  onOpenPremium?: (
    cycle?: PremiumBillingCycle,
    reason?: PremiumTriggerReason
  ) => void;
}

type CaptureMode = 'camera' | 'url' | 'photo';

export function NfceScannerModal({
  open,
  onClose,
  pantryItems,
  ignoredItems,
  priceRecords = [],
  availableCategories = [],
  vehicles = [],
  importedReceiptKeys = [],
  onViewExistingReceipt,
  onConfirmReceipt,
  onOpenPremium,
}: NfceScannerModalProps) {
  const householdVehicles = vehicles;
  const {
    plan_type,
    isPremium,
    freeMonthlyAiScanLimit,
    aiScansRemaining,
    aiBonusScansThisMonth,
    canUseAiPhotoScan,
    consumeAiPhotoScan,
    grantRewardedAiScan,
    prepareScannerInterstitial,
    triggerPostScanInterstitial,
    tryStartNativeRewardedAd,
  } = useSubscription();

  const [step, setStep] = useState<'capture' | 'review'>('capture');
  const [captureMode, setCaptureMode] = useState<CaptureMode>('camera');
  const [urlInput, setUrlInput] = useState('');
  const [isLoadingUrl, setIsLoadingUrl] = useState(false);
  const [isLoadingPhoto, setIsLoadingPhoto] = useState(false);
  const [photoRetryMessage, setPhotoRetryMessage] = useState<string | null>(
    null
  );
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [lastPhotoFile, setLastPhotoFile] = useState<File | null>(null);
  const [lastAiPartial, setLastAiPartial] = useState<{
    marketName?: string | null;
    date?: string | null;
    accessKey?: string | null;
    totalAmount?: number | null;
  } | null>(null);
  const [manualEntryOpen, setManualEntryOpen] = useState(false);
  const [manualEntryType, setManualEntryType] = useState<
    'market' | 'fuel' | 'maintenance'
  >('market');
  const [manualMarket, setManualMarket] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualDate, setManualDate] = useState(() => getTodayISO());
  const [manualDescription, setManualDescription] = useState('');
  const [manualKeyOrUrl, setManualKeyOrUrl] = useState('');
  const [manualFormError, setManualFormError] = useState<string | null>(null);
  const [rewardedAdActive, setRewardedAdActive] = useState(false);
  const [rewardedSecondsLeft, setRewardedSecondsLeft] = useState(5);
  const [rewardedUnlockNotice, setRewardedUnlockNotice] = useState<
    string | null
  >(null);
  const [cameraStatus, setCameraStatus] = useState<
    'idle' | 'starting' | 'active' | 'error'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraErrorReason, setCameraErrorReason] = useState<string | null>(
    null
  );
  const [draft, setDraft] = useState<NfceReceiptDraft | null>(null);
  const [showAutoIgnored, setShowAutoIgnored] = useState(false);
  const [sessionCategories, setSessionCategories] = useState<string[]>([]);
  const [customCatLineId, setCustomCatLineId] = useState<string | null>(null);
  const [customCatInput, setCustomCatInput] = useState('');
  const [manualCategoryLineIds, setManualCategoryLineIds] = useState<
    Record<string, boolean>
  >({});
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    () => householdVehicles[0]?.id || ''
  );
  const [fuelOdometerInput, setFuelOdometerInput] = useState('');
  const [createMaintenanceEntry, setCreateMaintenanceEntry] = useState(false);
  const [maintenanceCheckboxTouched, setMaintenanceCheckboxTouched] =
    useState(false);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerContainerRef = useRef<HTMLDivElement | null>(null);
  const cameraSessionEpochRef = useRef(0);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const photoAbortRef = useRef<AbortController | null>(null);
  const photoRequestEpochRef = useRef(0);
  const urlAbortRef = useRef<AbortController | null>(null);
  const urlRequestEpochRef = useRef(0);
  const scannerContainerId = 'repoe-ai-qr-reader';

  const mergedCategories = mergeAvailableCategories(
    availableCategories,
    sessionCategories,
    draft?.items.map((i) => i.category) ?? []
  );

  const cancelPhotoRetryAndRequest = () => {
    photoRequestEpochRef.current += 1;
    if (photoAbortRef.current) {
      photoAbortRef.current.abort();
      photoAbortRef.current = null;
    }
    setIsLoadingPhoto(false);
    setPhotoRetryMessage(null);
  };

  const cancelUrlRequest = () => {
    urlRequestEpochRef.current += 1;
    if (urlAbortRef.current) {
      urlAbortRef.current.abort();
      urlAbortRef.current = null;
    }
    setIsLoadingUrl(false);
  };

  const stopCamera = async () => {
    cameraSessionEpochRef.current += 1;
    const activeScanner = scannerRef.current;
    scannerRef.current = null;
    await cleanupHtml5QrcodeInstance(activeScanner);
  };

  useEffect(() => {
    if (!open) {
      cancelPhotoRetryAndRequest();
      cancelUrlRequest();
      void stopCamera();
      setStep('capture');
      setDraft(null);
      setCameraStatus('idle');
      setCameraError(null);
      setCameraErrorReason(null);
      setPhotoError(null);
      setLastPhotoFile(null);
      setLastAiPartial(null);
      setManualEntryOpen(false);
      setManualFormError(null);
      setShowAutoIgnored(false);
      setSessionCategories([]);
      setCustomCatLineId(null);
      setCustomCatInput('');
      setManualCategoryLineIds({});
      setFuelOdometerInput('');
      setCreateMaintenanceEntry(false);
      setMaintenanceCheckboxTouched(false);
      setRewardedAdActive(false);
      setRewardedSecondsLeft(5);
      setRewardedUnlockNotice(null);
    } else if (plan_type === 'free') {
      void prepareScannerInterstitial();
    }
  }, [open, plan_type, prepareScannerInterstitial]);

  useEffect(() => {
    if (!rewardedAdActive) return;
    if (rewardedSecondsLeft <= 0) {
      setRewardedAdActive(false);
      grantRewardedAiScan();
      setRewardedUnlockNotice(
        'Anúncio concluído! +1 leitura por IA liberada para foto ou PDF.'
      );
      return;
    }
    const timer = window.setTimeout(() => {
      setRewardedSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [rewardedAdActive, rewardedSecondsLeft, grantRewardedAiScan]);

  useEffect(() => {
    if (
      open &&
      householdVehicles.length > 0 &&
      !householdVehicles.some((v) => v.id === selectedVehicleId)
    ) {
      setSelectedVehicleId(householdVehicles[0].id);
    }
  }, [open, householdVehicles, selectedVehicleId]);

  useEffect(() => {
    return () => {
      photoRequestEpochRef.current += 1;
      urlRequestEpochRef.current += 1;
      if (photoAbortRef.current) {
        photoAbortRef.current.abort();
        photoAbortRef.current = null;
      }
      if (urlAbortRef.current) {
        urlAbortRef.current.abort();
        urlAbortRef.current = null;
      }
      void stopCamera();
    };
  }, []);

  const applyVehicleInferenceForDraft = (parsedDraft: NfceReceiptDraft) => {
    const combinedItemsText = parsedDraft.items
      .filter((i) => i.triageAction !== 'ignore')
      .map((i) => `${i.rawName} ${i.category}`)
      .join(' ');
    const combinedContext = `${parsedDraft.marketName || ''} ${
      parsedDraft.detectedVehicleModel || ''
    } ${parsedDraft.detectedVehiclePlate || ''} ${combinedItemsText}`.trim();

    const matchedVeh = matchVehicleFromHints(householdVehicles, {
      plate: parsedDraft.detectedVehiclePlate || combinedContext,
      model: parsedDraft.detectedVehicleModel || combinedContext,
    });
    if (matchedVeh) {
      setSelectedVehicleId(matchedVeh.id);
    }

    const detectedOdo =
      parsedDraft.detectedOdometerKm ?? parsedDraft.odometerKm ?? null;
    if (detectedOdo != null && detectedOdo > 0) {
      setFuelOdometerInput(String(detectedOdo));
    }

    const shouldSuggestMaintenance =
      isVehicleServiceReceiptDraft(parsedDraft) &&
      !isFuelReceiptDraft(parsedDraft);
    setMaintenanceCheckboxTouched(false);
    setCreateMaintenanceEntry(shouldSuggestMaintenance);
  };

  const latestCameraDepsRef = useRef({
    pantryItems,
    ignoredItems,
    availableCategories,
    importedReceiptKeys,
    applyVehicleInferenceForDraft,
  });
  latestCameraDepsRef.current = {
    pantryItems,
    ignoredItems,
    availableCategories,
    importedReceiptKeys,
    applyVehicleInferenceForDraft,
  };

  const runConsultUrlWithDeps = async (
    rawUrl: string,
    deps: {
      pantryItems: PantryItem[];
      ignoredItems: IgnoredItem[];
      availableCategories: string[];
      importedReceiptKeys: ImportedReceiptEntry[];
      applyVehicleInferenceForDraft: (parsedDraft: NfceReceiptDraft) => void;
    }
  ) => {
    const trimmed = rawUrl.replace(/[\r\n\t]+/g, ' ').trim();
    if (!trimmed) return;
    await stopCamera();
    cancelUrlRequest();

    const quickDuplicate = findDuplicateReceipt(
      { rawInput: trimmed },
      deps.importedReceiptKeys
    );
    if (quickDuplicate) {
      setDraft({
        marketName: quickDuplicate.marketName,
        date: quickDuplicate.date,
        accessKey: quickDuplicate.accessKey ?? null,
        sourceUrl: quickDuplicate.normalizedUrl ?? null,
        totalAmount: quickDuplicate.totalAmount,
        items: [],
      });
      setStep('review');
      return;
    }

    const epoch = urlRequestEpochRef.current + 1;
    urlRequestEpochRef.current = epoch;
    const controller = new AbortController();
    urlAbortRef.current = controller;
    setIsLoadingUrl(true);

    try {
      const parsed = await parseNfceUrlWithFallback(
        trimmed,
        deps.pantryItems,
        deps.ignoredItems,
        deps.availableCategories,
        { signal: controller.signal }
      );

      if (urlRequestEpochRef.current !== epoch || parsed.aborted) {
        return;
      }

      setDraft(parsed);
      deps.applyVehicleInferenceForDraft(parsed);
      setStep('review');
    } catch (err) {
      if (urlRequestEpochRef.current !== epoch) {
        return;
      }
      setDraft({
        marketName: 'Estabelecimento',
        date: getTodayISO(),
        accessKey: extractNfceAccessKey(trimmed),
        sourceUrl: normalizeNfceUrl(trimmed),
        totalAmount: null,
        sourceNote: sanitizeAiErrorMessage(
          err instanceof Error ? err.message : String(err)
        ),
        technicalError: null,
        items: [],
      });
      setStep('review');
    } finally {
      if (urlAbortRef.current === controller) {
        urlAbortRef.current = null;
      }
      if (urlRequestEpochRef.current === epoch) {
        setIsLoadingUrl(false);
      }
    }
  };

  useEffect(() => {
    if (!open || step !== 'capture' || captureMode !== 'camera') {
      void stopCamera();
      setCameraStatus('idle');
      setCameraError(null);
      setCameraErrorReason(null);
    }
  }, [open, step, captureMode]);

  const handleStartLiveCamera = async () => {
    if (!open || step !== 'capture' || captureMode !== 'camera') return;

    const containerEl =
      scannerContainerRef.current ??
      document.getElementById(scannerContainerId);
    if (
      !containerEl ||
      !containerEl.isConnected ||
      containerEl.clientWidth === 0
    ) {
      setCameraStatus('error');
      setCameraError(
        'O container do leitor ao vivo ainda não está pronto na tela. Toque em "Tentar câmera novamente" ou use a câmera nativa.'
      );
      setCameraErrorReason(
        !containerEl
          ? `Elemento #${scannerContainerId} ausente no DOM`
          : !containerEl.isConnected
          ? `Elemento #${scannerContainerId} desconectado do DOM`
          : `Container #${scannerContainerId} com largura 0`
      );
      return;
    }

    if (scannerRef.current) {
      await stopCamera();
    }

    const sessionEpoch = cameraSessionEpochRef.current + 1;
    cameraSessionEpochRef.current = sessionEpoch;
    const isStale = () => cameraSessionEpochRef.current !== sessionEpoch;

    setCameraError(null);
    setCameraErrorReason(null);
    setCameraStatus('starting');

    let hasDecoded = false;
    let scanner: Html5Qrcode | null = null;

    try {
      scanner = new Html5Qrcode(scannerContainerId, {
        verbose: false,
        formatsToSupport: [
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.ITF,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.EAN_13,
        ],
        useBarCodeDetectorIfSupported: true,
      });
      scannerRef.current = scanner;

      await startHtml5QrcodeWithFallback({
        scanner,
        containerId: scannerContainerId,
        config: {
          fps: 12,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
            width: Math.max(
              210,
              Math.min(340, Math.floor(viewfinderWidth * 0.9))
            ),
            height: Math.max(
              130,
              Math.min(220, Math.floor(viewfinderHeight * 0.62))
            ),
          }),
        },
        isCancelled: isStale,
        onSuccess: async (decodedText) => {
          if (isStale() || hasDecoded) return;
          hasDecoded = true;
          await stopCamera();
          setCameraStatus('idle');
          setUrlInput(decodedText);
          await runConsultUrlWithDeps(decodedText, latestCameraDepsRef.current);
        },
        onError: () => {
          // Frame scan miss ignored
        },
      });

      if (isStale()) {
        await cleanupHtml5QrcodeInstance(scanner);
        if (scannerRef.current === scanner) {
          scannerRef.current = null;
        }
        return;
      }

      setCameraStatus('active');
    } catch (err) {
      if (scanner) {
        await cleanupHtml5QrcodeInstance(scanner);
        if (scannerRef.current === scanner) {
          scannerRef.current = null;
        }
      }
      if (!isStale()) {
        const classified = classifyCameraError(err);
        setCameraStatus('error');
        setCameraError(classified.message);
        setCameraErrorReason(classified.reason);
      }
    }
  };

  const handleOpenNativeCameraFromScanner = () => {
    photoInputRef.current?.click();
    void stopCamera();
    setCameraStatus('idle');
    setCameraError(null);
    setCameraErrorReason(null);
    setCaptureMode('photo');
  };

  const handleSelectCaptureMode = (nextMode: CaptureMode) => {
    if (nextMode === captureMode) return;
    cancelPhotoRetryAndRequest();
    cancelUrlRequest();
    setCaptureMode(nextMode);
  };

  const handleConsultUrl = async (rawUrl: string) => {
    await runConsultUrlWithDeps(rawUrl, {
      pantryItems,
      ignoredItems,
      availableCategories,
      importedReceiptKeys,
      applyVehicleInferenceForDraft,
    });
  };

  const handleParseUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleConsultUrl(urlInput);
  };

  const openManualEntryForm = (seed?: {
    marketName?: string | null;
    date?: string | null;
    totalAmount?: number | null;
    accessKey?: string | null;
    sourceUrl?: string | null;
  }) => {
    const rawMarket = (seed?.marketName ?? draft?.marketName ?? '').trim();
    const cleanedMarket =
      rawMarket && rawMarket !== 'Estabelecimento' ? rawMarket : '';
    const seededDate = seed?.date || draft?.date || getTodayISO();
    const seededAmount =
      seed?.totalAmount != null && seed.totalAmount > 0
        ? String(seed.totalAmount)
        : draft?.totalAmount != null && draft.totalAmount > 0
        ? String(draft.totalAmount)
        : '';
    const seededKeyOrUrl =
      seed?.accessKey ||
      seed?.sourceUrl ||
      draft?.accessKey ||
      draft?.sourceUrl ||
      urlInput.trim() ||
      '';

    setManualMarket(cleanedMarket);
    setManualDate(seededDate);
    setManualAmount(seededAmount);
    setManualKeyOrUrl(seededKeyOrUrl);
    setManualDescription('');
    setManualFormError(null);

    if (cleanedMarket && isFuelStationName(cleanedMarket)) {
      setManualEntryType('fuel');
    } else if (
      cleanedMarket &&
      /oficina|mecanica|mecânica|auto\s*center|autocenter|autopecas|autopeças/i.test(
        cleanedMarket
      )
    ) {
      setManualEntryType('maintenance');
    } else {
      setManualEntryType('market');
    }

    setManualEntryOpen(true);
  };

  const handleStartRewardedAd = async () => {
    if (isPremium) return;
    setRewardedUnlockNotice(null);
    const result = await tryStartNativeRewardedAd();
    if (result === 'rewarded') {
      grantRewardedAiScan();
      setRewardedUnlockNotice(
        'Anúncio concluído! +1 leitura por IA liberada para foto ou PDF.'
      );
      return;
    }
    if (result === 'fallback_web') {
      setRewardedSecondsLeft(5);
      setRewardedAdActive(true);
    }
  };

  const runPhotoAnalysis = async (file: File) => {
    if (!canUseAiPhotoScan) {
      setPhotoError(
        `Você atingiu o limite de ${freeMonthlyAiScanLimit} leituras por IA neste mês. Assista a um anúncio premiado (+1 leitura) ou assine o Premium.`
      );
      return;
    }

    await stopCamera();
    cancelPhotoRetryAndRequest();

    const epoch = photoRequestEpochRef.current + 1;
    photoRequestEpochRef.current = epoch;
    const controller = new AbortController();
    photoAbortRef.current = controller;

    setLastPhotoFile(file);
    setPhotoError(null);
    setPhotoRetryMessage(null);
    setRewardedUnlockNotice(null);
    setIsLoadingPhoto(true);

    try {
      const {
        draft: photoDraft,
        error,
        aborted,
        partial,
      } = await parseNfcePhotoWithGemini(
        file,
        pantryItems,
        ignoredItems,
        availableCategories,
        {
          signal: controller.signal,
          onRetryStatus: (status) => {
            if (photoRequestEpochRef.current === epoch) {
              setPhotoRetryMessage(status.message);
            }
          },
        }
      );

      if (photoRequestEpochRef.current !== epoch || aborted) {
        return;
      }

      const preservedAccessKey =
        photoDraft.accessKey ||
        partial?.accessKey ||
        draft?.accessKey ||
        extractNfceAccessKey(urlInput) ||
        null;

      if (photoDraft.items.length === 0) {
        const displayErr = sanitizeAiErrorMessage(
          error || photoDraft.sourceNote || null
        );
        setPhotoError(displayErr);
        setLastAiPartial({
          marketName: partial?.marketName || photoDraft.marketName,
          date: partial?.date || photoDraft.date,
          accessKey: preservedAccessKey,
          totalAmount: partial?.totalAmount ?? photoDraft.totalAmount ?? null,
        });

        if (step === 'capture' && captureMode === 'photo') {
          if (preservedAccessKey && !draft?.accessKey) {
            setDraft({
              ...photoDraft,
              accessKey: preservedAccessKey,
              sourceUrl: draft?.sourceUrl || null,
              technicalError: null,
            });
          }
          return;
        }

        setDraft({
          ...photoDraft,
          accessKey: preservedAccessKey,
          sourceUrl: draft?.sourceUrl || null,
          technicalError: null,
        });
        setStep('review');
        return;
      }

      const mergedDraft: NfceReceiptDraft = {
        ...photoDraft,
        accessKey: preservedAccessKey,
        sourceUrl: draft?.sourceUrl || null,
        technicalError: null,
      };

      consumeAiPhotoScan();
      setLastAiPartial(null);
      setManualEntryOpen(false);
      applyVehicleInferenceForDraft(mergedDraft);
      setDraft(mergedDraft);
      setStep('review');
    } catch (err) {
      if (photoRequestEpochRef.current !== epoch) {
        return;
      }
      setPhotoError(
        sanitizeAiErrorMessage(err instanceof Error ? err.message : String(err))
      );
    } finally {
      if (photoAbortRef.current === controller) {
        photoAbortRef.current = null;
      }
      if (photoRequestEpochRef.current === epoch) {
        setIsLoadingPhoto(false);
        setPhotoRetryMessage(null);
      }
    }
  };

  const handlePhotoSelected = async (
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
      setPhotoError(
        'Formato de arquivo não suportado. Envie uma foto (JPG, PNG, WEBP, HEIC) ou arquivo PDF da nota.'
      );
      return;
    }
    await runPhotoAnalysis(file);
  };

  const handleRetryLastPhoto = async () => {
    if (!lastPhotoFile || isLoadingPhoto) return;
    await runPhotoAnalysis(lastPhotoFile);
  };

  const handleSaveManualReceipt = (e: React.FormEvent) => {
    e.preventDefault();
    setManualFormError(null);

    const parsedAmount = Number(manualAmount.replace(',', '.'));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setManualFormError('Informe um valor total maior que zero.');
      return;
    }

    const resolvedMarket =
      manualMarket.trim() ||
      (manualEntryType === 'fuel'
        ? 'Posto de Combustível'
        : manualEntryType === 'maintenance'
        ? 'Oficina / Serviço Veicular'
        : 'Estabelecimento');

    const rawKeyInput = manualKeyOrUrl.trim();
    const extractedKey = extractNfceAccessKey(rawKeyInput);
    const normalizedManualUrl = normalizeNfceUrl(rawKeyInput);

    if (rawKeyInput) {
      const dup = findDuplicateReceipt(
        {
          rawInput: rawKeyInput,
          accessKey: extractedKey,
          sourceUrl: normalizedManualUrl,
        },
        importedReceiptKeys
      );
      if (dup) {
        setManualFormError(
          `Esta nota (${dup.marketName}) já foi lançada anteriormente nesta casa.`
        );
        return;
      }
    }

    const resolvedVehicle =
      householdVehicles.find((v) => v.id === selectedVehicleId) ??
      householdVehicles[0];

    const parsedOdo = Number(fuelOdometerInput.replace(',', '.'));
    const validOdo =
      Number.isFinite(parsedOdo) && parsedOdo > 0 ? Math.round(parsedOdo) : null;

    let itemName = manualDescription.trim();
    let category = 'Outros';
    let unit: Unit = 'un';

    if (manualEntryType === 'fuel') {
      itemName = itemName || 'Abastecimento';
      category = canonicalizeCategory('Combustível', mergedCategories);
      unit = 'L';
    } else if (manualEntryType === 'maintenance') {
      itemName = itemName || 'Serviço / Manutenção Veicular';
      category = canonicalizeCategory(
        'Veículos / Manutenção',
        mergedCategories
      );
    } else {
      itemName = itemName || `Compra em ${resolvedMarket}`;
      category = inferCategoryFromName(
        `${itemName} ${resolvedMarket}`,
        resolvedMarket,
        mergedCategories
      );
    }

    const manualLine: NfceDraftItem = {
      id: `manual-entry-${Date.now()}`,
      rawName: itemName,
      matchedItemId: null,
      autoIgnored: false,
      triageAction: 'casual',
      category,
      quantity: 1,
      unit,
      unitPrice: Math.round(parsedAmount * 100) / 100,
    };

    const manualDraft: NfceReceiptDraft = {
      marketName: resolvedMarket,
      date: manualDate || getTodayISO(),
      accessKey: extractedKey,
      sourceUrl: normalizedManualUrl,
      totalAmount: Math.round(parsedAmount * 100) / 100,
      sourceNote: 'Nota lançada manualmente.',
      technicalError: null,
      vehicleId:
        manualEntryType !== 'market' ? resolvedVehicle?.id : undefined,
      vehicleName:
        manualEntryType !== 'market' ? resolvedVehicle?.name : undefined,
      odometerKm: manualEntryType !== 'market' ? validOdo : null,
      isVehicleService: manualEntryType === 'maintenance',
      createVehicleMaintenanceRecord: manualEntryType === 'maintenance',
      items: [manualLine],
    };

    onConfirmReceipt(manualDraft);
    if (plan_type === 'free') {
      void triggerPostScanInterstitial('manual_receipt_completed', 'manual');
    }
    onClose();
  };

  const handleSimulateReceipt = () => {
    stopCamera();
    const simulated = buildSimulatedReceiptDraft(pantryItems, ignoredItems);
    applyVehicleInferenceForDraft(simulated);
    setDraft(simulated);
    setStep('review');
  };

  const handleUpdateLine = (
    lineId: string,
    patch: Partial<NfceDraftItem>
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((line) =>
          line.id === lineId ? { ...line, ...patch } : line
        ),
      };
    });
  };

  const handleAddEmptyLine = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      const newLine: NfceDraftItem = {
        id: `manual-nfce-${Date.now()}`,
        rawName: '',
        matchedItemId: null,
        autoIgnored: false,
        triageAction: 'casual',
        category: 'Mercearia',
        quantity: 1,
        unit: 'un',
        unitPrice: 0,
        lineKind: 'product',
      };
      return {
        ...prev,
        items: [...prev.items, newLine],
      };
    });
  };

  const handleAddFeeLine = (
    kind: 'delivery' | 'service' | 'other' | 'discount',
    presetAmount?: number
  ) => {
    const absPreset =
      presetAmount != null && Number.isFinite(presetAmount)
        ? Math.round(Math.abs(presetAmount) * 100) / 100
        : 0;

    const feeConfig =
      kind === 'delivery'
        ? {
            rawName: 'Frete / Taxa de entrega',
            category: canonicalizeCategory('Taxas e Frete', mergedCategories),
            unitPrice: absPreset,
            lineKind: 'fee' as const,
          }
        : kind === 'service'
        ? {
            rawName: 'Taxa de conveniência / serviço',
            category: canonicalizeCategory('Taxas e Frete', mergedCategories),
            unitPrice: absPreset,
            lineKind: 'fee' as const,
          }
        : kind === 'other'
        ? {
            rawName: 'Outras taxas do recibo',
            category: canonicalizeCategory('Taxas e Frete', mergedCategories),
            unitPrice: absPreset,
            lineKind: 'fee' as const,
          }
        : {
            rawName: 'Desconto aplicado no recibo',
            category: canonicalizeCategory('Descontos', mergedCategories),
            unitPrice: absPreset > 0 ? -absPreset : 0,
            lineKind: 'discount' as const,
          };

    setSessionCategories((prev) =>
      mergeAvailableCategories(prev, [feeConfig.category])
    );

    setDraft((prev) => {
      if (!prev) return prev;
      const newLine: NfceDraftItem = {
        id: `fee-manual-${kind}-${Date.now()}`,
        rawName: feeConfig.rawName,
        matchedItemId: null,
        autoIgnored: false,
        triageAction: 'casual',
        category: feeConfig.category,
        quantity: 1,
        unit: 'un',
        unitPrice: feeConfig.unitPrice,
        lineKind: feeConfig.lineKind,
      };
      return {
        ...prev,
        items: [...prev.items, newLine],
      };
    });
  };

  const handleRemoveLine = (lineId: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.filter((line) => line.id !== lineId),
      };
    });
  };

  const recognizedLines =
    draft?.items.filter((i) => i.matchedItemId !== null && !i.autoIgnored) ??
    [];
  const outOfRoutineLines =
    draft?.items.filter((i) => i.matchedItemId === null && !i.autoIgnored) ??
    [];
  const autoIgnoredLines = draft?.items.filter((i) => i.autoIgnored) ?? [];

  const duplicateEntry = draft
    ? findDuplicateReceipt(
        {
          rawInput: urlInput,
          accessKey: draft.accessKey,
          sourceUrl: draft.sourceUrl,
        },
        importedReceiptKeys
      )
    : null;

  const isFuelReceipt = isFuelReceiptDraft(draft);
  const isVehicleServiceReceipt = isVehicleServiceReceiptDraft(draft);
  const showVehicleAssignment = isFuelReceipt || isVehicleServiceReceipt;

  useEffect(() => {
    if (
      !maintenanceCheckboxTouched &&
      isVehicleServiceReceipt &&
      !isFuelReceipt
    ) {
      setCreateMaintenanceEntry(true);
    }
  }, [maintenanceCheckboxTouched, isVehicleServiceReceipt, isFuelReceipt]);

  const selectedVehicle =
    householdVehicles.find((v) => v.id === selectedVehicleId) ??
    householdVehicles[0];

  const detectedTypedKey = extractNfceAccessKey(urlInput);

  const fuelLinesCount = isFuelReceipt
    ? draft?.items.filter(
        (i) =>
          i.rawName.trim() &&
          i.triageAction !== 'ignore' &&
          isFuelProductLine(i.rawName, i.category)
      ).length ?? 0
    : 0;

  const restockOrAddCount =
    draft?.items.filter(
      (i) =>
        i.rawName.trim() &&
        !(isFuelReceipt && isFuelProductLine(i.rawName, i.category)) &&
        (i.triageAction === 'restock' || i.triageAction === 'add_routine')
    ).length ?? 0;

  const casualCount =
    draft?.items.filter(
      (i) =>
        i.rawName.trim() &&
        !(isFuelReceipt && isFuelProductLine(i.rawName, i.category)) &&
        i.triageAction === 'casual'
    ).length ?? 0;

  const totalsComparison = getReceiptTotalsComparison(draft);
  const receiptTotal = totalsComparison.itemsAndFeesTotal;

  const hasAnyActionable =
    !duplicateEntry &&
    (draft?.items.some((i) => i.rawName.trim().length > 0) ?? false);

  const handleConfirm = () => {
    if (!draft || duplicateEntry) return;
    if (showVehicleAssignment) {
      const parsedOdo = Number(fuelOdometerInput.replace(',', '.'));
      onConfirmReceipt({
        ...draft,
        vehicleId: selectedVehicle?.id,
        vehicleName: selectedVehicle?.name,
        odometerKm:
          Number.isFinite(parsedOdo) && parsedOdo > 0
            ? Math.round(parsedOdo)
            : null,
        createVehicleMaintenanceRecord:
          !isFuelReceipt && isVehicleServiceReceipt && createMaintenanceEntry,
      });
    } else {
      onConfirmReceipt(draft);
    }
    if (plan_type === 'free') {
      const source =
        captureMode === 'photo'
          ? 'photo'
          : captureMode === 'url'
          ? 'url'
          : 'camera';
      void triggerPostScanInterstitial('receipt_scan_completed', source);
    }
    onClose();
  };

  const getReferencePriceForItem = (item?: PantryItem | null): number | null => {
    if (!item) return null;
    if (item.referencePrice != null && item.referencePrice > 0) {
      return item.referencePrice;
    }
    const itemPrices = priceRecords
      .filter((r) => r.itemId === item.id && r.unitPrice > 0)
      .map((r) => r.unitPrice);
    if (itemPrices.length > 0) {
      return Math.min(...itemPrices);
    }
    if (item.lastPaidPrice != null && item.lastPaidPrice > 0) {
      return item.lastPaidPrice;
    }
    return null;
  };

  const renderQuantityAndPriceInputs = (
    line: NfceDraftItem,
    matchedItem?: PantryItem | null
  ) => {
    const refPrice = getReferencePriceForItem(matchedItem);
    const allowNegative = line.lineKind === 'discount' || line.unitPrice < 0;

    return (
      <div className="space-y-2">
        <div className="grid grid-cols-12 gap-2">
          <div className="col-span-6 flex">
            <input
              type="number"
              step="any"
              min="0.01"
              value={line.quantity}
              onChange={(e) =>
                handleUpdateLine(line.id, {
                  quantity: Math.max(0.01, Number(e.target.value)),
                })
              }
              aria-label="Quantidade"
              className="w-full min-h-[38px] px-2.5 rounded-l-lg border border-r-0 border-slate-200 text-xs font-mono tabular-nums text-slate-900"
            />
            <select
              value={line.unit}
              onChange={(e) =>
                handleUpdateLine(line.id, { unit: e.target.value as Unit })
              }
              aria-label="Unidade"
              className="min-h-[38px] px-2 rounded-r-lg border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700"
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          <div className="col-span-6 relative">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
              R$
            </span>
            <input
              type="number"
              step="0.01"
              min={allowNegative ? undefined : '0'}
              value={line.unitPrice}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                handleUpdateLine(line.id, {
                  unitPrice: Number.isFinite(parsed)
                    ? allowNegative
                      ? parsed
                      : Math.max(0, parsed)
                    : 0,
                });
              }}
              aria-label={
                allowNegative ? 'Valor do desconto' : 'Valor unitário'
              }
              className={`w-full min-h-[38px] pl-8 pr-2.5 rounded-lg border text-xs font-mono tabular-nums ${
                allowNegative
                  ? 'border-emerald-200 bg-emerald-50/40 text-emerald-800'
                  : 'border-slate-200 text-slate-900'
              }`}
            />
          </div>
        </div>

        {refPrice != null && refPrice > 0 && line.unitPrice > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
            <span className="text-slate-500 font-mono tabular-nums">
              Ref. (menor): {formatCurrencyBR(refPrice)}/{line.unit}
            </span>
            <PriceComparisonTag
              currentPrice={line.unitPrice}
              referencePrice={refPrice}
            />
          </div>
        )}
      </div>
    );
  };

  const handleSelectLineCategory = (lineId: string, rawCategory: string) => {
    const canonical = canonicalizeCategory(rawCategory, mergedCategories);
    setManualCategoryLineIds((prev) => ({ ...prev, [lineId]: true }));
    setSessionCategories((prev) =>
      mergeAvailableCategories(prev, [canonical])
    );
    handleUpdateLine(lineId, { category: canonical });
  };

  const handleSaveCustomCategory = (lineId: string) => {
    const trimmed = customCatInput.trim();
    if (!trimmed) {
      setCustomCatLineId(null);
      return;
    }
    handleSelectLineCategory(lineId, trimmed);
    setCustomCatInput('');
    setCustomCatLineId(null);
  };

  const renderCategoryQuickPicker = (line: NfceDraftItem) => {
    const currentCat = canonicalizeCategory(line.category, mergedCategories);
    const currentKey = normalizeCategoryKey(currentCat);
    const otherCats = mergedCategories.filter(
      (cat) => normalizeCategoryKey(cat) !== currentKey
    );
    const orderedCats = [currentCat, ...otherCats];
    const isCreatingCustom = customCatLineId === line.id;

    return (
      <div className="space-y-1.5">
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          role="group"
          aria-label={`Categoria de ${line.rawName || 'item'}`}
        >
          <span className="text-[11px] font-medium text-slate-500 shrink-0">
            Categoria:
          </span>
          {orderedCats.map((cat) => {
            const isActive = normalizeCategoryKey(cat) === currentKey;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => handleSelectLineCategory(line.id, cat)}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap shrink-0 border ${
                  isActive
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setCustomCatLineId(isCreatingCustom ? null : line.id);
              setCustomCatInput('');
            }}
            className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold bg-emerald-50 text-[#059669] border border-emerald-200 hover:bg-emerald-100 whitespace-nowrap shrink-0 inline-flex items-center gap-1"
          >
            <Plus className="w-3 h-3" />
            <span>Nova</span>
          </button>
        </div>

        {isCreatingCustom && (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              autoFocus
              value={customCatInput}
              onChange={(e) => setCustomCatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveCustomCategory(line.id);
                }
              }}
              placeholder="Digite a nova categoria (ex.: Pet, Bebê)..."
              className="flex-1 min-h-[36px] px-2.5 rounded-lg border border-emerald-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
            />
            <button
              type="button"
              onClick={() => handleSaveCustomCategory(line.id)}
              className="min-h-[36px] px-3 rounded-lg bg-[#059669] text-white text-xs font-semibold hover:bg-emerald-700 shrink-0"
            >
              Aplicar
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderTriageSelector = (line: NfceDraftItem) => {
    const options: Array<{
      value: NfceTriageAction;
      label: string;
      activeClass: string;
    }> = [
      {
        value: 'casual',
        label: 'Compra Avulsa',
        activeClass: 'bg-slate-900 text-white border-slate-900',
      },
      {
        value: 'add_routine',
        label: 'Incluir na Rotina',
        activeClass: 'bg-[#059669] text-white border-[#059669]',
      },
      {
        value: 'ignore',
        label: 'Sempre Ignorar',
        activeClass: 'bg-[#EF4444] text-white border-[#EF4444]',
      },
    ];

    return (
      <div
        className="grid grid-cols-3 gap-1.5"
        role="group"
        aria-label={`Classificar ${line.rawName}`}
      >
        {options.map((opt) => {
          const isSelected = line.triageAction === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() =>
                handleUpdateLine(line.id, { triageAction: opt.value })
              }
              className={`min-h-[38px] px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-all text-center leading-tight ${
                isSelected
                  ? opt.activeClass
                  : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={
        step === 'capture'
          ? 'Escanear Nota Fiscal (NFC-e / NF-e)'
          : 'Conferência Rápida da Nota'
      }
      subtitle={
        step === 'capture'
          ? 'QR Code, código de barras de 44 dígitos (DANFE) ou foto/PDF no Modo IA'
          : 'Itens da despensa repõem estoque; avulsos e serviços seguem sua triagem'
      }
      footer={
        step === 'review' && draft ? (
          duplicateEntry ? (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onViewExistingReceipt?.(duplicateEntry);
                  onClose();
                }}
                className="flex-[1.6] min-h-[48px] px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 active:scale-[0.98] transition-all"
              >
                <Eye className="w-4 h-4" />
                <span>Visualizar lançamento existente</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-600 px-0.5 gap-2">
                <span className="truncate">
                  {fuelLinesCount > 0 && (
                    <>
                      <strong>{fuelLinesCount}</strong> abastecimento
                      {fuelLinesCount > 1 ? 's' : ''}
                      {selectedVehicle ? ` (${selectedVehicle.name})` : ''}
                      {(restockOrAddCount > 0 || casualCount > 0) && ' · '}
                    </>
                  )}
                  {(restockOrAddCount > 0 || fuelLinesCount === 0) && (
                    <>
                      <strong>{restockOrAddCount}</strong> p/ estoque
                    </>
                  )}
                  {casualCount > 0 && (
                    <>
                      {' · '}
                      <strong>{casualCount}</strong> avulso
                      {casualCount > 1 ? 's' : ''}
                    </>
                  )}
                </span>
                <div className="text-right shrink-0">
                  <span className="font-mono font-bold text-sm text-slate-900 tabular-nums block">
                    Total: {formatCurrencyBR(receiptTotal)}
                  </span>
                  {totalsComparison.hasSignificantDifference &&
                    totalsComparison.receiptTotal != null && (
                      <span className="block text-[10px] font-semibold text-amber-700 tabular-nums">
                        Recibo: {formatCurrencyBR(totalsComparison.receiptTotal)} (
                        {totalsComparison.difference > 0 ? '+' : ''}
                        {formatCurrencyBR(totalsComparison.difference)})
                      </span>
                    )}
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    cancelPhotoRetryAndRequest();
                    cancelUrlRequest();
                    setStep('capture');
                  }}
                  className="flex-1 min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  disabled={!hasAnyActionable}
                  onClick={handleConfirm}
                  className="flex-[1.8] min-h-[48px] px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-emerald-700 active:scale-[0.98] transition-all disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>Confirmar Nota</span>
                </button>
              </div>
            </div>
          )
        ) : undefined
      }
    >
      {/* Hidden file inputs for camera or gallery/PDF receipt OCR */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePhotoSelected}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*,.heic,.heif,application/pdf,.pdf"
        onChange={handlePhotoSelected}
        className="hidden"
      />

      {step === 'capture' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100">
            <button
              type="button"
              onClick={() => handleSelectCaptureMode('camera')}
              className={`min-h-[42px] px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                captureMode === 'camera'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <QrCode className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">QR / Barras</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectCaptureMode('url')}
              className={`min-h-[42px] px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                captureMode === 'url'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Link2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">URL / Chave</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectCaptureMode('photo')}
              className={`min-h-[42px] px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition-all ${
                captureMode === 'photo'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#059669]" />
              <span className="truncate">Foto / PDF (IA)</span>
            </button>
          </div>

          {captureMode === 'camera' ? (
            <div className="space-y-3">
              <div className="rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 min-h-[240px] flex flex-col items-center justify-center relative">
                <div
                  id={scannerContainerId}
                  ref={scannerContainerRef}
                  className="w-full min-h-[240px]"
                />
                {isLoadingUrl && (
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
                        Buscando itens diretamente no portal da SEFAZ.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        cancelUrlRequest();
                        void handleStartLiveCamera();
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      Cancelar e ler outro código
                    </button>
                  </div>
                )}

                {!isLoadingUrl && cameraStatus === 'idle' && (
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
                          ? 'Toque para iniciar a câmera ao vivo ou tire uma foto direta do código pela câmera nativa.'
                          : 'Este navegador embutido / WebView não expõe vídeo ao vivo (getUserMedia indisponível). Tire foto pela câmera nativa.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleStartLiveCamera()}
                        className="min-h-[42px] px-4 rounded-xl bg-[#059669] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Ativar câmera ao vivo</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleOpenNativeCameraFromScanner}
                        className="min-h-[42px] px-3.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-700"
                      >
                        <Camera className="w-4 h-4 text-[#10B981]" />
                        <span>Tirar foto (câmera nativa)</span>
                      </button>
                    </div>
                  </div>
                )}

                {!isLoadingUrl && cameraStatus === 'starting' && (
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

                {!isLoadingUrl && cameraStatus === 'error' && cameraError && (
                  <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center p-4 sm:p-5 text-center space-y-3 z-10 overflow-y-auto">
                    <Barcode className="w-7 h-7 text-amber-400 shrink-0" />
                    <div className="space-y-1.5 max-w-sm">
                      <p className="text-xs text-slate-100 leading-relaxed font-medium">
                        {cameraError}
                      </p>
                      {cameraErrorReason && (
                        <p className="text-[11px] font-mono text-amber-300/90 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 break-words">
                          Motivo real: {cameraErrorReason}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={handleOpenNativeCameraFromScanner}
                        className="min-h-[40px] px-3.5 rounded-lg bg-[#059669] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-700"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>Tirar foto pela câmera nativa</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleStartLiveCamera()}
                        className="min-h-[40px] px-3 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-700"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Tentar câmera novamente</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectCaptureMode('url')}
                        className="min-h-[40px] px-3 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-700"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>Colar URL / Chave</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {cameraStatus === 'active' && !isLoadingUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleOpenNativeCameraFromScanner}
                    className="flex-1 min-h-[38px] px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[#059669] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-emerald-100"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Tirar foto pela câmera nativa</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void stopCamera();
                      setCameraStatus('idle');
                    }}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-50"
                  >
                    Parar câmera
                  </button>
                </div>
              )}

              <p className="text-xs text-slate-500 text-center">
                Aponte a câmera para o QR Code (NFC-e) ou código de barras de 44 dígitos (DANFE / NF-e).
              </p>

              {/* Discrete inline fallback when receipt paper is crumpled */}
              <form
                onSubmit={handleParseUrl}
                className="pt-2 border-t border-slate-200/80 space-y-1.5"
              >
                <label
                  htmlFor="nfce-camera-paste-link"
                  className="block text-[11px] font-medium text-slate-500"
                >
                  Papel amassado? Colar link ou chave de 44 dígitos
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="nfce-camera-paste-link"
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://www.sefaz... ou 3526 1112 3456 ..."
                    className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                  />
                  <button
                    type="submit"
                    disabled={isLoadingUrl || !urlInput.trim()}
                    className="min-h-[40px] px-3 rounded-xl bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-900 disabled:opacity-50 shrink-0"
                  >
                    {isLoadingUrl ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    <span>Consultar</span>
                  </button>
                </div>
              </form>
            </div>
          ) : captureMode === 'url' ? (
            <form onSubmit={handleParseUrl} className="space-y-3">
              <div>
                <label
                  htmlFor="nfce-url-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  URL do QR Code ou Chave de Acesso (44 dígitos · com ou sem espaços)
                </label>
                <input
                  id="nfce-url-input"
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://... ou 3526 1112 3456 7800 0190 5500 1000 0482 9114 8291 0001"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
                {detectedTypedKey && (
                  <p className="mt-1.5 text-[11px] font-semibold text-[#059669] flex items-center gap-1">
                    <Barcode className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Chave de 44 dígitos identificada (
                      {detectedTypedKey.slice(20, 22) === '55'
                        ? 'NF-e / DANFE Modelo 55'
                        : 'NFC-e'}
                      )
                    </span>
                  </p>
                )}
              </div>
              <button
                type="submit"
                disabled={isLoadingUrl || !urlInput.trim()}
                className="w-full min-h-[46px] px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50 transition-all"
              >
                {isLoadingUrl ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ReceiptText className="w-4 h-4" />
                )}
                <span>
                  {isLoadingUrl ? 'Consultando nota no servidor...' : 'Consultar Nota / Chave'}
                </span>
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              {/* Plan AI monthly quota summary */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-100/80 border border-slate-200 text-xs">
                {isPremium ? (
                  <span className="font-semibold text-[#059669] inline-flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5 shrink-0" />
                    <span>Plano Premium · Leituras por IA ilimitadas</span>
                  </span>
                ) : (
                  <>
                    <span className="text-slate-700 font-medium tabular-nums">
                      Plano Grátis ·{' '}
                      <strong className="text-slate-900">
                        {aiScansRemaining}
                      </strong>{' '}
                      de {freeMonthlyAiScanLimit} leituras por IA restantes este mês
                      {aiBonusScansThisMonth > 0
                        ? ` (+${aiBonusScansThisMonth} bônus)`
                        : ''}
                    </span>
                    {onOpenPremium && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPremium('annual', 'ai_scan_limit');
                        }}
                        className="font-semibold text-[#059669] hover:text-emerald-800 inline-flex items-center gap-1 shrink-0"
                      >
                        <Crown className="w-3.5 h-3.5" />
                        <span>Liberar ilimitado</span>
                      </button>
                    )}
                  </>
                )}
              </div>

              {rewardedUnlockNotice && (
                <div
                  role="status"
                  className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#059669] flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{rewardedUnlockNotice}</span>
                </div>
              )}

              {!isPremium && !canUseAiPhotoScan ? (
                <div className="p-4 rounded-2xl bg-slate-900 text-slate-100 border border-emerald-500/30 space-y-3.5">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[#10B981]">
                      Limite mensal do plano Grátis atingido
                    </p>
                    <h3 className="text-sm sm:text-base font-extrabold text-white">
                      Você usou suas {freeMonthlyAiScanLimit} leituras de Foto/PDF por IA deste mês
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      O leitor de QR Code, URL/Chave de 44 dígitos e o lançamento manual seguem 100% livres. Para ler outra foto ou PDF por IA agora, assista a um anúncio premiado ou assine o Premium.
                    </p>
                  </div>

                  {rewardedAdActive ? (
                    <div
                      role="status"
                      aria-live="polite"
                      className="p-3.5 rounded-xl bg-slate-950 border border-emerald-500/40 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-white inline-flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin text-[#10B981]" />
                          <span>Anúncio premiado em exibição...</span>
                        </span>
                        <span className="font-mono font-bold tabular-nums text-[#10B981]">
                          {rewardedSecondsLeft}s
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-[#10B981] transition-all duration-700"
                          style={{
                            width: `${((5 - rewardedSecondsLeft) / 5) * 100}%`,
                          }}
                        />
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Aguarde o término para liberar +1 leitura por IA imediatamente.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => void handleStartRewardedAd()}
                        className="min-h-[44px] px-3.5 rounded-xl bg-white text-slate-900 text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-slate-100 active:scale-[0.98] transition-all"
                      >
                        <PlayCircle className="w-4 h-4 text-[#059669] shrink-0" />
                        <span>Assistir anúncio (+1 leitura)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPremium?.('annual', 'ai_scan_limit');
                        }}
                        className="min-h-[44px] px-3.5 rounded-xl bg-[#10B981] text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-emerald-400 active:scale-[0.98] transition-all"
                      >
                        <Crown className="w-4 h-4 shrink-0" />
                        <span>Assinar Premium ilimitado</span>
                      </button>
                    </div>
                  )}

                  {!manualEntryOpen && (
                    <button
                      type="button"
                      onClick={() => openManualEntryForm()}
                      className="w-full min-h-[38px] text-xs font-semibold text-slate-300 hover:text-white underline underline-offset-2 inline-flex items-center justify-center gap-1.5"
                    >
                      <PenLine className="w-3.5 h-3.5" />
                      <span>Ou preencher dados manualmente (grátis)</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-3">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-[#059669] flex items-center justify-center mx-auto">
                    {isLoadingPhoto ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <FileText className="w-5 h-5" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-900">
                      {isLoadingPhoto
                        ? 'Analisando documento com IA...'
                        : 'Ler com IA: Foto ou PDF da Nota'}
                    </p>
                    <p className="text-xs text-slate-500">
                      Aceita imagens (JPG, PNG, WEBP, HEIC) e PDF de DANFE (NF-e), NFS-e de oficina/serviços ou recibos sem QR Code.
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Dica: apoie a nota em superfície plana, bem iluminada e com os valores visíveis.
                    </p>
                  </div>

                  {isLoadingPhoto && photoRetryMessage && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium inline-flex items-center justify-center gap-2 mx-auto"
                    >
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700 shrink-0" />
                      <span>{photoRetryMessage}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isLoadingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="min-h-[44px] px-3 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Tirar Foto</span>
                    </button>
                    <button
                      type="button"
                      disabled={isLoadingPhoto}
                      onClick={() => galleryInputRef.current?.click()}
                      className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <FileText className="w-4 h-4 text-[#059669]" />
                      <span>Escolher PDF ou Imagem</span>
                    </button>
                  </div>

                  {!isLoadingPhoto && !manualEntryOpen && !photoError && (
                    <button
                      type="button"
                      onClick={() => openManualEntryForm()}
                      className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline underline-offset-2 inline-flex items-center gap-1 pt-0.5"
                    >
                      <PenLine className="w-3.5 h-3.5" />
                      <span>Ou preencher dados manualmente</span>
                    </button>
                  )}
                </div>
              )}

              {photoError && !isLoadingPhoto && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 border border-red-200 space-y-2.5 text-xs text-red-900"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                    <span className="leading-relaxed font-medium break-words">
                      {photoError}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {lastPhotoFile && (
                      <button
                        type="button"
                        onClick={handleRetryLastPhoto}
                        className="min-h-[38px] px-3 rounded-lg bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Tentar novamente</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openManualEntryForm(lastAiPartial || undefined)}
                      className="min-h-[38px] px-3 rounded-lg bg-white border border-red-200 text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50"
                    >
                      <PenLine className="w-3.5 h-3.5 text-[#059669]" />
                      <span>
                        {manualEntryOpen
                          ? 'Editando manualmente abaixo'
                          : 'Preencher e guardar manualmente'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {manualEntryOpen && (
                <form
                  onSubmit={handleSaveManualReceipt}
                  className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <PenLine className="w-4 h-4 text-[#059669]" />
                      <h3 className="text-xs font-bold text-slate-900">
                        Lançamento Manual da Nota
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setManualEntryOpen(false)}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                    >
                      Fechar
                    </button>
                  </div>

                  <div
                    className="grid grid-cols-3 gap-1.5"
                    role="group"
                    aria-label="Tipo de lançamento manual"
                  >
                    {(
                      [
                        { id: 'market', label: 'Mercado / Compra' },
                        { id: 'fuel', label: 'Combustível' },
                        { id: 'maintenance', label: 'Manutenção' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setManualEntryType(opt.id)}
                        className={`min-h-[36px] px-2 rounded-lg text-[11px] font-semibold border transition-all ${
                          manualEntryType === opt.id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="manual-nfce-market"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        {manualEntryType === 'fuel'
                          ? 'Posto / Estabelecimento'
                          : manualEntryType === 'maintenance'
                          ? 'Oficina / Prestador'
                          : 'Estabelecimento'}
                      </label>
                      <input
                        id="manual-nfce-market"
                        type="text"
                        value={manualMarket}
                        onChange={(e) => setManualMarket(e.target.value)}
                        placeholder={
                          manualEntryType === 'fuel'
                            ? 'Ex.: Posto Ipiranga'
                            : manualEntryType === 'maintenance'
                            ? 'Ex.: Auto Center Silva'
                            : 'Ex.: Supermercado Central'
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor="manual-nfce-amount"
                          className="block text-[11px] font-semibold text-slate-700 mb-1"
                        >
                          Valor final pago (R$, c/ frete/taxas)
                        </label>
                        <input
                          id="manual-nfce-amount"
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={manualAmount}
                          onChange={(e) => setManualAmount(e.target.value)}
                          placeholder="0,00"
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs sm:text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="manual-nfce-date"
                          className="block text-[11px] font-semibold text-slate-700 mb-1"
                        >
                          Data
                        </label>
                        <input
                          id="manual-nfce-date"
                          type="date"
                          max={getTodayISO()}
                          value={manualDate}
                          onChange={(e) => setManualDate(e.target.value)}
                          className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                        />
                      </div>
                    </div>
                  </div>

                  {manualEntryType !== 'market' &&
                    householdVehicles.length > 0 && (
                      <div>
                        <span className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Veículo vinculado
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {householdVehicles.map((vehicle) => {
                            const isSelected =
                              vehicle.id ===
                              (selectedVehicle?.id || householdVehicles[0]?.id);
                            return (
                              <button
                                key={vehicle.id}
                                type="button"
                                onClick={() => setSelectedVehicleId(vehicle.id)}
                                className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 transition-all ${
                                  isSelected
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                <Car className="w-3.5 h-3.5 shrink-0" />
                                <span>{vehicle.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="manual-nfce-desc"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        Descrição resumida (opcional)
                      </label>
                      <input
                        id="manual-nfce-desc"
                        type="text"
                        value={manualDescription}
                        onChange={(e) => setManualDescription(e.target.value)}
                        placeholder={
                          manualEntryType === 'fuel'
                            ? 'Ex.: Gasolina Aditivada'
                            : manualEntryType === 'maintenance'
                            ? 'Ex.: Troca de óleo e filtro'
                            : 'Ex.: Compras da semana'
                        }
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="manual-nfce-key"
                        className="block text-[11px] font-semibold text-slate-700 mb-1"
                      >
                        Chave (44 dígitos) ou URL (opcional)
                      </label>
                      <input
                        id="manual-nfce-key"
                        type="text"
                        value={manualKeyOrUrl}
                        onChange={(e) => setManualKeyOrUrl(e.target.value)}
                        placeholder="https://... ou 44 dígitos"
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                      />
                    </div>
                  </div>

                  {manualFormError && (
                    <p className="text-xs font-medium text-[#DC2626]">
                      {manualFormError}
                    </p>
                  )}

                  <button
                    type="submit"
                    className="w-full min-h-[44px] px-4 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 hover:bg-emerald-700 transition-all"
                  >
                    <Check className="w-4 h-4" />
                    <span>Guardar Nota Manualmente</span>
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 space-y-2">
            <button
              type="button"
              onClick={handleSimulateReceipt}
              className="w-full min-h-[48px] px-4 rounded-xl bg-emerald-50 border border-emerald-300 text-[#059669] text-sm font-bold flex items-center justify-center gap-2 hover:bg-emerald-100 active:scale-[0.98] transition-all"
            >
              <Sparkles className="w-4 h-4" />
              <span>Simular Cupom Fiscal Realista</span>
            </button>
            <p className="text-[11px] text-slate-500 text-center">
              Demonstra itens reconhecidos da despensa + itens novos fora da rotina para triagem inteligente.
            </p>
          </div>
        </div>
      ) : (
        draft && (
          <div className="space-y-5">
            {/* Discrete paste-link field directly inside Conferência Rápida da Nota */}
            <form
              onSubmit={handleParseUrl}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200/80"
            >
              <Link2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                aria-label="Colar link da nota"
                placeholder="Colar link da nota (https://www.sefaz.rs.gov.br/...)"
                className="flex-1 min-w-0 bg-transparent text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isLoadingUrl || !urlInput.trim()}
                className="min-h-[32px] px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1 shrink-0"
              >
                {isLoadingUrl ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <span>Consultar</span>
                )}
              </button>
            </form>

            {duplicateEntry && (
              <div
                role="alert"
                className="p-4 rounded-2xl bg-red-50 border-2 border-[#EF4444] space-y-2.5"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-sm font-bold text-[#991B1B]">
                      Esta nota fiscal já foi lançada anteriormente nesta casa
                    </h3>
                    <p className="text-xs text-red-900/90 leading-relaxed">
                      Para evitar gastos duplicados no controle da casa, a confirmação desta nota está bloqueada. Se quiser reimportar, exclua o lançamento original pela lixeira na aba <strong>Finanças</strong>.
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-white/90 border border-red-200 text-xs text-slate-700 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 truncate">
                      {duplicateEntry.marketName}
                    </span>
                    {duplicateEntry.totalAmount > 0 && (
                      <span className="font-mono font-bold tabular-nums text-slate-900 shrink-0">
                        {formatCurrencyBR(duplicateEntry.totalAmount)}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                    <span className="font-mono tabular-nums">
                      {formatShortDateBR(duplicateEntry.date)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>por {duplicateEntry.importedBy || 'Casa'}</span>
                    {duplicateEntry.accessKey && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">
                          Chave: ...{duplicateEntry.accessKey.slice(-12)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {!duplicateEntry && draft.sourceNote && (
              <div
                className={`rounded-xl px-3 py-2.5 border space-y-2 ${
                  draft.items.length === 0
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                <p className="text-xs leading-relaxed">{draft.sourceNote}</p>
                {isLoadingPhoto && photoRetryMessage && (
                  <p className="text-xs font-medium text-amber-900 inline-flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>{photoRetryMessage}</span>
                  </p>
                )}
                {draft.items.length === 0 && (
                  <div className="flex flex-wrap gap-2">
                    {(draft.sourceUrl || draft.accessKey || urlInput.trim()) && (
                      <button
                        type="button"
                        disabled={isLoadingUrl || isLoadingPhoto}
                        onClick={() =>
                          void handleConsultUrl(
                            draft.sourceUrl || urlInput.trim() || draft.accessKey || ''
                          )
                        }
                        className="min-h-[38px] px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-800 disabled:opacity-50"
                      >
                        {isLoadingUrl ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>Consultar link novamente</span>
                      </button>
                    )}
                    {lastPhotoFile && (
                      <button
                        type="button"
                        disabled={isLoadingPhoto || isLoadingUrl}
                        onClick={handleRetryLastPhoto}
                        className="min-h-[38px] px-3 rounded-lg bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {isLoadingPhoto ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>Tentar foto novamente</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isLoadingPhoto || isLoadingUrl}
                      onClick={() => photoInputRef.current?.click()}
                      className="min-h-[38px] px-3 rounded-lg bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {isLoadingPhoto ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Camera className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isLoadingPhoto
                          ? 'Lendo com IA...'
                          : 'Tirar Foto (IA)'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isLoadingPhoto || isLoadingUrl}
                      onClick={() => galleryInputRef.current?.click()}
                      className="min-h-[38px] px-3 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-amber-100/60 disabled:opacity-50"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Importar PDF / Imagem (IA)</span>
                    </button>
                    <button
                      type="button"
                      disabled={isLoadingPhoto || isLoadingUrl}
                      onClick={handleAddEmptyLine}
                      className="min-h-[38px] px-3 rounded-lg bg-white border border-amber-300 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-amber-100/60 disabled:opacity-50"
                    >
                      <PenLine className="w-3.5 h-3.5" />
                      <span>Preencher item manualmente</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {!duplicateEntry && draft.accessKey && (
              <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Barcode className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                  <span>
                    Chave {draft.accessKey.slice(20, 22) === '55' ? 'NF-e' : 'NFC-e'} vinculada (anti-duplicidade)
                  </span>
                </span>
                <span className="font-mono text-slate-800 shrink-0">
                  ...{draft.accessKey.slice(-12)}
                </span>
              </div>
            )}

            {!duplicateEntry && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="nfce-market-name"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  {isFuelReceipt
                    ? 'Nome do Posto'
                    : isVehicleServiceReceipt
                    ? 'Oficina / Prestador'
                    : 'Nome do Estabelecimento'}
                </label>
                <input
                  id="nfce-market-name"
                  type="text"
                  required
                  value={draft.marketName}
                  onChange={(e) =>
                    setDraft({ ...draft, marketName: e.target.value })
                  }
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
              </div>

              <div>
                <label
                  htmlFor="nfce-date"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Data de Emissão
                </label>
                <input
                  id="nfce-date"
                  type="date"
                  max={getTodayISO()}
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
              </div>
            </div>

            {(totalsComparison.receiptTotal != null ||
              draft.reconciliationNote ||
              (draft.deliveryFee != null && draft.deliveryFee > 0) ||
              (draft.serviceFee != null && draft.serviceFee > 0) ||
              (draft.otherFees != null && draft.otherFees > 0) ||
              (draft.discountAmount != null && draft.discountAmount > 0)) && (
              <section
                aria-label="Conferência de totais e taxas do recibo"
                className={`p-3.5 rounded-2xl border space-y-2.5 ${
                  totalsComparison.hasSignificantDifference
                    ? 'bg-amber-50 border-amber-300'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">
                    Conferência de Totais (Itens + Taxas)
                  </span>
                  {totalsComparison.receiptTotal != null && (
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                        totalsComparison.hasSignificantDifference
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-emerald-100 text-[#059669]'
                      }`}
                    >
                      {totalsComparison.hasSignificantDifference
                        ? 'Diferença detectada'
                        : 'Valor fechado'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200/80">
                    <span className="block text-[11px] text-slate-500">
                      Soma das linhas lançadas
                    </span>
                    <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                      {formatCurrencyBR(totalsComparison.itemsAndFeesTotal)}
                    </span>
                  </div>
                  {totalsComparison.receiptTotal != null && (
                    <div className="p-2.5 rounded-xl bg-white border border-slate-200/80">
                      <span className="block text-[11px] text-slate-500">
                        Total pago no recibo
                      </span>
                      <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                        {formatCurrencyBR(totalsComparison.receiptTotal)}
                      </span>
                    </div>
                  )}
                </div>

                {((draft.deliveryFee != null && draft.deliveryFee > 0) ||
                  (draft.serviceFee != null && draft.serviceFee > 0) ||
                  (draft.otherFees != null && draft.otherFees > 0) ||
                  (draft.discountAmount != null && draft.discountAmount > 0)) && (
                  <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-700">
                    {draft.subtotalAmount != null && draft.subtotalAmount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono tabular-nums">
                        Subtotal: {formatCurrencyBR(draft.subtotalAmount)}
                      </span>
                    )}
                    {draft.deliveryFee != null && draft.deliveryFee > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono tabular-nums">
                        Frete lido: {formatCurrencyBR(draft.deliveryFee)}
                      </span>
                    )}
                    {draft.serviceFee != null && draft.serviceFee > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono tabular-nums">
                        Taxa conv.: {formatCurrencyBR(draft.serviceFee)}
                      </span>
                    )}
                    {draft.otherFees != null && draft.otherFees > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono tabular-nums">
                        Outras taxas: {formatCurrencyBR(draft.otherFees)}
                      </span>
                    )}
                    {draft.discountAmount != null && draft.discountAmount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono tabular-nums">
                        Desconto: -{formatCurrencyBR(draft.discountAmount)}
                      </span>
                    )}
                  </div>
                )}

                {draft.reconciliationNote && (
                  <p className="text-[11px] text-slate-700 leading-relaxed bg-white/80 border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                    {draft.reconciliationNote}
                  </p>
                )}

                {totalsComparison.hasSignificantDifference &&
                  totalsComparison.receiptTotal != null && (
                    <div
                      role="alert"
                      className="p-2.5 rounded-xl bg-amber-100/70 border border-amber-300 space-y-2 text-xs text-amber-950"
                    >
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <p className="leading-relaxed">
                          {totalsComparison.difference > 0 ? (
                            <>
                              Faltam{' '}
                              <strong className="font-mono tabular-nums">
                                {formatCurrencyBR(totalsComparison.difference)}
                              </strong>{' '}
                              para fechar com o total final pago no recibo (ex.: frete ou taxa de conveniência). Confira antes de salvar ou adicione a diferença abaixo:
                            </>
                          ) : (
                            <>
                              As linhas somam{' '}
                              <strong className="font-mono tabular-nums">
                                {formatCurrencyBR(
                                  Math.abs(totalsComparison.difference)
                                )}
                              </strong>{' '}
                              a mais do que o total final pago no recibo (ex.: desconto ou cupom).
                            </>
                          )}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {totalsComparison.difference > 0 ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleAddFeeLine(
                                  'delivery',
                                  totalsComparison.difference
                                )
                              }
                              className="min-h-[34px] px-2.5 rounded-lg bg-white border border-amber-300 text-amber-950 text-[11px] font-semibold hover:bg-amber-50 inline-flex items-center gap-1"
                            >
                              <Plus className="w-3 h-3" />
                              <span>
                                Frete (+
                                {formatCurrencyBR(totalsComparison.difference)})
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleAddFeeLine(
                                  'service',
                                  totalsComparison.difference
                                )
                              }
                              className="min-h-[34px] px-2.5 rounded-lg bg-white border border-amber-300 text-amber-950 text-[11px] font-semibold hover:bg-amber-50 inline-flex items-center gap-1"
                            >
                              <Plus className="w-3 h-3" />
                              <span>
                                Taxa de conveniência (+
                                {formatCurrencyBR(totalsComparison.difference)})
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleAddFeeLine(
                                  'other',
                                  totalsComparison.difference
                                )
                              }
                              className="min-h-[34px] px-2.5 rounded-lg bg-white border border-amber-300 text-amber-950 text-[11px] font-semibold hover:bg-amber-50 inline-flex items-center gap-1"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Outra taxa</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              handleAddFeeLine(
                                'discount',
                                Math.abs(totalsComparison.difference)
                              )
                            }
                            className="min-h-[34px] px-2.5 rounded-lg bg-white border border-amber-300 text-amber-950 text-[11px] font-semibold hover:bg-amber-50 inline-flex items-center gap-1"
                          >
                            <Plus className="w-3 h-3" />
                            <span>
                              Adicionar Desconto (-
                              {formatCurrencyBR(
                                Math.abs(totalsComparison.difference)
                              )}
                              )
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
              </section>
            )}

            {showVehicleAssignment && (
              <section className="p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Car className="w-4 h-4 text-[#059669] shrink-0" />
                    <h3 className="text-xs font-bold text-slate-900">
                      {isFuelReceipt
                        ? 'Qual veículo foi abastecido?'
                        : 'Veículo atendido / identificado'}
                    </h3>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#059669]">
                    {isFuelReceipt ? (
                      <Fuel className="w-3 h-3" />
                    ) : (
                      <Wrench className="w-3 h-3" />
                    )}
                    <span>
                      {isFuelReceipt ? 'Nota de Posto' : 'Serviço / Manutenção'}
                    </span>
                  </span>
                </div>

                {(draft.detectedVehiclePlate ||
                  draft.detectedVehicleModel ||
                  (draft.detectedOdometerKm != null &&
                    draft.detectedOdometerKm > 0)) && (
                  <p className="text-[11px] text-emerald-900 bg-white/80 border border-emerald-200/80 rounded-lg px-2.5 py-1.5">
                    Detectado na nota:{' '}
                    {[
                      draft.detectedVehicleModel,
                      draft.detectedVehiclePlate
                        ? `Placa ${draft.detectedVehiclePlate}`
                        : null,
                      draft.detectedOdometerKm
                        ? `${draft.detectedOdometerKm.toLocaleString('pt-BR')} km`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}

                {householdVehicles.length === 0 ? (
                  <p className="text-xs text-slate-600 bg-white/80 border border-emerald-200 rounded-xl px-3 py-2">
                    Nenhum veículo cadastrado nesta casa ainda. Cadastre um carro na aba Veículos para vincular esta nota ao histórico automotivo.
                  </p>
                ) : (
                  <div
                    className="flex flex-wrap gap-2"
                    role="group"
                    aria-label="Selecionar veículo da casa"
                  >
                    {householdVehicles.map((vehicle) => {
                      const isSelected = vehicle.id === selectedVehicle?.id;
                      return (
                        <button
                          key={vehicle.id}
                          type="button"
                          onClick={() => setSelectedVehicleId(vehicle.id)}
                          className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all inline-flex items-center gap-1.5 ${
                            isSelected
                              ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <Car className="w-3.5 h-3.5 shrink-0" />
                          <span>{vehicle.name}</span>
                          {vehicle.plate && (
                            <span
                              className={`text-[10px] font-mono ${
                                isSelected ? 'text-slate-300' : 'text-slate-400'
                              }`}
                            >
                              ({vehicle.plate})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="nfce-fuel-odometer"
                    className="block text-[11px] font-semibold text-slate-700 mb-1"
                  >
                    {isFuelReceipt
                      ? 'Odômetro atual (km) — opcional para calcular km/L'
                      : 'Odômetro registrado na nota (km) — atualiza o veículo'}
                  </label>
                  <input
                    id="nfce-fuel-odometer"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    value={fuelOdometerInput}
                    onChange={(e) => setFuelOdometerInput(e.target.value)}
                    placeholder="Ex.: 82940"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-emerald-200 bg-white text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                  />
                </div>

                {!isFuelReceipt && isVehicleServiceReceipt && (
                  <label className="flex items-start gap-2.5 pt-0.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={createMaintenanceEntry}
                      onChange={(e) => {
                        setMaintenanceCheckboxTouched(true);
                        setCreateMaintenanceEntry(e.target.checked);
                      }}
                      className="w-4 h-4 accent-[#059669] rounded shrink-0 mt-0.5"
                    />
                    <span className="text-xs text-slate-700 leading-snug">
                      Criar registro automático em <strong>Veículos → Óleo e Revisões</strong> com sugestão de próxima troca (sem duplicar em Finanças)
                    </span>
                  </label>
                )}
              </section>
            )}

            {/* Group 1: Recognized Pantry Items */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#059669]" />
                  <h3 className="text-xs font-bold text-slate-900">
                    Itens Reconhecidos da Despensa ({recognizedLines.length})
                  </h3>
                </div>
                <span className="text-[11px] font-semibold text-[#059669]">
                  Repor Estoque
                </span>
              </div>

              {recognizedLines.length === 0 ? (
                <p className="text-xs text-slate-500 py-1">
                  Nenhum item desta nota corresponde a itens já cadastrados na despensa.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {recognizedLines.map((line) => {
                    const isRestock = line.triageAction === 'restock';
                    return (
                      <div
                        key={line.id}
                        className={`p-3 rounded-xl border space-y-2.5 transition-colors ${
                          isRestock
                            ? 'bg-emerald-50/40 border-emerald-200'
                            : 'bg-slate-50 border-slate-200 opacity-75'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isRestock}
                            onChange={(e) =>
                              handleUpdateLine(line.id, {
                                triageAction: e.target.checked
                                  ? 'restock'
                                  : 'casual',
                              })
                            }
                            aria-label={`Repor ${line.rawName}`}
                            className="w-5 h-5 accent-[#059669] rounded shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <span className="block text-xs sm:text-sm font-bold text-slate-900 truncate">
                              {line.rawName}
                            </span>
                            {line.code && (
                              <span className="block text-[11px] font-mono text-slate-500">
                                Cód./EAN: {line.code}
                              </span>
                            )}
                            <select
                              value={line.matchedItemId ?? ''}
                              onChange={(e) => {
                                const found = pantryItems.find(
                                  (p) => p.id === e.target.value
                                );
                                handleUpdateLine(line.id, {
                                  matchedItemId: e.target.value || null,
                                  category: found
                                    ? found.category
                                    : line.category,
                                  unit: found ? found.unit : line.unit,
                                  triageAction: found ? 'restock' : 'casual',
                                });
                              }}
                              aria-label="Item vinculado na despensa"
                              className="mt-1 w-full min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#059669]"
                            >
                              {pantryItems.map((p) => (
                                <option key={p.id} value={p.id}>
                                  Repor Estoque: {p.name}
                                </option>
                              ))}
                              <option value="">
                                Desvincular (mover para fora da rotina)
                              </option>
                            </select>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(line.id)}
                            aria-label="Remover linha"
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-[#EF4444] hover:bg-red-50 shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {renderCategoryQuickPicker(line)}

                        {renderQuantityAndPriceInputs(
                          line,
                          pantryItems.find((p) => p.id === line.matchedItemId) ??
                            null
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Group 2: New / Out-of-Routine Items */}
            <section className="space-y-2.5 pt-2 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-[#F59E0B]" />
                  <h3 className="text-xs font-bold text-slate-900">
                    Itens Novos / Fora da Rotina ({outOfRoutineLines.length})
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleAddFeeLine('delivery')}
                    className="min-h-[32px] px-2 rounded-lg text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Frete</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddFeeLine('service')}
                    className="min-h-[32px] px-2 rounded-lg text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Taxa conv.</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddEmptyLine}
                    className="min-h-[32px] px-2.5 rounded-lg text-xs font-semibold text-[#059669] hover:bg-emerald-50 flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar linha</span>
                  </button>
                </div>
              </div>

              {outOfRoutineLines.length === 0 ? (
                <p className="text-xs text-slate-500 py-1">
                  Nenhum item novo fora da rotina nesta nota.
                </p>
              ) : (
                <div className="space-y-3">
                  {outOfRoutineLines.map((line) => (
                    <div
                      key={line.id}
                      className={`p-3 rounded-xl border space-y-2.5 transition-colors ${
                        line.triageAction === 'ignore'
                          ? 'bg-red-50/40 border-red-200/70'
                          : line.triageAction === 'add_routine'
                          ? 'bg-emerald-50/40 border-emerald-200'
                          : line.lineKind === 'fee' ||
                            line.lineKind === 'adjustment'
                          ? 'bg-slate-50 border-slate-300'
                          : line.lineKind === 'discount'
                          ? 'bg-emerald-50/30 border-emerald-200'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      {(line.lineKind === 'fee' ||
                        line.lineKind === 'adjustment' ||
                        line.lineKind === 'discount') && (
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md ${
                              line.lineKind === 'discount'
                                ? 'bg-emerald-100 text-[#059669]'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {line.lineKind === 'discount'
                              ? 'Desconto do recibo'
                              : line.lineKind === 'adjustment'
                              ? 'Diferença / Taxa ajustada'
                              : 'Frete / Taxa do recibo'}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={line.rawName}
                          onChange={(e) => {
                            const nextRaw = e.target.value;
                            const patch: Partial<NfceDraftItem> = {
                              rawName: nextRaw,
                            };
                            if (!manualCategoryLineIds[line.id] && nextRaw.trim()) {
                              patch.category = inferCategoryFromName(
                                nextRaw,
                                draft?.marketName || '',
                                mergedCategories
                              );
                            }
                            handleUpdateLine(line.id, patch);
                          }}
                          placeholder="Descrição do produto na nota"
                          className="flex-1 min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-xs sm:text-sm font-semibold text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveLine(line.id)}
                          aria-label="Remover linha"
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-[#EF4444] hover:bg-red-50 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {line.code && (
                        <span className="block text-[11px] font-mono text-slate-500">
                          Cód./EAN: {line.code}
                        </span>
                      )}

                      {renderTriageSelector(line)}

                      <p className="text-[11px] text-slate-500">
                        {line.triageAction === 'casual' &&
                          'Compra avulsa: contabiliza o gasto no mercado sem ir para a despensa.'}
                        {line.triageAction === 'add_routine' &&
                          'Incluir na rotina: cria o item na despensa e passa a prever reposição.'}
                        {line.triageAction === 'ignore' &&
                          'Sempre ignorar: entra na lista de exclusão permanente nas próximas notas.'}
                      </p>

                      {line.triageAction !== 'ignore' &&
                        renderCategoryQuickPicker(line)}

                      {line.triageAction !== 'ignore' &&
                        renderQuantityAndPriceInputs(line)}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Auto-Ignored Items */}
            {autoIgnoredLines.length > 0 && (
              <section className="pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowAutoIgnored((prev) => !prev)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-slate-100 text-xs font-semibold text-slate-700 flex items-center justify-between"
                >
                  <span className="flex items-center gap-2">
                    <Ban className="w-3.5 h-3.5 text-slate-500" />
                    <span>
                      Ignorados automaticamente ({autoIgnoredLines.length})
                    </span>
                  </span>
                  {showAutoIgnored ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>

                {showAutoIgnored && (
                  <div className="mt-2 space-y-2">
                    {autoIgnoredLines.map((line) => (
                      <div
                        key={line.id}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-700 block truncate">
                            {line.rawName}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Na lista de exclusão permanente
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateLine(line.id, {
                              autoIgnored: false,
                              triageAction: 'casual',
                            })
                          }
                          className="min-h-[34px] px-2.5 rounded-lg bg-white border border-slate-300 text-slate-700 font-semibold shrink-0 hover:bg-slate-100"
                        >
                          Reclassificar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
              </>
            )}
          </div>
        )
      )}
    </BottomSheet>
  );
}
