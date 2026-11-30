import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  PlusSquare,
  Share,
  Smartphone,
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
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || dismissed) return null;
  if (!isInstallable && !isIOS) return null;

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted && onInstalledToast) {
        onInstalledToast('Repõe Aí instalado na tela inicial!');
      }
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <div className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200/90 text-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[#059669] text-white flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <span className="block font-bold text-slate-900 truncate">
              {isIOS
                ? 'Adicione o Repõe Aí à Tela de Início'
                : 'Use como aplicativo em tela cheia'}
            </span>
            <span className="block text-[11px] text-emerald-800 truncate">
              {isIOS
                ? 'No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.'
                : 'Acesso rápido direto da tela inicial do celular.'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleInstallClick}
            className="min-h-[38px] px-3 rounded-lg bg-[#059669] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-emerald-700 active:scale-[0.98] transition-all whitespace-nowrap"
          >
            {isIOS ? (
              <Share className="w-3.5 h-3.5" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{isIOS ? 'Como Instalar' : 'Instalar App no Celular'}</span>
          </button>

          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Ocultar aviso de instalação"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-emerald-700 hover:bg-emerald-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <IOSInstallGuideSheet
        open={showIOSGuide}
        onClose={() => setShowIOSGuide(false)}
      />
    </>
  );
}

export function PWAInstallModalCard({
  onInstalledToast,
}: PWAInstallControlsProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return (
      <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 flex items-center gap-2.5 text-xs text-emerald-900">
        <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
        <span>
          <strong>App instalado:</strong> o Repõe Aí já está rodando em modo
          aplicativo (tela cheia).
        </span>
      </div>
    );
  }

  return (
    <>
      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Smartphone className="w-4 h-4 text-[#059669] shrink-0" />
            <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
              Instalar App no Celular
            </span>
          </div>
        </div>

        {isInstallable ? (
          <>
            <p className="text-xs text-slate-600 leading-relaxed">
              Instale o <strong>Repõe Aí</strong> na tela inicial do celular
              para abrir em tela cheia e receber alertas da despensa.
            </p>
            <button
              type="button"
              onClick={async () => {
                const ok = await install();
                if (ok && onInstalledToast) {
                  onInstalledToast('Repõe Aí instalado na tela inicial!');
                }
              }}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#059669] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 hover:bg-emerald-700 active:scale-[0.98] transition-all"
            >
              <Download className="w-4 h-4" />
              <span>Instalar App no Celular</span>
            </button>
          </>
        ) : isIOS ? (
          <>
            <p className="text-xs text-slate-600 leading-relaxed">
              No iPhone/iPad (Safari), toque em{' '}
              <strong>Compartilhar</strong>{' '}
              <Share className="w-3.5 h-3.5 inline text-slate-700 -mt-0.5" /> e
              depois em <strong>&ldquo;Adicionar à Tela de Início&rdquo;</strong>{' '}
              <PlusSquare className="w-3.5 h-3.5 inline text-slate-700 -mt-0.5" />
              .
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-100"
            >
              <Share className="w-3.5 h-3.5 text-[#059669]" />
              <span>Ver passo a passo para iPhone / Safari</span>
            </button>
          </>
        ) : (
          <p className="text-xs text-slate-600 leading-relaxed">
            Para instalar no celular, abra este link no Chrome (Android) e toque
            no menu do navegador em <strong>Instalar aplicativo</strong>, ou no
            Safari (iPhone) em <strong>Adicionar à Tela de Início</strong>.
          </p>
        )}
      </div>

      <IOSInstallGuideSheet
        open={showIOSGuide}
        onClose={() => setShowIOSGuide(false)}
      />
    </>
  );
}

function IOSInstallGuideSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Instalar no iPhone / iPad"
      subtitle="Use o Repõe Aí em tela cheia direto da Tela de Início"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[46px] rounded-xl bg-[#059669] text-white text-sm font-semibold hover:bg-emerald-700"
        >
          Entendi
        </button>
      }
    >
      <ol className="space-y-3 text-sm text-slate-700">
        <li className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-3">
          <span className="w-6 h-6 rounded-full bg-[#059669] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
            1
          </span>
          <div>
            <p className="font-semibold text-slate-900">
              Abra no Safari e toque em Compartilhar
            </p>
            <p className="text-xs text-slate-600 mt-0.5">
              É o ícone quadrado com uma seta para cima{' '}
              <Share className="w-3.5 h-3.5 inline text-[#059669]" /> na barra
              inferior ou superior do Safari.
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
              <strong>Adicionar à Tela de Início</strong> e confirme em{' '}
              <strong>Adicionar</strong>.
            </p>
          </div>
        </li>
      </ol>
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
