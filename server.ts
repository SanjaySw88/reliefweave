import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import type { ApiRequest, ApiResponse } from './src/server/handlers/_lib/http.ts';
import { routeApiRequest } from './src/server/router.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer(): Promise<void> {
  const app = express();
  const port = 3000;

  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  // Mount all /api/* endpoints through the same router used by api/[...route].ts
  app.use('/api', async (req: Request, res: Response): Promise<void> => {
    try {
      await routeApiRequest(req as unknown as ApiRequest, res as unknown as ApiResponse);
    } catch {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal server error.' });
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`RELIEFWEAVE server running on http://0.0.0.0:${port}`);
  });
}

void startServer();
