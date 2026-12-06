import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Check, CheckCheck, RefreshCw } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../services/stage5/stage5Service';
import type { NotificationItemView } from '../../types/stage5';
import { toErrorMessage } from '../../utils/errorMessage';

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function NotificationMenu() {
  const { state } = useAuth();
  const accessToken = state.accessToken;

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItemView[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    const res = await fetchNotifications(accessToken);
    if (res.error || !res.data) {
      setError(toErrorMessage(res.error, 'Unable to load notifications.'));
    } else {
      setItems(res.data.notifications);
      setUnreadCount(res.data.unreadCount);
    }
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      void loadNotifications();
    }
  };

  const handleMarkRead = async (id: string) => {
    if (!accessToken || busyId) return;
    setBusyId(id);
    const res = await markNotificationRead(accessToken, id);
    if (!res.error) {
      setItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, is_read: true, read_at: new Date().toISOString() } : item
        )
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } else {
      setError(toErrorMessage(res.error, 'Unable to mark notification as read.'));
    }
    setBusyId(null);
  };

  const handleMarkAllRead = async () => {
    if (!accessToken || busyId || unreadCount === 0) return;
    setBusyId('all');
    const res = await markAllNotificationsRead(accessToken);
    if (!res.error) {
      const now = new Date().toISOString();
      setItems((prev) => prev.map((item) => ({ ...item, is_read: true, read_at: item.read_at ?? now })));
      setUnreadCount(0);
    } else {
      setError(toErrorMessage(res.error, 'Unable to mark notifications as read.'));
    }
    setBusyId(null);
  };

  if (!accessToken) {
    return null;
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : 'Notifications (no unread)'
        }
        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-rw-border bg-rw-surface px-2.5 sm:px-3 text-sm font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rw-accent"
      >
        <Bell className="h-4 w-4 text-rw-text-secondary shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">Notifications</span>
        {unreadCount > 0 && (
          <span className="font-mono tabular-nums text-xs font-semibold text-rw-accent">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications panel"
          className="absolute right-0 mt-2 w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-rw-border bg-rw-surface shadow-lg z-50 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 border-b border-rw-border px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-rw-text">Notifications</p>
              <p className="text-xs text-rw-text-secondary tabular-nums">
                {unreadCount} unread · {items.length} total
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  disabled={busyId !== null}
                  className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-md border border-rw-border bg-rw-bg px-3 text-xs font-medium text-rw-text hover:bg-rw-surface-secondary cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <CheckCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Mark all read</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadNotifications()}
                disabled={loading}
                aria-label="Refresh notifications"
                className="inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-md border border-rw-border bg-rw-bg text-rw-text-secondary hover:text-rw-text hover:bg-rw-surface-secondary cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-rw-border">
            {error && (
              <div className="p-4 text-sm text-rw-danger" role="alert">
                {error}
              </div>
            )}

            {!error && loading && items.length === 0 && (
              <div className="p-5 text-center text-xs text-rw-text-secondary">
                Loading notifications…
              </div>
            )}

            {!error && !loading && items.length === 0 && (
              <div className="p-6 text-center space-y-1">
                <p className="text-sm font-medium text-rw-text">No notifications yet</p>
                <p className="text-xs text-rw-text-secondary">
                  Delivery dispatch and status updates will appear here automatically.
                </p>
              </div>
            )}

            {items.map((item) => (
              <div
                key={item.id}
                className={`px-4 py-3 space-y-1.5 ${
                  item.is_read ? 'bg-rw-surface' : 'bg-rw-surface-secondary/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p
                    className={`text-sm leading-snug ${
                      item.is_read ? 'font-medium text-rw-text' : 'font-semibold text-rw-text'
                    }`}
                  >
                    {item.title}
                  </p>
                  <span className="text-xs text-rw-text-secondary tabular-nums whitespace-nowrap shrink-0">
                    {formatRelativeTime(item.created_at)}
                  </span>
                </div>
                <p className="text-xs text-rw-text-secondary leading-relaxed">{item.message}</p>
                <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-rw-text-secondary">
                  <span>{item.is_read ? 'Read' : 'Unread'}</span>
                  {!item.is_read && (
                    <button
                      type="button"
                      onClick={() => void handleMarkRead(item.id)}
                      disabled={busyId !== null}
                      className="inline-flex items-center gap-1 font-medium text-rw-accent hover:underline cursor-pointer disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Mark read</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
