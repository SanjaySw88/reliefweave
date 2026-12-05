import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest } from '../_lib/authGuard.ts';
import { extractFieldErrors } from '../../src/utils/registrationValidation.ts';
import {
  adjustItemQuantitySchema,
  reviewRequestDecisionSchema,
} from '../../src/utils/stage3Validation.ts';

export async function handleAdminRequestReview(
  req: ApiRequest,
  res: ApiResponse,
  clientOverride?: SupabaseClient
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const auth = await authenticateApiRequest(req, ['admin'], clientOverride);
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  const rawBody =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const action = rawBody.action;

  if (action === 'review') {
    const parsed = reviewRequestDecisionSchema.safeParse(rawBody);
    if (!parsed.success) {
      const fieldErrors = extractFieldErrors(parsed.error);
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'A valid decision and reason are required.',
        fieldErrors,
      });
      return;
    }

    const input = parsed.data;
    const { data, error } = await auth.client.rpc('review_relief_request', {
      p_request_id: input.requestId,
      p_admin_profile_id: auth.profile.id,
      p_decision: input.decision,
      p_reason: input.reason,
    });

    if (error) {
      res.status(400).json({
        error: error.message || 'Unable to record your review decision.',
      });
      return;
    }

    const updated = Array.isArray(data) ? data[0] : data;
    res.status(200).json({ request: updated });
    return;
  }

  if (action === 'adjust_item') {
    const parsed = adjustItemQuantitySchema.safeParse(rawBody);
    if (!parsed.success) {
      const fieldErrors = extractFieldErrors(parsed.error);
      res.status(400).json({
        error:
          parsed.error.issues[0]?.message ??
          'A valid approved quantity and explanation are required.',
        fieldErrors,
      });
      return;
    }

    const input = parsed.data;
    const { data, error } = await auth.client.rpc('adjust_request_item_quantity', {
      p_request_id: input.requestId,
      p_request_item_id: input.requestItemId,
      p_admin_profile_id: auth.profile.id,
      p_approved_quantity: input.approvedQuantity,
      p_explanation: input.explanation,
    });

    if (error) {
      res.status(400).json({
        error: error.message || 'Unable to adjust the approved item quantity.',
      });
      return;
    }

    const updatedItem = Array.isArray(data) ? data[0] : data;
    res.status(200).json({ item: updatedItem });
    return;
  }

  res.status(400).json({ error: 'Action must be either review or adjust_item.' });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAdminRequestReview(req, res);
}
