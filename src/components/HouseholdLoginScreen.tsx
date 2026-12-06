import { useState } from 'react';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  Shield,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  DEFAULT_INITIAL_PIN,
  generateInviteCode,
  isValidPin,
  normalizeInviteCode,
  sanitizePinInput,
} from '../services/syncService';

interface HouseholdLoginScreenProps {
  initialMemberName?: string;
  initialInviteCode?: string | null;
  reasonMessage?: string | null;
  isSubmitting: boolean;
  onConnectHousehold: (params: {
    inviteCode: string;
    accessPin: string;
    memberName: string;
    label?: string;
    mode: 'join' | 'create';
  }) => Promise<void>;
  onContinueLocal: () => void;
  onOpenAdmin?: () => void;
}

export function HouseholdLoginScreen({
  initialMemberName = 'Você',
  initialInviteCode,
  reasonMessage,
  isSubmitting,
  onConnectHousehold,
  onContinueLocal,
  onOpenAdmin,
}: HouseholdLoginScreenProps) {
  const [memberName, setMemberName] = useState(initialMemberName || 'Você');
  const [houseLabelInput, setHouseLabelInput] = useState('');
  const [inviteInput, setInviteInput] = useState(initialInviteCode || '');
  const [pinInput, setPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);

  const [pendingCreateCode, setPendingCreateCode] = useState<string | null>(
    null
  );

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const code = normalizeInviteCode(inviteInput);
    const pin = sanitizePinInput(pinInput);

    if (!code) {
      setErrorMsg('Informe o Código da Casa (ex.: CASA-X9K4M2).');
      return;
    }
    if (!isValidPin(pin)) {
      setErrorMsg('Informe o PIN numérico da casa (4 a 6 dígitos).');
      return;
    }

    try {
      await onConnectHousehold({
        inviteCode: code,
        accessPin: pin,
        memberName: memberName.trim() || 'Você',
        label: houseLabelInput.trim() || undefined,
        mode: 'join',
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Código da casa ou PIN incorreto.'
      );
    }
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
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível criar a casa.'
      );
    }
  };

  return (
    <div className="min-h-dvh bg-[#F8FAFC] flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#059669] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">
            Repõe Aí
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            Acesso protegido por Código da Casa e PIN de Segurança
          </p>
        </div>

        <div className="p-5 sm:p-6 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-4">
          {reasonMessage && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950"
            >
              <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
              <span className="leading-relaxed font-medium">
                {reasonMessage}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="login-member-name"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Seu nome
              </label>
              <input
                id="login-member-name"
                type="text"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="Ex.: Ana, César..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
            <div>
              <label
                htmlFor="login-house-label"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Apelido da casa (opcional)
              </label>
              <input
                id="login-house-label"
                type="text"
                value={houseLabelInput}
                onChange={(e) => setHouseLabelInput(e.target.value)}
                placeholder="Ex.: Casa Cidade, Praia..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
              />
            </div>
          </div>

          {pendingCreateCode ? (
            <form onSubmit={handleCreateSubmit} className="space-y-3.5 pt-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#059669]" />
                  <h2 className="text-sm font-bold text-slate-900">
                    Criar Nova Casa
                  </h2>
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

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-xs text-slate-500">Código da Casa</span>
                <span className="font-mono text-base font-extrabold tracking-wider text-slate-900">
                  {pendingCreateCode}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-slate-700 leading-relaxed space-y-1">
                <p className="font-semibold text-slate-900">
                  PIN inicial padrão: <span className="font-mono">{DEFAULT_INITIAL_PIN}</span>
                </p>
                <p>
                  Ao entrar na nova casa, você definirá imediatamente o seu PIN pessoal de 4 dígitos para proteger sua privacidade.
                </p>
              </div>

              {errorMsg && (
                <p className="text-xs font-medium text-[#DC2626]">{errorMsg}</p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPendingCreateCode(null);
                    setErrorMsg(null);
                  }}
                  className="flex-1 min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-[1.5] min-h-[46px] px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
                >
                  {isSubmitting ? 'Criando...' : '+ Criar Nova Casa'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <form onSubmit={handleJoinSubmit} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="login-invite-code"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Código da Casa *
                  </label>
                  <input
                    id="login-invite-code"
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

                <div>
                  <label
                    htmlFor="login-house-pin"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    PIN da Casa (4 dígitos) *
                  </label>
                  <div className="relative">
                    <input
                      id="login-house-pin"
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      pattern="[0-9]{4,6}"
                      maxLength={6}
                      required
                      value={pinInput}
                      onChange={(e) =>
                        setPinInput(sanitizePinInput(e.target.value))
                      }
                      placeholder="••••"
                      className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl border border-slate-300 font-mono text-sm tracking-widest text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#10B981]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((prev) => !prev)}
                      aria-label={showPin ? 'Ocultar PIN' : 'Mostrar PIN'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700"
                    >
                      {showPin ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Para casas recém-criadas, use o PIN inicial padrão{' '}
                    <span className="font-mono font-semibold text-slate-700">
                      {DEFAULT_INITIAL_PIN}
                    </span>
                    .
                  </p>
                </div>

                {errorMsg && (
                  <p className="text-xs font-medium text-[#DC2626]">
                    {errorMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700 active:scale-[0.98] transition-all disabled:opacity-60"
                >
                  {isSubmitting ? 'Validando acesso...' : 'Entrar na Casa'}
                </button>
              </form>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setErrorMsg(null);
                    setPendingCreateCode(generateInviteCode());
                  }}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50"
                >
                  <Users className="w-4 h-4 text-[#059669]" />
                  <span>+ Criar Nova Casa</span>
                </button>

                <button
                  type="button"
                  onClick={onContinueLocal}
                  className="w-full min-h-[38px] text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors"
                >
                  Usar sem sincronização (modo local vazio)
                </button>
              </div>
            </>
          )}
        </div>

        {onOpenAdmin && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={onOpenAdmin}
              className="min-h-[36px] px-3 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-700 inline-flex items-center gap-1.5 transition-colors"
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Admin</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
