import type { ApiRequest, ApiResponse } from './handlers/_lib/http.js';
import healthHandler from './handlers/health.js';
import verifyRoleHandler from './handlers/auth/verify-role.js';
import registerHandler from './handlers/auth/register.js';
import meHandler from './handlers/auth/me.js';
import completeOAuthProfileHandler from './handlers/auth/complete-oauth-profile.js';
import resourcesHandler from './handlers/resources/index.js';
import notificationsHandler from './handlers/notifications/index.js';
import beneficiaryRequestsHandler from './handlers/beneficiary/requests.js';
import beneficiaryDeliveriesHandler from './handlers/beneficiary/deliveries.js';
import beneficiaryProfileHandler from './handlers/beneficiary/profile.js';
import providerInventoryHandler from './handlers/provider/inventory.js';
import providerContributionsHandler from './handlers/provider/contributions.js';
import providerDeliveriesHandler from './handlers/provider/deliveries.js';
import adminRequestsHandler from './handlers/admin/requests.js';
import adminRequestReviewHandler from './handlers/admin/request-review.js';
import adminAllocationsHandler from './handlers/admin/allocations.js';
import adminOrdersHandler from './handlers/admin/orders.js';
import adminDeliveriesHandler from './handlers/admin/deliveries.js';
import adminAnalyticsHandler from './handlers/admin/analytics.js';
import adminBeneficiariesHandler from './handlers/admin/beneficiaries/index.js';
import adminBeneficiaryUpdateHandler from './handlers/admin/beneficiaries/update.js';
import adminProvidersHandler from './handlers/admin/providers/index.js';
import adminProviderUpdateHandler from './handlers/admin/providers/update.js';
import adminInventoryHandler from './handlers/admin/inventory.js';
import adminOperationsHandler from './handlers/admin/operations.js';

export type ApiHandler = (req: ApiRequest, res: ApiResponse) => void | Promise<void>;

export const API_ROUTE_HANDLERS: Readonly<Record<string, ApiHandler>> = {
  health: healthHandler,
  'auth/register': registerHandler,
  'auth/me': meHandler,
  'auth/verify-role': verifyRoleHandler,
  'auth/complete-oauth-profile': completeOAuthProfileHandler,
  resources: resourcesHandler,
  notifications: notificationsHandler,
  'beneficiary/requests': beneficiaryRequestsHandler,
  'beneficiary/deliveries': beneficiaryDeliveriesHandler,
  'beneficiary/profile': beneficiaryProfileHandler,
  'provider/inventory': providerInventoryHandler,
  'provider/contributions': providerContributionsHandler,
  'provider/deliveries': providerDeliveriesHandler,
  'admin/requests': adminRequestsHandler,
  'admin/request-review': adminRequestReviewHandler,
  'admin/allocations': adminAllocationsHandler,
  'admin/orders': adminOrdersHandler,
  'admin/deliveries': adminDeliveriesHandler,
  'admin/analytics': adminAnalyticsHandler,
  'admin/beneficiaries': adminBeneficiariesHandler,
  'admin/beneficiaries/update': adminBeneficiaryUpdateHandler,
  'admin/providers': adminProvidersHandler,
  'admin/providers/update': adminProviderUpdateHandler,
  'admin/inventory': adminInventoryHandler,
  'admin/operations': adminOperationsHandler,
};

function normalizePath(raw: string): string {
  const withoutQuery = raw.split('?')[0]?.split('#')[0] ?? '';
  let decoded = withoutQuery;
  try {
    decoded = decodeURIComponent(withoutQuery);
  } catch {
    decoded = withoutQuery;
  }

  const collapsed = decoded.replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  if (collapsed === 'api') {
    return '';
  }
  if (collapsed.startsWith('api/')) {
    return collapsed.slice(4).replace(/^\/+|\/+$/g, '');
  }
  return collapsed;
}

export function extractApiRoutePath(req: ApiRequest): string {
  const rawUrl = req.originalUrl || req.url;
  if (typeof rawUrl === 'string' && rawUrl.trim().length > 0) {
    const fromUrl = normalizePath(rawUrl);
    if (fromUrl && fromUrl !== '[...route]') {
      return fromUrl;
    }
  }

  const routeParam = req.query?.route ?? req.query?.['...route'];
  if (Array.isArray(routeParam)) {
    return normalizePath(routeParam.join('/'));
  }
  if (typeof routeParam === 'string') {
    return normalizePath(routeParam);
  }

  return '';
}

export async function routeApiRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
  const routePath = extractApiRoutePath(req);
  const handler = Object.prototype.hasOwnProperty.call(API_ROUTE_HANDLERS, routePath)
    ? API_ROUTE_HANDLERS[routePath]
    : undefined;

  if (!handler) {
    res.status(404).json({ error: 'API route not found.' });
    return;
  }

  await handler(req, res);
}
