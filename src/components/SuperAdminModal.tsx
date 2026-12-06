import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Shield,
  ShieldCheck,
  Trash2,
  UserMinus,
  Users,
} from 'lucide-react';
import { AdminHouseholdSummary, HouseholdMember } from '../types';
import {
  adminCreateHousehold,
  adminDeleteHousehold,
  adminRemoveHouseholdMember,
  adminResetHousehold,
  adminUpdateInviteCode,
  DEFAULT_INITIAL_PIN,
  generateInviteCode,
  normalizeInviteCode,
  PROTECTED_ADMIN_HOUSEHOLD_CODE,
  SUPABASE_SQL_SCHEMA,
  verifyAdminAndFetchHouseholds,
} from '../services/syncService';
import { BottomSheet } from './BottomSheet';

export type AdminMutationEvent =
  | { kind: 'rename'; householdId: string; newInviteCode: string }
  | { kind: 'reset'; householdId: string }
  | { kind: 'delete'; householdId: string }
  | { kind: 'remove_member'; householdId: string; memberId: string };

interface SuperAdminModalProps {
  open: boolean;
  onClose: () => void;
  activeHouseholdId: string | null;
  onHouseholdMutated?: (event: AdminMutationEvent) => void;
}

type ActiveHouseholdAction =
  | { kind: 'edit_code'; householdId: string; value: string }
  | { kind: 'reset'; householdId: string }
  | { kind: 'delete'; householdId: string; confirmCode: string }
  | null;

export function SuperAdminModal({
  open,
  onClose,
  activeHouseholdId,
  onHouseholdMutated,
}: SuperAdminModalProps) {
  const [secretInput, setSecretInput] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [unlockedSecret, setUnlockedSecret] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showSqlHint, setShowSqlHint] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const [households, setHouseholds] = useState<AdminHouseholdSummary[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedHouseholdId, setExpandedHouseholdId] = useState<string | null>(
    null
  );
  const [activeAction, setActiveAction] = useState<ActiveHouseholdAction>(null);
  const [pendingMemberRemoval, setPendingMemberRemoval] = useState<{
    householdId: string;
    memberId: string;
  } | null>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [createPanelOpen, setCreatePanelOpen] = useState(false);
  const [newHouseCode, setNewHouseCode] = useState('');
  const [copiedInviteHouseId, setCopiedInviteHouseId] = useState<string | null>(
    null
  );
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const resetModalState = () => {
    setSecretInput('');
    setShowSecret(false);
    setUnlockedSecret(null);
    setIsVerifying(false);
    setAuthError(null);
    setShowSqlHint(false);
    setHouseholds([]);
    setSearchQuery('');
    setExpandedHouseholdId(null);
    setActiveAction(null);
    setPendingMemberRemoval(null);
    setIsMutating(false);
    setCreatePanelOpen(false);
    setNewHouseCode('');
    setCopiedInviteHouseId(null);
    setActionFeedback(null);
  };

  useEffect(() => {
    if (!open) {
      resetModalState();
    }
  }, [open]);

  const handleClose = () => {
    resetModalState();
    onClose();
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = secretInput.trim();
    if (!trimmed) {
      setAuthError('Digite a senha mestra (admin_secret) para continuar.');
      return;
    }

    setIsVerifying(true);
    try {
      const list = await verifyAdminAndFetchHouseholds(trimmed);
      setUnlockedSecret(trimmed);
      setSecretInput('');
      setHouseholds(list);
      setActionFeedback(null);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Não foi possível autenticar como Super Admin.'
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handleRefreshHouseholds = async (secretOverride?: string) => {
    const activeSecret = secretOverride ?? unlockedSecret;
    if (!activeSecret) return;
    setIsLoadingList(true);
    try {
      const list = await verifyAdminAndFetchHouseholds(activeSecret);
      setHouseholds(list);
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Erro ao atualizar lista de casas.',
      });
    } finally {
      setIsLoadingList(false);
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

  const handleCopyHouseInvite = async (house: AdminHouseholdSummary) => {
    const appLink =
      typeof window !== 'undefined' ? window.location.origin : '';
    const message = [
      'Entre na nossa casa no Repõe Aí para sincronizarmos despensa, compras e finanças em tempo real:',
      appLink ? `Link: ${appLink}` : null,
      `Código da Casa: ${house.inviteCode}`,
      `No primeiro acesso, entre com o PIN inicial ${DEFAULT_INITIAL_PIN} — o aplicativo vai pedir para você criar seu PIN pessoal de 4 dígitos logo em seguida.`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(message);
      setCopiedInviteHouseId(house.id);
      setActionFeedback({
        type: 'ok',
        text: `Convite copiado! Mensagem pronta da casa ${house.inviteCode} copiada para a área de transferência.`,
      });
      setTimeout(() => {
        setCopiedInviteHouseId((prev) => (prev === house.id ? null : prev));
      }, 2500);
    } catch {
      setActionFeedback({
        type: 'err',
        text: 'Não foi possível copiar o convite para a área de transferência.',
      });
    }
  };

  const handleConfirmCreateHouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockedSecret) return;
    setActionFeedback(null);
    setIsMutating(true);
    try {
      const created = await adminCreateHousehold({
        adminSecret: unlockedSecret,
        inviteCode: newHouseCode.trim() || undefined,
      });
      setCreatePanelOpen(false);
      setNewHouseCode('');
      await handleRefreshHouseholds();
      setActionFeedback({
        type: 'ok',
        text: `Casa ${created.inviteCode} criada com PIN inicial padrão ${DEFAULT_INITIAL_PIN}. No 1º acesso, o morador será obrigado a definir um PIN pessoal de 4 dígitos.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Não foi possível criar a nova casa.',
      });
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmEditCode = async (house: AdminHouseholdSummary) => {
    if (!unlockedSecret || activeAction?.kind !== 'edit_code') return;
    setActionFeedback(null);
    setIsMutating(true);
    try {
      const updatedCode = await adminUpdateInviteCode({
        targetHouseholdId: house.id,
        newInviteCode: activeAction.value,
        adminSecret: unlockedSecret,
      });
      setActiveAction(null);
      await handleRefreshHouseholds();
      onHouseholdMutated?.({
        kind: 'rename',
        householdId: house.id,
        newInviteCode: updatedCode,
      });
      setActionFeedback({
        type: 'ok',
        text: `Código da casa atualizado para ${updatedCode}.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Não foi possível alterar o código da casa.',
      });
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmReset = async (house: AdminHouseholdSummary) => {
    if (!unlockedSecret) return;
    if (
      normalizeInviteCode(house.inviteCode) === PROTECTED_ADMIN_HOUSEHOLD_CODE
    ) {
      setActionFeedback({
        type: 'err',
        text: `A casa ${PROTECTED_ADMIN_HOUSEHOLD_CODE} é protegida e não pode ser resetada.`,
      });
      return;
    }
    setActionFeedback(null);
    setIsMutating(true);
    try {
      await adminResetHousehold({
        targetHouseholdId: house.id,
        targetInviteCode: house.inviteCode,
        adminSecret: unlockedSecret,
      });
      setActiveAction(null);
      await handleRefreshHouseholds();
      onHouseholdMutated?.({
        kind: 'reset',
        householdId: house.id,
      });
      setActionFeedback({
        type: 'ok',
        text: `Dados da casa ${house.inviteCode} resetados com sucesso (código mantido).`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Não foi possível resetar os dados da casa.',
      });
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmDelete = async (house: AdminHouseholdSummary) => {
    if (!unlockedSecret || activeAction?.kind !== 'delete') return;
    if (
      normalizeInviteCode(house.inviteCode) === PROTECTED_ADMIN_HOUSEHOLD_CODE
    ) {
      setActionFeedback({
        type: 'err',
        text: `A casa ${PROTECTED_ADMIN_HOUSEHOLD_CODE} é protegida e não pode ser excluída.`,
      });
      return;
    }
    if (
      normalizeInviteCode(activeAction.confirmCode) !==
      normalizeInviteCode(house.inviteCode)
    ) {
      setActionFeedback({
        type: 'err',
        text: `Digite exatamente "${house.inviteCode}" para confirmar a exclusão.`,
      });
      return;
    }

    setActionFeedback(null);
    setIsMutating(true);
    try {
      await adminDeleteHousehold({
        targetHouseholdId: house.id,
        targetInviteCode: house.inviteCode,
        adminSecret: unlockedSecret,
      });
      setActiveAction(null);
      if (expandedHouseholdId === house.id) {
        setExpandedHouseholdId(null);
      }
      await handleRefreshHouseholds();
      onHouseholdMutated?.({
        kind: 'delete',
        householdId: house.id,
      });
      setActionFeedback({
        type: 'ok',
        text: `Casa ${house.inviteCode} e todos os registros vinculados foram excluídos.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Não foi possível excluir a casa.',
      });
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmRemoveMember = async (
    house: AdminHouseholdSummary,
    member: HouseholdMember
  ) => {
    if (!unlockedSecret) return;
    setActionFeedback(null);
    setIsMutating(true);
    try {
      await adminRemoveHouseholdMember({
        targetHouseholdId: house.id,
        member,
        adminSecret: unlockedSecret,
      });
      setPendingMemberRemoval(null);
      await handleRefreshHouseholds();
      onHouseholdMutated?.({
        kind: 'remove_member',
        householdId: house.id,
        memberId: member.id,
      });
      setActionFeedback({
        type: 'ok',
        text: `Membro "${member.name}" removido da casa ${house.inviteCode}.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Não foi possível remover o membro da casa.',
      });
    } finally {
      setIsMutating(false);
    }
  };

  const filteredHouseholds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return households;
    return households.filter(
      (h) =>
        h.inviteCode.toLowerCase().includes(q) ||
        h.id.toLowerCase().includes(q) ||
        (h.lastUpdatedBy || '').toLowerCase().includes(q) ||
        h.members.some((m) => m.name.toLowerCase().includes(q))
    );
  }, [households, searchQuery]);

  const totals = useMemo(() => {
    let items = 0;
    let history = 0;
    for (const h of households) {
      items += h.itemsCount;
      history += h.purchaseHistoryCount;
    }
    return {
      houses: households.length,
      items,
      history,
    };
  }, [households]);

  const formatTimestamp = (iso: string | null) => {
    if (!iso) return 'Sem registro';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Sem registro';
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      maxWidthClass="max-w-4xl w-full"
      title="Painel Super Admin"
      subtitle={
        unlockedSecret
          ? 'Gerenciamento multi-tenant de casas e membros no Supabase'
          : 'Área restrita protegida por senha mestra (admin_secret)'
      }
    >
      {!unlockedSecret ? (
        <div className="space-y-4">
          <form onSubmit={handleUnlockSubmit} className="space-y-3.5">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Shield className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <p className="text-xs sm:text-sm font-semibold text-slate-900">
                  Autenticação de Administrador
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Informe a senha mestra configurada nas funções administrativas do Supabase para listar e gerenciar todas as casas.
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="super-admin-secret"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Senha Mestra (admin_secret)
              </label>
              <div className="relative">
                <input
                  id="super-admin-secret"
                  type={showSecret ? 'text' : 'password'}
                  autoFocus
                  required
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder="Digite a senha mestra..."
                  className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((prev) => !prev)}
                  aria-label={showSecret ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700"
                >
                  {showSecret ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {authError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-[#991B1B]"
              >
                <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                <span className="leading-relaxed font-medium">{authError}</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleClose}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isVerifying || !secretInput.trim()}
                className="flex-[1.6] min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50"
              >
                {isVerifying ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Validando...</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Desbloquear Painel</span>
                  </>
                )}
              </button>
            </div>
          </form>

          <div className="border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => setShowSqlHint((prev) => !prev)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <span>SQL das funções RPC Super Admin (Supabase)</span>
              {showSqlHint ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
            {showSqlHint && (
              <div className="mt-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Substitua <span className="font-mono">ALTERE-ESTA-SENHA-MESTRA</span> pela sua senha mestra antes de executar no SQL Editor.
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySql}
                    className="min-h-[32px] px-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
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
                <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-52 leading-relaxed">
                  {SUPABASE_SQL_SCHEMA}
                </pre>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Summary KPI row + Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              <span>
                <strong className="font-mono tabular-nums text-sm text-slate-900">
                  {totals.houses}
                </strong>{' '}
                {totals.houses === 1 ? 'casa' : 'casas'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-mono tabular-nums text-sm text-slate-900">
                  {totals.items}
                </strong>{' '}
                itens
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-mono tabular-nums text-sm text-slate-900">
                  {totals.history}
                </strong>{' '}
                históricos
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isMutating}
                onClick={() => {
                  setCreatePanelOpen((prev) => {
                    const next = !prev;
                    if (next) setNewHouseCode(generateInviteCode());
                    return next;
                  });
                  setActionFeedback(null);
                }}
                className="min-h-[38px] px-3 rounded-lg bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nova Casa</span>
              </button>
              <button
                type="button"
                disabled={isLoadingList || isMutating}
                onClick={() => handleRefreshHouseholds()}
                className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isLoadingList ? 'animate-spin' : ''}`}
                />
                <span>Atualizar</span>
              </button>
              <button
                type="button"
                onClick={resetModalState}
                className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Bloquear</span>
              </button>
            </div>
          </div>

          {/* Privacy Guarantee Banner */}
          <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/80 flex items-start gap-2.5 text-xs text-slate-700">
            <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="text-slate-900">Privacidade protegida:</strong>{' '}
              PINs de acesso e dados internos (Despensa, Compras, Veículos e Finanças) ficam ocultos e inacessíveis no painel sem o PIN pessoal do morador. Novas casas iniciam com PIN padrão{' '}
              <span className="font-mono font-bold text-slate-900">
                {DEFAULT_INITIAL_PIN}
              </span>{' '}
              e troca obrigatória no primeiro acesso.
            </p>
          </div>

          {/* Create New Household Inline Panel (Admin) */}
          {createPanelOpen && (
            <form
              onSubmit={handleConfirmCreateHouse}
              className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900">
                  Criar Nova Casa (PIN inicial: {DEFAULT_INITIAL_PIN})
                </p>
                <button
                  type="button"
                  onClick={() => setNewHouseCode(generateInviteCode())}
                  className="text-xs font-semibold text-[#059669] hover:text-emerald-800 inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Gerar outro</span>
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  required
                  value={newHouseCode}
                  onChange={(e) => setNewHouseCode(e.target.value.toUpperCase())}
                  placeholder="Ex.: CASA-X9K4M2"
                  className="flex-1 min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white font-mono text-xs sm:text-sm uppercase text-slate-900"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCreatePanelOpen(false)}
                    className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isMutating || !newHouseCode.trim()}
                    className="min-h-[40px] px-3.5 rounded-lg bg-[#059669] text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {isMutating ? 'Criando...' : 'Criar Casa'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Search input */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar por código (ex.: CASA-5918), UUID ou membro..."
              className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          {actionFeedback && (
            <div
              role={actionFeedback.type === 'err' ? 'alert' : 'status'}
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
                actionFeedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-[#065F46]'
                  : 'bg-red-50 border-red-200 text-[#991B1B]'
              }`}
            >
              {actionFeedback.text}
            </div>
          )}

          {/* Households List */}
          {filteredHouseholds.length === 0 ? (
            <div className="p-8 text-center rounded-xl border border-slate-200/80 bg-slate-50/50 space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                Nenhuma casa encontrada
              </p>
              <p className="text-xs text-slate-500">
                {searchQuery
                  ? 'Tente outro filtro por código, ID ou nome de membro.'
                  : 'Nenhuma casa cadastrada na tabela households.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 border border-slate-200 rounded-2xl bg-white overflow-hidden">
              {filteredHouseholds.map((house) => {
                const isProtected =
                  normalizeInviteCode(house.inviteCode) ===
                  PROTECTED_ADMIN_HOUSEHOLD_CODE;
                const isCurrentSession = activeHouseholdId === house.id;
                const isExpanded = expandedHouseholdId === house.id;
                const isEditingCode =
                  activeAction?.kind === 'edit_code' &&
                  activeAction.householdId === house.id;
                const isConfirmingReset =
                  activeAction?.kind === 'reset' &&
                  activeAction.householdId === house.id;
                const isConfirmingDelete =
                  activeAction?.kind === 'delete' &&
                  activeAction.householdId === house.id;

                return (
                  <li key={house.id} className="p-4 space-y-3">
                    {/* Two-row Card Layout */}
                    <div className="flex flex-col gap-3">
                      {/* Top Row: Code, Badge, UUID & Horizontal Summary */}
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="font-mono text-sm sm:text-base font-extrabold tracking-wide text-slate-900 whitespace-nowrap">
                              {house.inviteCode || '(sem código)'}
                            </span>
                            {isProtected && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                                <Lock className="w-3 h-3 text-slate-500" />
                                <span>Protegida</span>
                              </span>
                            )}
                            {isCurrentSession && (
                              <span className="text-[11px] font-semibold text-[#059669] whitespace-nowrap">
                                • Sessão atual
                              </span>
                            )}
                          </div>

                          <span
                            title={house.id}
                            className="text-[11px] font-mono text-slate-500 whitespace-nowrap truncate max-w-full"
                          >
                            ID: {house.id}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                          <span className="font-mono tabular-nums whitespace-nowrap">
                            {house.itemsCount}{' '}
                            {house.itemsCount === 1 ? 'item' : 'itens'}
                          </span>
                          <span aria-hidden="true">•</span>
                          <span className="font-mono tabular-nums whitespace-nowrap">
                            {house.purchaseHistoryCount}{' '}
                            {house.purchaseHistoryCount === 1
                              ? 'histórico'
                              : 'históricos'}
                          </span>
                          <span aria-hidden="true">•</span>
                          <span className="whitespace-nowrap">
                            Atualizado em{' '}
                            <span className="font-mono tabular-nums">
                              {formatTimestamp(house.lastUpdatedAt)}
                            </span>
                            {house.lastUpdatedBy
                              ? ` (${house.lastUpdatedBy})`
                              : ''}
                          </span>
                        </div>
                      </div>

                      {/* Bottom Row: Action Buttons Bar */}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedHouseholdId(isExpanded ? null : house.id)
                          }
                          className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                            isExpanded
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <Users className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Membros ({house.members.length})
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleCopyHouseInvite(house)}
                          className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                            copiedInviteHouseId === house.id
                              ? 'border-emerald-300 bg-emerald-50 text-[#059669]'
                              : 'border-emerald-200 bg-emerald-50/60 text-[#059669] hover:bg-emerald-100'
                          }`}
                        >
                          {copiedInviteHouseId === house.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 shrink-0" />
                              <span>Convite copiado!</span>
                            </>
                          ) : (
                            <>
                              <Share2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Copiar Convite</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() =>
                            setActiveAction(
                              isEditingCode
                                ? null
                                : {
                                    kind: 'edit_code',
                                    householdId: house.id,
                                    value: house.inviteCode,
                                  }
                            )
                          }
                          className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Pencil className="w-3.5 h-3.5 shrink-0" />
                          <span>Editar Código</span>
                        </button>

                        <button
                          type="button"
                          disabled={isProtected || isMutating}
                          title={
                            isProtected
                              ? `A casa ${PROTECTED_ADMIN_HOUSEHOLD_CODE} é protegida contra reset e exclusão.`
                              : 'Resetar dados da casa'
                          }
                          onClick={() => {
                            if (isProtected) return;
                            setActiveAction(
                              isConfirmingReset
                                ? null
                                : { kind: 'reset', householdId: house.id }
                            );
                          }}
                          className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                            isProtected
                              ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                              : 'border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100'
                          }`}
                        >
                          {isProtected ? (
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>Resetar Dados</span>
                        </button>

                        <button
                          type="button"
                          disabled={isProtected || isMutating}
                          title={
                            isProtected
                              ? `A casa ${PROTECTED_ADMIN_HOUSEHOLD_CODE} é protegida contra reset e exclusão.`
                              : 'Excluir casa permanentemente'
                          }
                          onClick={() => {
                            if (isProtected) return;
                            setActiveAction(
                              isConfirmingDelete
                                ? null
                                : {
                                    kind: 'delete',
                                    householdId: house.id,
                                    confirmCode: '',
                                  }
                            );
                          }}
                          className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                            isProtected
                              ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                              : 'border-red-200 bg-red-50 text-[#DC2626] hover:bg-red-100'
                          }`}
                        >
                          {isProtected ? (
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>Excluir Casa</span>
                        </button>
                      </div>
                    </div>

                    {/* Inline Action Panel: Edit Invite Code */}
                    {isEditingCode && activeAction?.kind === 'edit_code' && (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                        <p className="text-xs font-semibold text-slate-900">
                          Alterar Código de Convite ({house.inviteCode})
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            autoFocus
                            value={activeAction.value}
                            onChange={(e) =>
                              setActiveAction({
                                kind: 'edit_code',
                                householdId: house.id,
                                value: e.target.value.toUpperCase(),
                              })
                            }
                            placeholder="Ex.: CASA-X9K4M2"
                            className="flex-1 min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white font-mono text-xs sm:text-sm uppercase text-slate-900"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveAction(null)}
                              className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={
                                isMutating || !activeAction.value.trim()
                              }
                              onClick={() => handleConfirmEditCode(house)}
                              className="min-h-[40px] px-3.5 rounded-lg bg-[#059669] text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {isMutating ? 'Salvando...' : 'Confirmar Código'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Inline Action Panel: Reset Household Data */}
                    {isConfirmingReset && (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
                        <p className="text-xs text-amber-950 leading-relaxed">
                          Isso apagará todos os <strong>itens, compras, preços e históricos</strong> da casa{' '}
                          <span className="font-mono font-bold">
                            {house.inviteCode}
                          </span>
                          , mantendo o mesmo código ativo. Deseja continuar?
                        </p>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveAction(null)}
                            className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={isMutating}
                            onClick={() => handleConfirmReset(house)}
                            className="min-h-[38px] px-3.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-50"
                          >
                            {isMutating ? 'Resetando...' : 'Confirmar Reset'}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline Action Panel: Delete Household (requires typing invite_code) */}
                    {isConfirmingDelete && activeAction?.kind === 'delete' && (
                      <div className="p-3 rounded-xl bg-red-50 border border-red-200 space-y-2.5">
                        <p className="text-xs text-[#991B1B] leading-relaxed">
                          Ação irreversível: digite{' '}
                          <span className="font-mono font-bold">
                            {house.inviteCode}
                          </span>{' '}
                          para confirmar a exclusão permanente da casa e de todos os dados vinculados.
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            autoFocus
                            value={activeAction.confirmCode}
                            onChange={(e) =>
                              setActiveAction({
                                kind: 'delete',
                                householdId: house.id,
                                confirmCode: e.target.value.toUpperCase(),
                              })
                            }
                            placeholder={`Digite ${house.inviteCode}`}
                            className="flex-1 min-h-[40px] px-3 rounded-lg border border-red-300 bg-white font-mono text-xs sm:text-sm uppercase text-slate-900"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveAction(null)}
                              className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={
                                isMutating ||
                                normalizeInviteCode(
                                  activeAction.confirmCode
                                ) !== normalizeInviteCode(house.inviteCode)
                              }
                              onClick={() => handleConfirmDelete(house)}
                              className="min-h-[40px] px-3.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50"
                            >
                              {isMutating
                                ? 'Excluindo...'
                                : 'Excluir Definitivamente'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Expanded Members / Users Panel */}
                    {isExpanded && (
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-800">
                            Membros e usuários vinculados ({house.members.length})
                          </span>
                          {house.lastUpdatedBy && (
                            <span className="text-[11px] text-slate-500">
                              Última atividade por {house.lastUpdatedBy}
                            </span>
                          )}
                        </div>

                        {house.members.length === 0 ? (
                          <p className="text-xs text-slate-500 py-1">
                            Nenhum membro registrado na lista desta casa ainda. Novos acessos serão listados aqui automaticamente.
                          </p>
                        ) : (
                          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-slate-50/60 overflow-hidden">
                            {house.members.map((member) => {
                              const isConfirmingMember =
                                pendingMemberRemoval?.householdId ===
                                  house.id &&
                                pendingMemberRemoval.memberId === member.id;

                              return (
                                <li
                                  key={member.id}
                                  className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <span className="block text-xs font-bold text-slate-900 truncate">
                                      {member.name}
                                    </span>
                                    <span className="block text-[11px] text-slate-500">
                                      {[
                                        member.role || 'Membro',
                                        member.lastSeenAt
                                          ? `Ativo em ${formatTimestamp(
                                              member.lastSeenAt
                                            )}`
                                          : member.joinedAt
                                          ? `Entrou em ${formatTimestamp(
                                              member.joinedAt
                                            )}`
                                          : null,
                                        member.source === 'profiles'
                                          ? 'Tabela profiles'
                                          : null,
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </span>
                                  </div>

                                  {isConfirmingMember ? (
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPendingMemberRemoval(null)
                                        }
                                        className="min-h-[32px] px-2.5 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-700"
                                      >
                                        Cancelar
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isMutating}
                                        onClick={() =>
                                          handleConfirmRemoveMember(
                                            house,
                                            member
                                          )
                                        }
                                        className="min-h-[32px] px-2.5 rounded-lg bg-[#DC2626] text-white text-[11px] font-semibold hover:bg-red-700 disabled:opacity-50"
                                      >
                                        {isMutating
                                          ? 'Removendo...'
                                          : 'Confirmar'}
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() =>
                                        setPendingMemberRemoval({
                                          householdId: house.id,
                                          memberId: member.id,
                                        })
                                      }
                                      className="min-h-[34px] px-2.5 rounded-lg border border-red-200 bg-white text-[#DC2626] text-xs font-semibold inline-flex items-center gap-1 hover:bg-red-50 shrink-0"
                                    >
                                      <UserMinus className="w-3.5 h-3.5" />
                                      <span>Remover</span>
                                    </button>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
