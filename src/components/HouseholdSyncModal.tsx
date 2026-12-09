import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Crown,
  Database,
  Eye,
  EyeOff,
  HardDrive,
  Home,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { HouseholdSyncState, LinkedHousehold } from '../types';
import {
  DEFAULT_INITIAL_PIN,
  generateInviteCode,
  isDefaultInitialPin,
  isSupabaseConfigured,
  isValidPin,
  normalizeInviteCode,
  sanitizePinInput,
  SUPABASE_SQL_SCHEMA,
} from '../services/syncService';
import { NotificationStatus } from '../utils/pantryNotifications';
import { UrgentVehicleAlertItem } from '../utils/vehicles';
import { PremiumTriggerReason } from '../hooks/useSubscription';
import { BottomSheet } from './BottomSheet';
import { PantryAlertsCard } from './PantryAlertsCard';
import { PWAInstallModalCard } from './PWAInstallPrompt';

interface HouseholdSyncModalProps {
  open: boolean;
  onClose: () => void;
  syncState: HouseholdSyncState;
  linkedHouseholds: LinkedHousehold[];
  initialAddMode?: 'join' | 'create' | null;
  isPremium?: boolean;
  onRequirePremium?: (reason: PremiumTriggerReason) => void;
  isSyncing: boolean;
  syncError?: string | null;
  syncWarning?: string | null;
  notificationStatus: NotificationStatus;
  urgentPantryCount: number;
  vehicleAlerts?: UrgentVehicleAlertItem[];
  onEnablePantryAlerts: () => void | Promise<void>;
  onTestPantryAlerts?: () => void | Promise<void>;
  onOpenVehicles?: () => void;
  onInstalledToast?: (msg: string) => void;
  onConnectHousehold: (params: {
    inviteCode: string;
    accessPin: string;
    memberName: string;
    label?: string;
    mode: 'join' | 'create';
  }) => Promise<void>;
  onSwitchLinkedHousehold: (house: LinkedHousehold) => Promise<void>;
  onRenameLinkedHousehold: (householdId: string, newLabel: string) => void;
  onUnlinkLinkedHousehold: (householdId: string) => void;
  onUpdateHouseholdPin: (newPin: string) => Promise<void>;
  onDisconnectHousehold: () => void;
  onForceRefresh: () => Promise<void>;
}

export function HouseholdSyncModal({
  open,
  onClose,
  syncState,
  linkedHouseholds,
  initialAddMode = null,
  isPremium = false,
  onRequirePremium,
  isSyncing,
  syncError,
  syncWarning,
  notificationStatus,
  urgentPantryCount,
  vehicleAlerts = [],
  onEnablePantryAlerts,
  onTestPantryAlerts,
  onOpenVehicles,
  onInstalledToast,
  onConnectHousehold,
  onSwitchLinkedHousehold,
  onRenameLinkedHousehold,
  onUnlinkLinkedHousehold,
  onUpdateHouseholdPin,
  onDisconnectHousehold,
  onForceRefresh,
}: HouseholdSyncModalProps) {
  const isConnected = Boolean(syncState.inviteCode);
  const currentPin = syncState.accessPin?.trim() || '';

  const [memberName, setMemberName] = useState(syncState.memberName || 'Você');
  const [houseLabelInput, setHouseLabelInput] = useState('');
  const [inviteInput, setInviteInput] = useState('');
  const [joinPinInput, setJoinPinInput] = useState('');
  const [showJoinPin, setShowJoinPin] = useState(false);

  // Create new household flow
  const [pendingCreateCode, setPendingCreateCode] = useState<string | null>(
    null
  );

  // Rename linked household inline
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [editingLabelValue, setEditingLabelValue] = useState('');

  // Connected household PIN management
  const [showCurrentPin, setShowCurrentPin] = useState(false);
  const [editingPinOpen, setEditingPinOpen] = useState(false);
  const [newPinInput, setNewPinInput] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);
  const [isSavingPin, setIsSavingPin] = useState(false);
  const [pinFeedback, setPinFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Collapsible switch-house form when already connected
  const [showSwitchForm, setShowSwitchForm] = useState(
    !isConnected || Boolean(initialAddMode)
  );
  const [showSql, setShowSql] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const supabaseReady = isSupabaseConfigured();

  useEffect(() => {
    if (!open) return;
    setMemberName(syncState.memberName || 'Você');
    setHouseLabelInput('');
    setErrorMsg(null);
    setPinFeedback(null);
    setJoinPinInput('');
    setEditingLabelId(null);
    setEditingLabelValue('');
    setShowCurrentPin(false);
    setEditingPinOpen(Boolean(syncState.inviteCode && !syncState.accessPin));
    setNewPinInput('');

    if (initialAddMode === 'create') {
      setPendingCreateCode(generateInviteCode());
      setShowSwitchForm(true);
    } else if (initialAddMode === 'join') {
      setPendingCreateCode(null);
      setShowSwitchForm(true);
    } else {
      setPendingCreateCode(null);
      setShowSwitchForm(!syncState.inviteCode);
    }
  }, [
    open,
    syncState.inviteCode,
    syncState.accessPin,
    syncState.memberName,
    initialAddMode,
  ]);

  const reachedFreeHouseLimit = !isPremium && linkedHouseholds.length >= 1;

  const handleStartCreateFlow = () => {
    if (!isPremium && onRequirePremium) {
      onRequirePremium('multi_house');
      return;
    }
    setErrorMsg(null);
    const code = generateInviteCode();
    setPendingCreateCode(code);
    setShowSwitchForm(true);
  };

  const handleStartJoinFlow = () => {
    if (reachedFreeHouseLimit && onRequirePremium) {
      onRequirePremium('multi_house');
      return;
    }
    setPendingCreateCode(null);
    setErrorMsg(null);
    setShowSwitchForm(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingCreateCode) return;
    setErrorMsg(null);

    try {
      await onConnectHousehold({
        inviteCode: pendingCreateCode,
        accessPin: DEFAULT_INITIAL_PIN,
        memberName: memberName.trim() || 'Você',
        label: houseLabelInput.trim() || undefined,
        mode: 'create',
      });
      setPendingCreateCode(null);
      setHouseLabelInput('');
      setShowSwitchForm(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Falha ao criar casa compartilhada.'
      );
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const normalized = normalizeInviteCode(inviteInput);
    if (!normalized) {
      setErrorMsg('Digite o código da casa (ex.: CASA-X9K4M2).');
      return;
    }

    const cleanPin = sanitizePinInput(joinPinInput);
    if (!isValidPin(cleanPin)) {
      setErrorMsg('Digite o PIN da casa (4 a 6 números) para entrar.');
      return;
    }

    try {
      await onConnectHousehold({
        inviteCode: normalized,
        accessPin: cleanPin,
        memberName: memberName.trim() || 'Você',
        label: houseLabelInput.trim() || undefined,
        mode: 'join',
      });
      setInviteInput('');
      setJoinPinInput('');
      setHouseLabelInput('');
      setShowSwitchForm(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível entrar na casa.'
      );
    }
  };

  const handleSaveUpdatedPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinFeedback(null);
    const cleanPin = sanitizePinInput(newPinInput);
    if (!isValidPin(cleanPin)) {
      setPinFeedback({
        type: 'err',
        text: 'Informe um PIN numérico de 4 a 6 dígitos.',
      });
      return;
    }

    setIsSavingPin(true);
    try {
      await onUpdateHouseholdPin(cleanPin);
      setNewPinInput('');
      setEditingPinOpen(false);
      setPinFeedback({
        type: 'ok',
        text: 'PIN atualizado e sincronizado no Supabase!',
      });
    } catch (err) {
      setPinFeedback({
        type: 'err',
        text:
          err instanceof Error ? err.message : 'Não foi possível salvar o PIN.',
      });
    } finally {
      setIsSavingPin(false);
    }
  };

  const handleCopyCode = async () => {
    if (!syncState.inviteCode) return;
    try {
      await navigator.clipboard.writeText(syncState.inviteCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyInvite = async () => {
    if (!syncState.inviteCode) return;
    const appLink =
      typeof window !== 'undefined' ? window.location.origin : '';
    const pinLine = currentPin
      ? `PIN de acesso: ${currentPin}`
      : 'PIN de acesso: (defina um PIN antes de compartilhar)';

    const message = [
      'Entre na nossa casa no Repõe Aí para sincronizarmos despensa, compras e finanças em tempo real:',
      appLink ? `Link: ${appLink}` : null,
      `Código da Casa: ${syncState.inviteCode}`,
      pinLine,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(message);
      setCopiedInvite(true);
      onInstalledToast?.(
        currentPin
          ? 'Convite com link, código e PIN copiado para o WhatsApp!'
          : 'Convite copiado! Defina um PIN para proteger o acesso.'
      );
      setTimeout(() => setCopiedInvite(false), 2400);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SQL_SCHEMA);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const maskedPin = currentPin
    ? '•'.repeat(Math.max(4, currentPin.length))
    : 'Não definido';

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Casa Compartilhada / Sincronizar"
      subtitle={
        supabaseReady
          ? 'Sincronização em tempo real protegida por código e PIN'
          : 'Modo local ativo (configure o Supabase para sincronizar na nuvem)'
      }
    >
      <div className="space-y-4">
        {/* Connection Status Card */}
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {supabaseReady && syncState.householdId ? (
                <Cloud className="w-4 h-4 text-[#059669]" />
              ) : (
                <HardDrive className="w-4 h-4 text-slate-600" />
              )}
              <span className="text-sm font-bold text-slate-900">
                {supabaseReady && syncState.householdId
                  ? 'Sincronizado em tempo real'
                  : 'Modo local (este aparelho)'}
              </span>
            </div>
            {syncState.inviteCode && (
              <button
                type="button"
                onClick={handleCopyCode}
                className="min-h-[34px] px-2.5 rounded-lg bg-white border border-slate-200 text-xs font-mono font-bold text-slate-800 flex items-center gap-1.5 hover:bg-slate-100"
              >
                <span>{syncState.inviteCode}</span>
                {copiedCode ? (
                  <Check className="w-3.5 h-3.5 text-[#059669]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>
            )}
          </div>

          <p className="text-xs text-slate-600">
            {syncState.lastUpdatedBy
              ? `Última alteração por ${syncState.lastUpdatedBy}${
                  syncState.lastUpdatedAt
                    ? ` em ${new Date(syncState.lastUpdatedAt).toLocaleString(
                        'pt-BR',
                        {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        }
                      )}`
                    : ''
                }`
              : 'Alterações registradas automaticamente neste dispositivo.'}
          </p>

          {!supabaseReady && (
            <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200/80 rounded-xl px-3 py-2">
              As variáveis <span className="font-mono">VITE_SUPABASE_URL</span> e{' '}
              <span className="font-mono">VITE_SUPABASE_ANON_KEY</span> não
              estão definidas neste ambiente. O app segue operando normalmente em{' '}
              <strong>Modo local</strong> com código de casa simulado.
            </p>
          )}

          {syncError && (
            <p className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {syncError}
            </p>
          )}

          {syncWarning && !syncError && (
            <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              {syncWarning}
            </p>
          )}
        </div>

        {/* Linked Households Manager on this Device */}
        {linkedHouseholds.length > 0 && (
          <section className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Home className="w-4 h-4 text-[#059669]" />
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                  Minhas Casas neste Aparelho ({linkedHouseholds.length})
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleStartJoinFlow}
                  className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 text-slate-800 border border-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-slate-200"
                >
                  <Plus className="w-3.5 h-3.5 text-[#059669]" />
                  <span>+ Entrar em Outra Casa</span>
                </button>
                <button
                  type="button"
                  onClick={handleStartCreateFlow}
                  className="min-h-[32px] px-2.5 rounded-lg bg-emerald-50 text-[#059669] border border-emerald-200 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-emerald-100"
                >
                  {!isPremium ? (
                    <Crown className="w-3.5 h-3.5" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>+ Criar Nova Casa</span>
                </button>
              </div>
            </div>

            {!isPremium && (
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <span>
                  Plano Grátis: limite de 1 casa/residência neste aparelho.
                </span>
                {onRequirePremium && (
                  <button
                    type="button"
                    onClick={() => onRequirePremium('multi_house')}
                    className="font-bold text-[#059669] hover:text-emerald-800 inline-flex items-center gap-1"
                  >
                    <Crown className="w-3 h-3" />
                    <span>Liberar casas ilimitadas</span>
                  </button>
                )}
              </div>
            )}

            <div className="space-y-2">
              {linkedHouseholds.map((house) => {
                const isActive = syncState.householdId
                  ? syncState.householdId === house.id
                  : Boolean(
                      syncState.inviteCode &&
                        `local-${syncState.inviteCode}` === house.id
                    );
                const isEditingLabel = editingLabelId === house.id;

                return (
                  <div
                    key={house.id}
                    className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                      isActive
                        ? 'bg-emerald-50/70 border-emerald-300'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      {isEditingLabel ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editingLabelValue}
                            onChange={(e) =>
                              setEditingLabelValue(e.target.value)
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                onRenameLinkedHousehold(
                                  house.id,
                                  editingLabelValue
                                );
                                setEditingLabelId(null);
                              }
                            }}
                            placeholder="Ex.: Casa Cidade"
                            autoFocus
                            className="min-w-0 flex-1 min-h-[34px] px-2.5 rounded-lg border border-[#10B981] bg-white text-xs font-semibold text-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              onRenameLinkedHousehold(
                                house.id,
                                editingLabelValue
                              );
                              setEditingLabelId(null);
                            }}
                            className="min-h-[34px] px-2.5 rounded-lg bg-[#059669] text-white text-xs font-semibold"
                          >
                            Salvar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingLabelId(null)}
                            aria-label="Cancelar"
                            className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-300 bg-white text-slate-500 flex items-center justify-center"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                            {house.label}
                          </span>
                          <span className="text-[11px] font-mono text-slate-500">
                            {house.invite_code}
                          </span>
                          {isActive && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                              Ativa
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {!isEditingLabel && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isActive && (
                          <button
                            type="button"
                            disabled={isSyncing}
                            onClick={async () => {
                              await onSwitchLinkedHousehold(house);
                              onClose();
                            }}
                            className="min-h-[34px] px-2.5 rounded-lg bg-[#059669] text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                          >
                            Alternar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLabelId(house.id);
                            setEditingLabelValue(
                              house.label === house.invite_code
                                ? ''
                                : house.label
                            );
                          }}
                          title="Editar apelido da casa"
                          aria-label={`Renomear ${house.label}`}
                          className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 flex items-center justify-center"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onUnlinkLinkedHousehold(house.id)}
                          title="Remover casa deste aparelho"
                          aria-label={`Remover ${house.label}`}
                          className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-[#DC2626] hover:border-red-200 hover:bg-red-50 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Connected Household PIN Management & Invite Card */}
        {isConnected && (
          <section className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0" />
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                  Segurança e Convite da Casa
                </h3>
              </div>

              <button
                type="button"
                onClick={handleCopyInvite}
                className="min-h-[38px] px-3 rounded-xl bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all"
              >
                {copiedInvite ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Convite copiado!</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Copiar Convite</span>
                  </>
                )}
              </button>
            </div>

            {(!currentPin || isDefaultInitialPin(currentPin)) && (
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 leading-relaxed">
                {isDefaultInitialPin(currentPin)
                  ? 'Esta casa ainda está com o PIN inicial padrão (0000). Defina um PIN pessoal de 4 dígitos para proteger os dados.'
                  : 'Esta casa ainda não tem um PIN de segurança cadastrado. Defina um PIN de 4 a 6 dígitos abaixo para impedir acessos não autorizados.'}
              </p>
            )}

            <div className="p-3 rounded-xl bg-white border border-emerald-200/80 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="block text-[11px] font-medium text-slate-500">
                  PIN de Acesso Atual
                </span>
                <span className="font-mono text-base font-bold tracking-widest text-slate-900">
                  {currentPin
                    ? showCurrentPin
                      ? currentPin
                      : maskedPin
                    : 'Não definido'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {currentPin && (
                  <button
                    type="button"
                    onClick={() => setShowCurrentPin((prev) => !prev)}
                    className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100"
                    aria-label={showCurrentPin ? 'Ocultar PIN' : 'Mostrar PIN'}
                  >
                    {showCurrentPin ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Ocultar</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Mostrar</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setEditingPinOpen((prev) => !prev);
                    setPinFeedback(null);
                  }}
                  className="min-h-[38px] px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[#059669] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-100"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{currentPin ? 'Alterar PIN' : 'Definir PIN'}</span>
                </button>
              </div>
            </div>

            {editingPinOpen && (
              <form
                onSubmit={handleSaveUpdatedPin}
                className="pt-1 space-y-2"
              >
                <label
                  htmlFor="update-household-pin"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {currentPin ? 'Novo PIN (4 a 6 números)' : 'Criar PIN (4 a 6 números)'}
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      id="update-household-pin"
                      type={showNewPin ? 'text' : 'password'}
                      inputMode="numeric"
                      pattern="[0-9]{4,6}"
                      maxLength={6}
                      value={newPinInput}
                      onChange={(e) =>
                        setNewPinInput(sanitizePinInput(e.target.value))
                      }
                      placeholder="Ex.: 4829"
                      className="w-full min-h-[42px] pl-3 pr-10 rounded-xl border border-slate-300 bg-white font-mono text-sm tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPin((prev) => !prev)}
                      aria-label={showNewPin ? 'Ocultar novo PIN' : 'Mostrar novo PIN'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-slate-700"
                    >
                      {showNewPin ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={isSavingPin || !isValidPin(newPinInput)}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 shrink-0"
                  >
                    {isSavingPin ? 'Salvando...' : 'Salvar PIN'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  Ao salvar, apenas este aparelho permanece conectado. Todos os outros dispositivos serão desconectados automaticamente até digitarem o novo PIN.
                </p>
              </form>
            )}

            {pinFeedback && (
              <p
                className={`text-xs font-medium rounded-xl px-3 py-2 border ${
                  pinFeedback.type === 'ok'
                    ? 'bg-white border-emerald-200 text-[#059669]'
                    : 'bg-red-50 border-red-200 text-[#DC2626]'
                }`}
              >
                {pinFeedback.text}
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {supabaseReady && syncState.householdId && (
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => onForceRefresh()}
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                  />
                  <span>Atualizar dados</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (showSwitchForm && !pendingCreateCode) {
                    setShowSwitchForm(false);
                  } else {
                    handleStartJoinFlow();
                  }
                }}
                className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50"
              >
                <Users className="w-3.5 h-3.5 text-[#059669]" />
                <span>
                  {showSwitchForm && !pendingCreateCode
                    ? 'Fechar formulário'
                    : '+ Entrar em Outra Casa (Código + PIN)'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (showSwitchForm && pendingCreateCode) {
                    setPendingCreateCode(null);
                    setShowSwitchForm(false);
                  } else {
                    handleStartCreateFlow();
                  }
                }}
                className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-[#059669] text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-emerald-100"
              >
                {!isPremium ? (
                  <Crown className="w-3.5 h-3.5" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>
                  {showSwitchForm && pendingCreateCode
                    ? 'Cancelar criação'
                    : '+ Criar Nova Casa'}
                </span>
              </button>
            </div>
          </section>
        )}

        {/* Join Existing House or Create New House with Code + PIN */}
        {(!isConnected || showSwitchForm) && (
          <div className="space-y-4 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="sync-member-name"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Seu nome (histórico da casa)
                </label>
                <input
                  id="sync-member-name"
                  type="text"
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="Ex.: Ana, César..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
              </div>
              <div>
                <label
                  htmlFor="sync-house-label"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Apelido da casa (opcional)
                </label>
                <input
                  id="sync-house-label"
                  type="text"
                  value={houseLabelInput}
                  onChange={(e) => setHouseLabelInput(e.target.value)}
                  placeholder="Ex.: Casa Cidade, Casa Praia"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                />
              </div>
            </div>

            {pendingCreateCode ? (
              <form
                onSubmit={handleCreateSubmit}
                className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#059669]" />
                    <h3 className="text-sm font-bold text-slate-900">
                      + Criar Nova Casa
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingCreateCode(generateInviteCode())}
                    className="text-xs font-semibold text-[#059669] hover:text-emerald-800 inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Gerar outro</span>
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                  <span className="text-xs text-slate-500">Código gerado</span>
                  <span className="font-mono text-base font-extrabold tracking-wider text-slate-900">
                    {pendingCreateCode}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-slate-700 leading-relaxed space-y-1">
                  <p className="font-semibold text-slate-900">
                    PIN inicial padrão: <span className="font-mono">{DEFAULT_INITIAL_PIN}</span>
                  </p>
                  <p>
                    Logo após criar a casa, você definirá o seu PIN pessoal de 4 dígitos para proteger os dados contra acessos externos.
                  </p>
                </div>

                {errorMsg && (
                  <p className="text-xs font-medium text-[#EF4444]">
                    {errorMsg}
                  </p>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPendingCreateCode(null);
                      setErrorMsg(null);
                    }}
                    className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSyncing}
                    className="flex-[1.6] min-h-[44px] px-4 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {isSyncing ? 'Criando...' : '+ Criar Nova Casa'}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <form onSubmit={handleJoinSubmit} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-7">
                      <label
                        htmlFor="sync-invite-code"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Código da Casa Existente
                      </label>
                      <input
                        id="sync-invite-code"
                        type="text"
                        required
                        value={inviteInput}
                        onChange={(e) =>
                          setInviteInput(e.target.value.toUpperCase())
                        }
                        placeholder="Ex.: CASA-X9K4M2"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 font-mono text-sm uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                      />
                    </div>

                    <div className="sm:col-span-5">
                      <label
                        htmlFor="sync-join-pin"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        PIN da Casa (4 dígitos) *
                      </label>
                      <div className="relative">
                        <input
                          id="sync-join-pin"
                          type={showJoinPin ? 'text' : 'password'}
                          inputMode="numeric"
                          pattern="[0-9]{4,6}"
                          maxLength={6}
                          required
                          value={joinPinInput}
                          onChange={(e) =>
                            setJoinPinInput(sanitizePinInput(e.target.value))
                          }
                          placeholder="••••"
                          className="w-full min-h-[44px] pl-3 pr-10 rounded-xl border border-slate-300 font-mono text-sm tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowJoinPin((prev) => !prev)}
                          aria-label={showJoinPin ? 'Ocultar PIN' : 'Mostrar PIN'}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-slate-700"
                        >
                          {showJoinPin ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {errorMsg && (
                    <p className="text-xs font-medium text-[#EF4444]">
                      {errorMsg}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={
                      isSyncing ||
                      !normalizeInviteCode(inviteInput) ||
                      !isValidPin(joinPinInput)
                    }
                    className="w-full min-h-[46px] px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 active:scale-[0.98] transition-all disabled:opacity-60"
                  >
                    {isSyncing
                      ? 'Verificando código e PIN...'
                      : 'Entrar na Casa (Código + PIN)'}
                  </button>
                </form>

                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={handleStartCreateFlow}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50 active:scale-[0.98] transition-all"
                >
                  <Users className="w-4 h-4 text-[#059669]" />
                  <span>+ Criar Nova Casa</span>
                </button>
              </>
            )}
          </div>
        )}

        {syncState.inviteCode && (
          <button
            type="button"
            onClick={() => {
              onDisconnectHousehold();
              setInviteInput('');
              setJoinPinInput('');
              setPendingCreateCode(null);
            }}
            className="w-full min-h-[40px] rounded-xl text-xs font-semibold text-slate-500 hover:text-[#EF4444] hover:bg-red-50 transition-colors"
          >
            Sair desta sessão (trocar ou entrar em outra casa)
          </button>
        )}

        <div className="border-t border-slate-200 pt-3 space-y-2.5">
          <PWAInstallModalCard onInstalledToast={onInstalledToast} />
          <PantryAlertsCard
            status={notificationStatus}
            urgentCount={urgentPantryCount}
            vehicleAlerts={vehicleAlerts}
            onEnableAlerts={onEnablePantryAlerts}
            onTestAlerts={onTestPantryAlerts}
            onOpenVehicles={
              onOpenVehicles
                ? () => {
                    onClose();
                    onOpenVehicles();
                  }
                : undefined
            }
          />
        </div>

        {/* SQL Schema Drawer for Supabase Setup */}
        <div className="border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={() => setShowSql((prev) => !prev)}
            className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#059669]" />
              <span>Estrutura SQL das tabelas Supabase</span>
            </span>
            {showSql ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>

          {showSql && (
            <div className="mt-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-500">
                  Tabelas: households (com access_pin), items, purchase_history, price_records, ignored_items
                </span>
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="min-h-[34px] px-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-800"
                >
                  {copiedSql ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#10B981]" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar SQL</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-56 leading-relaxed">
                {SUPABASE_SQL_SCHEMA}
              </pre>
            </div>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
