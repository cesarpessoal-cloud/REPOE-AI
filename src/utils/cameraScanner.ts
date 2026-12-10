import { Html5Qrcode } from 'html5-qrcode';

export interface ClassifiedCameraError {
  message: string;
  reason: string;
}

export function isLiveCameraSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean(
    navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

export function isInsecureCameraContext(): boolean {
  if (typeof window === 'undefined') return false;
  const protocol = window.location?.protocol || '';
  const hostname = window.location?.hostname || '';
  const isLocalhost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]';
  return protocol === 'http:' && !isLocalhost && !window.isSecureContext;
}

export function extractRealCameraErrorReason(err: unknown): string {
  if (err instanceof Error) {
    if (err.message === 'INSECURE_CAMERA_CONTEXT') {
      return `Contexto HTTP sem HTTPS (window.isSecureContext = ${String(
        typeof window !== 'undefined' ? window.isSecureContext : false
      )})`;
    }
    if (err.message === 'MEDIA_DEVICES_UNAVAILABLE') {
      return 'navigator.mediaDevices.getUserMedia indisponível (navegador embutido / WebView sem suporte a vídeo ao vivo)';
    }
    if (err.message === 'CAMERA_CONTAINER_NOT_MOUNTED') {
      return 'Container do leitor ao vivo não está montado ou visível no DOM';
    }
    const cleanName = err.name && err.name !== 'Error' ? err.name.trim() : '';
    const cleanMsg = err.message ? err.message.trim() : '';
    if (cleanName && cleanMsg && !cleanMsg.includes(cleanName)) {
      return `${cleanName}: ${cleanMsg}`;
    }
    return cleanMsg || cleanName || 'Erro desconhecido ao acessar câmera';
  }

  if (typeof err === 'string') {
    return err.trim() || 'Erro desconhecido ao acessar câmera';
  }

  if (err && typeof err === 'object') {
    const name =
      'name' in err ? String((err as { name?: unknown }).name || '').trim() : '';
    const message =
      'message' in err
        ? String((err as { message?: unknown }).message || '').trim()
        : '';
    if (name && message && !message.includes(name)) {
      return `${name}: ${message}`;
    }
    if (message || name) return message || name;
  }

  return String(err || 'Erro desconhecido ao acessar câmera');
}

export function classifyCameraError(err: unknown): ClassifiedCameraError {
  const reason = extractRealCameraErrorReason(err);
  const combined = reason.toLowerCase();

  if (
    isInsecureCameraContext() ||
    combined.includes('insecure_camera_context') ||
    combined.includes('issecurecontext')
  ) {
    return {
      message:
        'O vídeo ao vivo da câmera exige conexão segura (HTTPS) ou app instalado. Use o botão abaixo para tirar foto pela câmera nativa.',
      reason,
    };
  }

  if (
    !isLiveCameraSupported() ||
    combined.includes('media_devices_unavailable') ||
    combined.includes('camera streaming not supported') ||
    combined.includes('getusermedia is not implemented') ||
    combined.includes('mediadevices') ||
    combined.includes('not supported by the browser')
  ) {
    return {
      message:
        'Este navegador embutido ou WebView não oferece suporte a vídeo ao vivo (getUserMedia indisponível). Use o botão abaixo para tirar foto pela câmera nativa ou abra no Chrome/Safari.',
      reason,
    };
  }

  if (
    combined.includes('notallowed') ||
    combined.includes('permission') ||
    combined.includes('denied') ||
    combined.includes('negad')
  ) {
    return {
      message:
        'Permissão da câmera negada ou bloqueada pelo navegador/sistema. Libere a câmera nas configurações ou tire foto pela câmera nativa abaixo.',
      reason,
    };
  }

  if (
    combined.includes('notreadable') ||
    combined.includes('trackstart') ||
    combined.includes('in use') ||
    combined.includes('could not start video source') ||
    combined.includes('failed to allocate videosource')
  ) {
    return {
      message:
        'A câmera está em uso por outro app ou falhou ao iniciar o vídeo. Feche outros apps, tente novamente ou use a câmera nativa abaixo.',
      reason,
    };
  }

  if (
    combined.includes('overconstrained') ||
    combined.includes('notfound') ||
    combined.includes('devicesnotfound') ||
    combined.includes('requested device not found') ||
    combined.includes('no cameras')
  ) {
    return {
      message:
        'Nenhuma câmera compatível respondeu ao leitor ao vivo neste dispositivo. Use o botão abaixo para tirar foto pela câmera nativa.',
      reason,
    };
  }

  if (combined.includes('security')) {
    return {
      message:
        'O navegador ou WebView bloqueou o acesso à câmera ao vivo por política de segurança. Tire uma foto pela câmera nativa abaixo.',
      reason,
    };
  }

  return {
    message:
      'Não foi possível abrir o vídeo ao vivo da câmera neste aparelho. Veja o motivo técnico abaixo ou tire uma foto pela câmera nativa.',
    reason,
  };
}

export function classifyCameraErrorMessage(err: unknown): string {
  return classifyCameraError(err).message;
}

function isFatalCameraEnvironmentOrPermissionError(err: unknown): boolean {
  const reason = extractRealCameraErrorReason(err).toLowerCase();
  return (
    reason.includes('insecure_camera_context') ||
    reason.includes('media_devices_unavailable') ||
    reason.includes('camera_container_not_mounted') ||
    reason.includes('camera streaming not supported') ||
    reason.includes('notallowed') ||
    reason.includes('permission') ||
    reason.includes('denied') ||
    reason.includes('security')
  );
}

export async function cleanupHtml5QrcodeInstance(
  scanner: Html5Qrcode | null | undefined
): Promise<void> {
  if (!scanner) return;
  try {
    if (scanner.isScanning) {
      await scanner.stop();
    }
  } catch {
    // Ignore stop error if scanner wasn't actively scanning
  }
  try {
    scanner.clear();
  } catch {
    // Ignore clear error if DOM container already reset
  }
}

export async function startHtml5QrcodeWithFallback(params: {
  scanner: Html5Qrcode;
  containerId: string;
  config: Parameters<Html5Qrcode['start']>[1];
  onSuccess: Parameters<Html5Qrcode['start']>[2];
  onError: Parameters<Html5Qrcode['start']>[3];
  isCancelled: () => boolean;
}): Promise<void> {
  const { scanner, containerId, config, onSuccess, onError, isCancelled } =
    params;

  if (isInsecureCameraContext()) {
    throw new Error('INSECURE_CAMERA_CONTEXT');
  }

  if (!isLiveCameraSupported()) {
    throw new Error('MEDIA_DEVICES_UNAVAILABLE');
  }

  if (typeof document !== 'undefined') {
    const containerEl = document.getElementById(containerId);
    if (!containerEl || !containerEl.isConnected) {
      throw new Error('CAMERA_CONTAINER_NOT_MOUNTED');
    }
  }

  const baseConfig = config ?? { fps: 12 };

  // 1. Primary attempt: rear camera as ideal preference (never exact), passed via videoConstraints
  try {
    await scanner.start(
      { facingMode: 'environment' },
      {
        ...baseConfig,
        videoConstraints: { facingMode: { ideal: 'environment' } },
      },
      onSuccess,
      onError
    );
    return;
  } catch (primaryErr) {
    await cleanupHtml5QrcodeInstance(scanner);
    if (
      isCancelled() ||
      isFatalCameraEnvironmentOrPermissionError(primaryErr)
    ) {
      throw primaryErr;
    }

    let lastFallbackErr: unknown = primaryErr;

    // 2. Fallback: enumerate all cameras and try rear cameras first, then ANY remaining camera
    try {
      const cameras = await Html5Qrcode.getCameras();
      if (isCancelled()) return;

      if (cameras && cameras.length > 0) {
        const rearRegex = /back|rear|traseira|environment|main|wide/i;
        const rearCameras = cameras.filter((cam) =>
          rearRegex.test(cam.label || '')
        );
        const otherCameras = cameras.filter(
          (cam) => !rearRegex.test(cam.label || '')
        );
        const orderedCameras = [...rearCameras, ...otherCameras].filter(
          (cam, idx, arr) =>
            Boolean(cam?.id) &&
            arr.findIndex((other) => other.id === cam.id) === idx
        );

        const { videoConstraints: _ignored, ...deviceConfig } = baseConfig;

        for (const cam of orderedCameras) {
          if (isCancelled()) return;
          try {
            await scanner.start(cam.id, deviceConfig, onSuccess, onError);
            return;
          } catch (camErr) {
            await cleanupHtml5QrcodeInstance(scanner);
            lastFallbackErr = camErr;
            if (isFatalCameraEnvironmentOrPermissionError(camErr)) {
              throw camErr;
            }
          }
        }
      }
    } catch (enumErr) {
      if (isFatalCameraEnvironmentOrPermissionError(enumErr)) {
        throw enumErr;
      }
      lastFallbackErr = enumErr;
    }

    if (isCancelled()) return;

    // 3. Final fallback: open any available video camera with unconstrained {} videoConstraints
    await cleanupHtml5QrcodeInstance(scanner);
    try {
      await scanner.start(
        { facingMode: 'user' },
        {
          ...baseConfig,
          videoConstraints: {},
        },
        onSuccess,
        onError
      );
      return;
    } catch (unconstrainedErr) {
      await cleanupHtml5QrcodeInstance(scanner);
      throw unconstrainedErr || lastFallbackErr || primaryErr;
    }
  }
}
