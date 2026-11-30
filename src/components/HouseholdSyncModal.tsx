import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Database,
  HardDrive,
  RefreshCw,
  Users,
} from 'lucide-react';
import { HouseholdSyncState } from '../types';
import {
  generateInviteCode,
  isSupabaseConfigured,
  normalizeInviteCode,
  SUPABASE_SQL_SCHEMA,
} from '../services/syncService';
import { NotificationStatus } from '../utils/pantryNotifications';
import { BottomSheet } from './BottomSheet';
import { PantryAlertsCard } from './PantryAlertsCard';
import { PWAInstallModalCard } from './PWAInstallPrompt';

interface HouseholdSyncModalProps {
  open: boolean;
  onClose: () => void;
  syncState: HouseholdSyncState;
  isSyncing: boolean;
  syncError?: string | null;
  syncWarning?: string | null;
  notificationStatus: NotificationStatus;
  urgentPantryCount: number;
  onEnablePantryAlerts: () => void | Promise<void>;
  onTestPantryAlerts?: () => void | Promise<void>;
  onInstalledToast?: (msg: string) => void;
  onConnectHousehold: (inviteCode: string, memberName: string) => Promise<void>;
  onDisconnectHousehold: () => void;
  onForceRefresh: () => Promise<void>;
}

export function HouseholdSyncModal({
  open,
  onClose,
  syncState,
  isSyncing,
  syncError,
  syncWarning,
  notificationStatus,
  urgentPantryCount,
  onEnablePantryAlerts,
  onTestPantryAlerts,
  onInstalledToast,
  onConnectHousehold,
  onDisconnectHousehold,
  onForceRefresh,
}: HouseholdSyncModalProps) {
  const [memberName, setMemberName] = useState(syncState.memberName || 'Você');
  const [inviteInput, setInviteInput] = useState(syncState.inviteCode || '');
  const [showSql, setShowSql] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const supabaseReady = isSupabaseConfigured();

  const handleCreateNewCode = async () => {
    setErrorMsg(null);
    const code = generateInviteCode();
    setInviteInput(code);
    try {
      await onConnectHousehold(code, memberName.trim() || 'Você');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Falha ao criar casa compartilhada.'
      );
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const normalized = normalizeInviteCode(inviteInput);
    if (!normalized) {
      setErrorMsg('Digite um código de convite (ex.: CASA-4829).');
      return;
    }
    try {
      await onConnectHousehold(normalized, memberName.trim() || 'Você');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível entrar na casa.'
      );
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

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SQL_SCHEMA);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Casa Compartilhada / Sincronizar"
      subtitle={
        supabaseReady
          ? 'Supabase ativo para sincronização em tempo real entre celulares'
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

        {/* Member Name & Invite Form */}
        <form onSubmit={handleJoinSubmit} className="space-y-3">
          <div>
            <label
              htmlFor="sync-member-name"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Seu nome (aparece no histórico da casa)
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
              htmlFor="sync-invite-code"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Código de Convite da Casa
            </label>
            <div className="flex gap-2">
              <input
                id="sync-invite-code"
                type="text"
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                placeholder="Ex.: CASA-4829"
                className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-300 font-mono text-sm uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
              <button
                type="submit"
                disabled={isSyncing}
                className="min-h-[44px] px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {isSyncing ? 'Conectando...' : 'Entrar'}
              </button>
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs font-medium text-[#EF4444]">{errorMsg}</p>
          )}
        </form>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={isSyncing}
            onClick={handleCreateNewCode}
            className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50 active:scale-[0.98] transition-all"
          >
            <Users className="w-4 h-4 text-[#059669]" />
            <span>Gerar novo código de casa</span>
          </button>

          {supabaseReady && syncState.householdId && (
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => onForceRefresh()}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          )}
        </div>

        {syncState.inviteCode && (
          <button
            type="button"
            onClick={() => {
              onDisconnectHousehold();
              setInviteInput('');
            }}
            className="w-full min-h-[40px] rounded-xl text-xs font-semibold text-slate-500 hover:text-[#EF4444] hover:bg-red-50 transition-colors"
          >
            Desvincular código desta casa
          </button>
        )}

        <div className="border-t border-slate-200 pt-3 space-y-2.5">
          <PWAInstallModalCard onInstalledToast={onInstalledToast} />
          <PantryAlertsCard
            status={notificationStatus}
            urgentCount={urgentPantryCount}
            onEnableAlerts={onEnablePantryAlerts}
            onTestAlerts={onTestPantryAlerts}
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
                  Tabelas: households, items, purchase_history, price_records, ignored_items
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
