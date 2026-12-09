import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  MonitorSmartphone,
  MoreVertical,
  PlusSquare,
  Share,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { BottomSheet } from './BottomSheet';

interface PWAInstallControlsProps {
  onInstalledToast?: (msg: string) => void;
}

export function PWAInstallBanner({ onInstalledToast }: PWAInstallControlsProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || dismissed) return null;

  const handleInstallClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        onInstalledToast?.('Repõe Aí instalado na tela inicial!');
        return;
      }
    }
    setShowGuide(true);
  };

  return (
    <>
      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 px-3 sm:px-3.5 py-2.5 rounded-xl bg-slate-900 border border-emerald-500/30 text-xs text-slate-100 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="w-10 h-10 rounded-xl bg-slate-950 border border-emerald-500/30 p-1 flex items-center justify-center shrink-0 overflow-hidden">
            <img
              src="/coruja-mascote.png"
              alt="Mascote Repõe Aí"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          </span>
          <div className="min-w-0 flex-1">
            <span className="block font-bold text-white truncate">
              {isIOS
                ? 'Adicione o Repõe Aí à Tela de Início'
                : 'Use o Repõe Aí como aplicativo'}
            </span>
            <span className="block text-[11px] text-emerald-300 truncate">
              {isIOS
                ? 'No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.'
                : 'Acesso rápido em tela cheia direto da tela inicial do celular ou PC.'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 min-w-0">
          <button
            type="button"
            onClick={handleInstallClick}
            className="min-h-[38px] px-3 rounded-lg bg-[#10B981] text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-400 active:scale-[0.98] transition-all whitespace-nowrap"
          >
            {isIOS && !isInstallable ? (
              <Share className="w-3.5 h-3.5" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>Instalar App</span>
          </button>

          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Ocultar aviso de instalação"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <PWAInstallGuideSheet
        open={showGuide}
        onClose={() => setShowGuide(false)}
        isIOS={isIOS}
        isInstalled={isInstalled}
      />
    </>
  );
}

export function PWAInstallHeaderButton({
  onInstalledToast,
}: PWAInstallControlsProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        onInstalledToast?.('Repõe Aí instalado na tela inicial!');
        return;
      }
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="text-xs font-semibold text-slate-700 hover:text-[#059669] inline-flex items-center gap-1 min-w-0 max-w-full px-2 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 transition-colors"
      >
        <Download className="w-3.5 h-3.5 text-[#059669] shrink-0" />
        <span className="truncate">Instalar App</span>
      </button>

      <PWAInstallGuideSheet
        open={showGuide}
        onClose={() => setShowGuide(false)}
        isIOS={isIOS}
        isInstalled={isInstalled}
      />
    </>
  );
}

export function PWAInstallModalCard({
  onInstalledToast,
}: PWAInstallControlsProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  const handleAction = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        onInstalledToast?.('Repõe Aí instalado na tela inicial!');
        return;
      }
    }
    setShowGuide(true);
  };

  return (
    <>
      <div className="p-3.5 rounded-2xl bg-slate-900 border border-emerald-500/30 text-slate-100 space-y-2.5 min-w-0 overflow-hidden">
        <div className="flex items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="w-10 h-10 rounded-xl bg-slate-950 border border-emerald-500/30 p-1 flex items-center justify-center shrink-0">
              <img
                src="/coruja-mascote.png"
                alt="Mascote Repõe Aí"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </span>
            <div className="min-w-0">
              <span className="block text-xs sm:text-sm font-bold text-white truncate">
                Instalar App no Celular ou PC
              </span>
              {isInstalled && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#10B981]">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Modo App ativo</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          {isInstalled
            ? 'O Repõe Aí já está rodando em modo aplicativo. Se precisar instalar em outro navegador ou dispositivo, veja o passo a passo abaixo.'
            : isInstallable
            ? 'Instale o Repõe Aí na tela inicial para abrir em tela cheia, com o ícone da coruja e acesso rápido.'
            : isIOS
            ? 'No iPhone ou iPad (Safari), adicione à Tela de Início para usar como aplicativo em tela cheia.'
            : 'Instale direto pelo navegador ("Instalar aplicativo" / "Adicionar à tela inicial") ou continue usando aqui na web.'}
        </p>

        <button
          type="button"
          onClick={handleAction}
          className="w-full min-h-[44px] px-4 rounded-xl bg-[#10B981] text-slate-950 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 hover:bg-emerald-400 active:scale-[0.98] transition-all"
        >
          {isIOS && !isInstallable ? (
            <Share className="w-4 h-4" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          <span>
            {isInstalled
              ? 'Ver Passo a Passo de Instalação'
              : 'Instalar App no Celular'}
          </span>
        </button>
      </div>

      <PWAInstallGuideSheet
        open={showGuide}
        onClose={() => setShowGuide(false)}
        isIOS={isIOS}
        isInstalled={isInstalled}
      />
    </>
  );
}

function PWAInstallGuideSheet({
  open,
  onClose,
  isIOS,
  isInstalled,
}: {
  open: boolean;
  onClose: () => void;
  isIOS: boolean;
  isInstalled: boolean;
}) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Como instalar o Repõe Aí"
      subtitle="Adicione o aplicativo à tela inicial ou continue usando direto no navegador"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[46px] rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700"
        >
          Continuar no App Web
        </button>
      }
    >
      <div className="space-y-3.5 text-sm text-slate-700">
        {isInstalled ? (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
            <span>
              Este navegador já está executando o <strong>Repõe Aí</strong> em
              modo aplicativo. Caso esteja usando outra janela do navegador,
              você pode abrir pelo ícone na tela inicial ou seguir os passos
              abaixo.
            </span>
          </div>
        ) : (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
            O botão de instalação rápida não foi exibido automaticamente por este
            navegador (por exemplo, em Safari/iOS, app já instalado ou aviso
            dispensado). Você pode instalar manualmente em segundos pelo menu do
            navegador:
          </div>
        )}

        {isIOS ? (
          <ol className="space-y-2.5">
            <li className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-[#059669] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <div>
                <p className="font-semibold text-slate-900">
                  Abra no Safari e toque em Compartilhar
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Toque no ícone de compartilhamento{' '}
                  <Share className="w-3.5 h-3.5 inline text-[#059669]" /> na
                  barra do Safari.
                </p>
              </div>
            </li>
            <li className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-[#059669] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <div>
                <p className="font-semibold text-slate-900">
                  Toque em &ldquo;Adicionar à Tela de Início&rdquo;
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Role as opções até encontrar{' '}
                  <PlusSquare className="w-3.5 h-3.5 inline text-[#059669]" />{' '}
                  <strong>Adicionar à Tela de Início</strong> e toque em{' '}
                  <strong>Adicionar</strong>.
                </p>
              </div>
            </li>
          </ol>
        ) : (
          <ol className="space-y-2.5">
            <li className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-[#059669] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <div>
                <p className="font-semibold text-slate-900">
                  Abra o menu do navegador
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  No Chrome ou Edge, toque no ícone de menu{' '}
                  <MoreVertical className="w-3.5 h-3.5 inline text-[#059669]" />{' '}
                  no canto superior direito (ou no ícone de instalação{' '}
                  <MonitorSmartphone className="w-3.5 h-3.5 inline text-[#059669]" />{' '}
                  na barra de endereços do computador).
                </p>
              </div>
            </li>
            <li className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-[#059669] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <div>
                <p className="font-semibold text-slate-900">
                  Selecione &ldquo;Instalar aplicativo&rdquo; ou &ldquo;Adicionar à
                  tela inicial&rdquo;
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Confirme em <strong>Instalar</strong> para criar o atalho na
                  tela inicial. No iPhone/iPad (Safari), use{' '}
                  <strong>Compartilhar → Adicionar à Tela de Início</strong>.
                </p>
              </div>
            </li>
          </ol>
        )}
      </div>
    </BottomSheet>
  );
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
      <span>
        Sem internet — usando dados em cache. As alterações serão sincronizadas
        quando a conexão voltar.
      </span>
    </div>
  );
}
