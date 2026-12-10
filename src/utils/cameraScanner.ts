import { Html5Qrcode } from 'html5-qrcode';

export function classifyCameraErrorMessage(err: unknown): string {
  if (typeof window !== 'undefined') {
    const protocol = window.location?.protocol || '';
    const hostname = window.location?.hostname || '';
    const isLocalhost =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '[::1]';
    if (protocol === 'http:' && !isLocalhost && !window.isSecureContext) {
      return 'O acesso à câmera exige conexão segura (HTTPS) ou app instalado. Use "URL / Chave" ou "Foto / PDF (IA)".';
    }
  }

  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : String(err || '');
  const combined = `${name} ${msg}`.toLowerCase();

  if (
    combined.includes('notallowed') ||
    combined.includes('permission') ||
    combined.includes('denied') ||
    combined.includes('negad')
  ) {
    return 'Permissão da câmera negada. Libere a câmera nas configurações do navegador ou do celular e toque em "Tentar câmera novamente", ou use "Foto / PDF (IA)".';
  }

  if (
    combined.includes('notreadable') ||
    combined.includes('trackstart') ||
    combined.includes('in use') ||
    combined.includes('could not start video source')
  ) {
    return 'A câmera está sendo usada por outro aplicativo no momento. Feche o outro app e toque em "Tentar câmera novamente".';
  }

  if (
    combined.includes('notfound') ||
    combined.includes('devicesnotfound') ||
    combined.includes('requested device not found')
  ) {
    return 'Nenhuma câmera compatível foi detectada neste dispositivo. Use "URL / Chave" ou "Foto / PDF (IA)".';
  }

  if (combined.includes('security')) {
    return 'O navegador bloqueou o acesso à câmera por segurança neste ambiente. Use "URL / Chave" ou "Foto / PDF (IA)".';
  }

  return 'Não foi possível iniciar a câmera neste momento. Verifique a permissão, toque em "Tentar câmera novamente" ou use "Foto / PDF (IA)".';
}

function isPermissionOrBusyError(err: unknown): boolean {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const combined = `${name} ${msg}`.toLowerCase();
  return (
    combined.includes('notallowed') ||
    combined.includes('permission') ||
    combined.includes('denied') ||
    combined.includes('notreadable') ||
    combined.includes('trackstart') ||
    combined.includes('security')
  );
}

export async function startHtml5QrcodeWithFallback(params: {
  scanner: Html5Qrcode;
  config: Parameters<Html5Qrcode['start']>[1];
  onSuccess: Parameters<Html5Qrcode['start']>[2];
  onError: Parameters<Html5Qrcode['start']>[3];
  isCancelled: () => boolean;
}): Promise<void> {
  const { scanner, config, onSuccess, onError, isCancelled } = params;

  if (typeof window !== 'undefined') {
    const protocol = window.location?.protocol || '';
    const hostname = window.location?.hostname || '';
    const isLocalhost =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '[::1]';
    if (protocol === 'http:' && !isLocalhost && !window.isSecureContext) {
      throw new Error('INSECURE_CAMERA_CONTEXT');
    }
  }

  try {
    await scanner.start(
      { facingMode: 'environment' },
      config,
      onSuccess,
      onError
    );
    return;
  } catch (primaryErr) {
    if (isCancelled() || isPermissionOrBusyError(primaryErr)) {
      throw primaryErr;
    }

    // Fallback: enumerate cameras (handles devices where facingMode: 'environment' is overconstrained or unavailable)
    try {
      const cameras = await Html5Qrcode.getCameras();
      if (isCancelled()) return;
      if (!cameras || cameras.length === 0) {
        throw primaryErr;
      }

      const rearCamera = cameras.find((cam) =>
        /back|rear|traseira|environment|main|wide/i.test(cam.label || '')
      );
      const preferredCamera = rearCamera || cameras[cameras.length - 1] || cameras[0];
      if (!preferredCamera?.id) {
        throw primaryErr;
      }

      await scanner.start(preferredCamera.id, config, onSuccess, onError);
    } catch (fallbackErr) {
      throw fallbackErr || primaryErr;
    }
  }
}
