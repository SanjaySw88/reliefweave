import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApiRequest, ApiResponse } from '../_lib/http.ts';
import { authenticateApiRequest } from '../_lib/authGuard.ts';
import { extractFieldErrors } from '../../src/utils/registrationValidation.ts';
import { markNotificationReadSchema } from '../../src/utils/stage5Validation.ts';
import type { NotificationItemView } from '../../src/types/stage5.ts';

export async function handleNotifications(
  req: ApiRequest,
  res: ApiResponse,
  clientOverride?: SupabaseClient
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const auth = await authenticateApiRequest(
    req,
    ['admin', 'provider', 'beneficiary'],
    clientOverride
  );
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }

  if (req.method === 'GET') {
    const { data, error } = await auth.client
      .from('notifications')
      .select(
        'id, recipient_id, notification_type, title, message, reference_type, reference_id, is_read, read_at, created_at'
      )
      .eq('recipient_id', auth.profile.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      res.status(500).json({ error: 'Unable to load notifications.' });
      return;
    }

    const notifications = (data ?? []) as NotificationItemView[];
    const unreadCount = notifications.filter((item) => !item.is_read).length;

    res.status(200).json({
      notifications,
      unreadCount,
    });
    return;
  }

  // POST: mark_read or mark_all_read
  const rawBody =
    req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const parsed = markNotificationReadSchema.safeParse(rawBody);

  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message ?? 'Invalid notification update request.',
      fieldErrors: extractFieldErrors(parsed.error),
    });
    return;
  }

  const notificationId =
    parsed.data.action === 'mark_read' ? parsed.data.notificationId : null;

  const { data, error } = await auth.client.rpc('mark_notifications_read', {
    p_recipient_profile_id: auth.profile.id,
    p_notification_id: notificationId,
  });

  if (error) {
    const code = (error as { code?: string }).code;
    if (code === '42501') {
      res.status(403).json({ error: error.message });
      return;
    }
    res.status(400).json({ error: error.message || 'Unable to update notifications.' });
    return;
  }

  const row = Array.isArray(data) ? data[0] : data;
  res.status(200).json({
    updatedCount: Number((row as { updated_count?: number } | null)?.updated_count ?? 0),
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleNotifications(req, res);
}
