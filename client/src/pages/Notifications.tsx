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

function BellIcon() {
  return (
    <svg
      className="h-5 w-5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M10 2.75a4.75 4.75 0 0 0-4.75 4.75v2.3L4 12.75h12l-1.25-2.95V7.5A4.75 4.75 0 0 0 10 2.75Z"
      />
      <path strokeLinecap="round" d="M8.25 15.5a1.75 1.75 0 0 0 3.5 0" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="m5 10.5 3.25 3L15 6.75" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
    >
      <path strokeLinecap="round" d="m5.5 5.5 9 9m0-9-9 9" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <circle cx="10" cy="10" r="7.25" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 6v4.25l2.75 1.6" />
    </svg>
  );
}

function ReceiptIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M5 3.5h10v13l-1.75-1.25L11.5 17l-1.75-1.25L8 17l-1.75-1.25L4.5 17v-13Z"
      />
      <path strokeLinecap="round" d="M7 7h6M7 10h6M7 13h3.5" />
    </svg>
  );
}

function NotificationTypeIcon({ type }: { type: string }) {
  const config =
    type === "APPROVED" ||
    type === "AUTO_APPROVED" ||
    type === "REIMBURSEMENT_APPROVED"
      ? { chip: "bg-success-soft text-success-strong", icon: <CheckIcon /> }
      : type === "REJECTED" || type === "REIMBURSEMENT_REJECTED"
        ? { chip: "bg-danger-soft text-danger-strong", icon: <CrossIcon /> }
        : type === "APPROVAL_REQUIRED"
          ? { chip: "bg-warning-soft text-warning-strong", icon: <ClockIcon /> }
          : type === "REIMBURSEMENT_SUBMITTED"
            ? { chip: "bg-info-soft text-info-strong", icon: <ReceiptIcon /> }
            : { chip: "bg-accent-soft text-accent-strong", icon: <BellIcon /> };
  return (
    <span
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-control ${config.chip}`}
    >
      {config.icon}
    </span>
  );
}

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
    <div className="space-y-6">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
            <BellIcon />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
              Notifications
            </h1>
            <p className="mt-1 text-sm text-ink-muted">
              Updates on your requests and approvals
            </p>
          </div>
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
        <Card className="divide-y divide-border">
          {notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                if (!n.read) void markRead(n.id);
              }}
              className={`block w-full px-5 py-4 text-left transition-colors ${
                n.read
                  ? "cursor-default hover:bg-surface-sunken/60"
                  : "cursor-pointer bg-accent-soft/40 hover:bg-accent-soft/60"
              }`}
            >
              <div className="flex items-start gap-3">
                <NotificationTypeIcon type={n.type} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-ink">
                      {!n.read && (
                        <span className="mr-2 inline-block h-2 w-2 rounded-full bg-accent align-middle" />
                      )}
                      {n.title}
                    </p>
                    <span className="shrink-0 text-xs text-ink-faint">
                      {formatDateTime(n.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-ink-muted">{n.message}</p>
                </div>
              </div>
            </button>
          ))}
        </Card>
      )}
    </div>
  );
}