import { useCallback, useEffect, useState } from "react";
import {
  errorMessage,
  formatDateTime,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../lib/api";
import type { Notification } from "../lib/types";
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  PageSpinner,
} from "../components/ui";

export default function Notifications() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await listNotifications();
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function markRead(id: string) {
    try {
      await markNotificationRead(id);
      setNotifications((ns) => ns.map((n) => (n.id === id ? { ...n, read: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function markAll() {
    setMarkingAll(true);
    try {
      await markAllNotificationsRead();
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Notifications</h1>
          <p className="text-sm text-slate-500">Updates on your requests and approvals</p>
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={unreadCount === 0 || markingAll}
          onClick={() => void markAll()}
        >
          Mark all read
        </Button>
      </div>

      {error && <ErrorBanner message={error} />}

      {loading ? (
        <PageSpinner />
      ) : notifications.length === 0 ? (
        <EmptyState
          title="No notifications"
          message="You're all caught up — nothing new to see."
        />
      ) : (
        <Card className="divide-y divide-slate-100">
          {notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                if (!n.read) void markRead(n.id);
              }}
              className={`block w-full px-5 py-4 text-left ${
                n.read ? "cursor-default" : "cursor-pointer bg-indigo-50/50 hover:bg-indigo-50"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-medium text-slate-900">
                  {!n.read && (
                    <span className="mr-2 inline-block h-2 w-2 rounded-full bg-indigo-500 align-middle" />
                  )}
                  {n.title}
                </p>
                <span className="shrink-0 text-xs text-slate-400">
                  {formatDateTime(n.createdAt)}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-600">{n.message}</p>
            </button>
          ))}
        </Card>
      )}
    </div>
  );
}
