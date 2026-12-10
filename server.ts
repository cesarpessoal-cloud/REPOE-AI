import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import consultarNotaHandler, {
  type ApiRequest,
  type ApiResponse,
} from './api/consultar-nota.ts';
import parsePhotoHandler from './api/nfce/parse-photo.ts';
import adminVerifyHandler from './api/admin/verify.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  const smallJson = express.json({ limit: '128kb' });
  const photoJson = express.json({ limit: '6mb' });

  const bridgeConsultarNota = (req: Request, res: Response) =>
    consultarNotaHandler(
      req as unknown as ApiRequest,
      res as unknown as ApiResponse
    );

  const bridgeParsePhoto = (req: Request, res: Response) =>
    parsePhotoHandler(
      req as unknown as ApiRequest,
      res as unknown as ApiResponse
    );

  const bridgeAdminVerify = (req: Request, res: Response) =>
    adminVerifyHandler(
      req as unknown as ApiRequest,
      res as unknown as ApiResponse
    );

  app.post('/api/consultar-nota', smallJson, bridgeConsultarNota);
  app.get('/api/consultar-nota', bridgeConsultarNota);
  app.options('/api/consultar-nota', bridgeConsultarNota);
  app.post('/api/nfce/parse', smallJson, bridgeConsultarNota);
  app.options('/api/nfce/parse', bridgeConsultarNota);
  app.post('/api/nfce/parse-photo', photoJson, bridgeParsePhoto);
  app.options('/api/nfce/parse-photo', bridgeParsePhoto);
  app.post('/api/admin/verify', smallJson, bridgeAdminVerify);
  app.options('/api/admin/verify', bridgeAdminVerify);

  app.use(
    (
      err: unknown,
      req: Request,
      res: Response,
      next: NextFunction
    ) => {
      if (!req.path.startsWith('/api/')) {
        next(err);
        return;
      }
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status?: unknown }).status === 'number'
          ? ((err as { status: number }).status)
          : 500;
      if (status === 413) {
        res.status(413).json({
          success: false,
          message:
            'O payload enviado excedeu o limite permitido (HTTP 413). Comprima a imagem ou use um PDF menor.',
        });
        return;
      }
      res.status(status).json({
        success: false,
        message:
          err instanceof Error
            ? `Erro na requisição ao servidor (HTTP ${status}): ${err.message}`
            : `Erro na requisição ao servidor (HTTP ${status}).`,
      });
    }
  );

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Repõe Aí server listening on port ${PORT}`);
  });
}

startServer();
