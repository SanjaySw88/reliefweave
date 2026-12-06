import type { ApiRequest, ApiResponse } from './handlers/_lib/http.ts';
import healthHandler from './handlers/health.ts';
import verifyRoleHandler from './handlers/auth/verify-role.ts';
import registerHandler from './handlers/auth/register.ts';
import meHandler from './handlers/auth/me.ts';
import completeOAuthProfileHandler from './handlers/auth/complete-oauth-profile.ts';
import resourcesHandler from './handlers/resources/index.ts';
import notificationsHandler from './handlers/notifications/index.ts';
import beneficiaryRequestsHandler from './handlers/beneficiary/requests.ts';
import beneficiaryDeliveriesHandler from './handlers/beneficiary/deliveries.ts';
import beneficiaryProfileHandler from './handlers/beneficiary/profile.ts';
import providerInventoryHandler from './handlers/provider/inventory.ts';
import providerContributionsHandler from './handlers/provider/contributions.ts';
import providerDeliveriesHandler from './handlers/provider/deliveries.ts';
import adminRequestsHandler from './handlers/admin/requests.ts';
import adminRequestReviewHandler from './handlers/admin/request-review.ts';
import adminAllocationsHandler from './handlers/admin/allocations.ts';
import adminOrdersHandler from './handlers/admin/orders.ts';
import adminDeliveriesHandler from './handlers/admin/deliveries.ts';
import adminAnalyticsHandler from './handlers/admin/analytics.ts';
import adminBeneficiariesHandler from './handlers/admin/beneficiaries/index.ts';
import adminBeneficiaryUpdateHandler from './handlers/admin/beneficiaries/update.ts';
import adminProvidersHandler from './handlers/admin/providers/index.ts';
import adminProviderUpdateHandler from './handlers/admin/providers/update.ts';
import adminInventoryHandler from './handlers/admin/inventory.ts';
import adminOperationsHandler from './handlers/admin/operations.ts';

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
