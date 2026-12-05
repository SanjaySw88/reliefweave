import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import type { ApiRequest, ApiResponse } from './api/_lib/http.ts';
import healthHandler from './api/health.ts';
import verifyRoleHandler from './api/auth/verify-role.ts';
import registerHandler from './api/auth/register.ts';
import meHandler from './api/auth/me.ts';
import completeOAuthProfileHandler from './api/auth/complete-oauth-profile.ts';
import resourcesHandler from './api/resources/index.ts';
import beneficiaryRequestsHandler from './api/beneficiary/requests.ts';
import providerInventoryHandler from './api/provider/inventory.ts';
import adminRequestsHandler from './api/admin/requests.ts';
import adminRequestReviewHandler from './api/admin/request-review.ts';
import adminAllocationsHandler from './api/admin/allocations.ts';
import adminOrdersHandler from './api/admin/orders.ts';
import providerContributionsHandler from './api/provider/contributions.ts';
import providerDeliveriesHandler from './api/provider/deliveries.ts';
import beneficiaryDeliveriesHandler from './api/beneficiary/deliveries.ts';
import adminDeliveriesHandler from './api/admin/deliveries.ts';
import adminAnalyticsHandler from './api/admin/analytics.ts';
import adminBeneficiariesHandler from './api/admin/beneficiaries/index.ts';
import adminBeneficiaryUpdateHandler from './api/admin/beneficiaries/update.ts';
import adminProvidersHandler from './api/admin/providers/index.ts';
import adminProviderUpdateHandler from './api/admin/providers/update.ts';
import adminInventoryHandler from './api/admin/inventory.ts';
import adminOperationsHandler from './api/admin/operations.ts';
import beneficiaryProfileHandler from './api/beneficiary/profile.ts';
import notificationsHandler from './api/notifications/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type ApiHandler = (req: ApiRequest, res: ApiResponse) => void | Promise<void>;

function adaptVercelHandler(handler: ApiHandler) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      await handler(req as unknown as ApiRequest, res as unknown as ApiResponse);
    } catch {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal server error.' });
      }
    }
  };
}

async function startServer(): Promise<void> {
  const app = express();
  const port = 3000;

  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  // Mount Vercel-compatible serverless functions under /api/*
  app.all('/api/health', adaptVercelHandler(healthHandler));
  app.all('/api/auth/register', adaptVercelHandler(registerHandler));
  app.all('/api/auth/me', adaptVercelHandler(meHandler));
  app.all('/api/auth/verify-role', adaptVercelHandler(verifyRoleHandler));
  app.all('/api/auth/complete-oauth-profile', adaptVercelHandler(completeOAuthProfileHandler));
  app.all('/api/resources', adaptVercelHandler(resourcesHandler));
  app.all('/api/beneficiary/requests', adaptVercelHandler(beneficiaryRequestsHandler));
  app.all('/api/beneficiary/deliveries', adaptVercelHandler(beneficiaryDeliveriesHandler));
  app.all('/api/beneficiary/profile', adaptVercelHandler(beneficiaryProfileHandler));
  app.all('/api/provider/inventory', adaptVercelHandler(providerInventoryHandler));
  app.all('/api/provider/contributions', adaptVercelHandler(providerContributionsHandler));
  app.all('/api/provider/deliveries', adaptVercelHandler(providerDeliveriesHandler));
  app.all('/api/admin/requests', adaptVercelHandler(adminRequestsHandler));
  app.all('/api/admin/request-review', adaptVercelHandler(adminRequestReviewHandler));
  app.all('/api/admin/allocations', adaptVercelHandler(adminAllocationsHandler));
  app.all('/api/admin/orders', adaptVercelHandler(adminOrdersHandler));
  app.all('/api/admin/deliveries', adaptVercelHandler(adminDeliveriesHandler));
  app.all('/api/admin/analytics', adaptVercelHandler(adminAnalyticsHandler));
  app.all('/api/admin/beneficiaries', adaptVercelHandler(adminBeneficiariesHandler));
  app.all('/api/admin/beneficiaries/update', adaptVercelHandler(adminBeneficiaryUpdateHandler));
  app.all('/api/admin/providers', adaptVercelHandler(adminProvidersHandler));
  app.all('/api/admin/providers/update', adaptVercelHandler(adminProviderUpdateHandler));
  app.all('/api/admin/inventory', adaptVercelHandler(adminInventoryHandler));
  app.all('/api/admin/operations', adaptVercelHandler(adminOperationsHandler));
  app.all('/api/notifications', adaptVercelHandler(notificationsHandler));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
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
