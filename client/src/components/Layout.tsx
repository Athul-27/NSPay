import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { ChatAssistant } from "./ChatAssistant";
import { useAuth } from "../context/AuthContext";
import * as api from "../lib/api";
import type { Notification, Role } from "../lib/types";
import { useTheme } from "../lib/theme";

interface NavItem {
  to: string;
  label: string;
  roles: Role[];
}

const ALL: Role[] = ["REQUESTER", "APPROVER", "ADMIN"];

const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Dashboard", roles: ALL },
  { to: "/requests", label: "Requests", roles: ALL },
  { to: "/requests/new", label: "New Request", roles: ALL },
  { to: "/approvals", label: "Approvals", roles: ["APPROVER", "ADMIN"] },
  { to: "/travel", label: "Travel", roles: ALL },
  { to: "/reimbursements", label: "Reimbursements", roles: ALL },
  { to: "/notifications", label: "Notifications", roles: ALL },
  { to: "/admin", label: "Admin", roles: ["ADMIN"] },
];

function DashboardIcon() {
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
        d="M3.5 3.5h5.25v5.25H3.5V3.5Zm7.75 0h5.25v5.25h-5.25V3.5Zm-7.75 7.75h5.25v5.25H3.5v-5.25Zm7.75 0h5.25v5.25h-5.25v-5.25Z"
      />
    </svg>
  );
}

function RequestsIcon() {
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
        d="M11.5 2.75h-6a1 1 0 0 0-1 1v12.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V6.75l-4-4Z"
      />
      <path strokeLinecap="round" strokeLinejoin="round" d="M11.5 2.75v4h4" />
    </svg>
  );
}

function NewRequestIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <circle cx="10" cy="10" r="7.25" />
      <path strokeLinecap="round" d="M10 6.75v6.5M6.75 10h6.5" />
    </svg>
  );
}

function ApprovalsIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <circle cx="10" cy="10" r="7.25" />
      <path strokeLinecap="round" strokeLinejoin="round" d="m7 10.25 2.1 2.1L13.25 8" />
    </svg>
  );
}

function TravelIcon() {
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
        d="M17.5 2.5 2.5 8.75l6 2.25m8.75-8.5-6.25 15-2.5-6.5m8.75-8.5-8.75 8.5"
      />
    </svg>
  );
}

function ReimbursementIcon() {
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

function BellIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      className={className}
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

function AdminIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <path strokeLinecap="round" d="M3 6.25h8.5M15.5 6.25H17M3 13.75h1.5M8.5 13.75H17" />
      <circle cx="13.5" cy="6.25" r="2" />
      <circle cx="6.5" cy="13.75" r="2" />
    </svg>
  );
}

function NavIcon({ to }: { to: string }) {
  switch (to) {
    case "/":
      return <DashboardIcon />;
    case "/requests":
      return <RequestsIcon />;
    case "/requests/new":
      return <NewRequestIcon />;
    case "/approvals":
      return <ApprovalsIcon />;
    case "/travel":
      return <TravelIcon />;
    case "/reimbursements":
      return <ReimbursementIcon />;
    case "/notifications":
      return <BellIcon />;
    case "/admin":
      return <AdminIcon />;
    default:
      return null;
  }
}

function NavLinkItem({ item, onClick }: { item: NavItem; onClick?: () => void }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === "/"}
      onClick={onClick}
      className={({ isActive }) =>
        `flex items-center gap-3 whitespace-nowrap rounded-control px-3.5 py-2.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          isActive
            ? "bg-accent-soft text-accent-strong"
            : "text-ink-muted hover:bg-surface-sunken hover:text-ink"
        }`
      }
    >
      <NavIcon to={item.to} />
      {item.label}
    </NavLink>
  );
}

function NotificationBell() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const refresh = useCallback(async () => {
    try {
      const res = await api.listNotifications(10);
      setNotifications(res.notifications);
      setUnread(res.unreadCount);
    } catch {
    }
  }, []);

  useEffect(() => {
    void refresh();
    const interval = setInterval(() => void refresh(), 45_000);
    return () => clearInterval(interval);
  }, [refresh]);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  async function openNotification(n: Notification) {
    if (!n.read) {
      try {
        await api.markNotificationRead(n.id);
      } catch {
      }
    }
    setOpen(false);
    navigate("/notifications");
  }

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative rounded-sm p-2.5 text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        aria-label="Notifications"
      >
        <BellIcon className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-pill bg-danger px-1 text-[10px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-3 w-[min(24rem,calc(100vw-2rem))] rounded-card border border-border bg-surface shadow-modal">
          <div className="flex items-center justify-between border-b border-border px-5 py-3">
            <span className="text-sm font-semibold text-ink">Notifications</span>
            {unread > 0 && (
              <button
                type="button"
                className="rounded-sm px-2 py-2 text-xs font-medium text-accent transition-colors hover:text-accent-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-1.5 sm:py-0.5"
                onClick={async () => {
                  await api.markAllNotificationsRead().catch(() => undefined);
                  await refresh();
                }}
              >
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {notifications.length === 0 && (
              <p className="px-5 py-8 text-center text-sm text-ink-faint">No notifications</p>
            )}
            {notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => void openNotification(n)}
                className={`block w-full border-b border-border px-5 py-3.5 text-left transition-colors ${
                  n.read
                    ? "hover:bg-surface-sunken"
                    : "bg-accent-soft/40 hover:bg-accent-soft/60"
                }`}
              >
                <p className="text-sm font-medium text-ink">
                  {!n.read && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" />}
                  {n.title}
                </p>
                <p className="mt-1 line-clamp-2 text-xs text-ink-muted">{n.message}</p>
                <p className="mt-1 text-[11px] text-ink-faint">{api.formatDateTime(n.createdAt)}</p>
              </button>
            ))}
          </div>
          <div className="px-5 py-3 text-center">
            <Link to="/notifications" className="text-xs font-medium text-accent transition-colors hover:text-accent-strong">
              View all
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Layout() {
  const { user, logout, logoutAll } = useAuth();
  const navigate = useNavigate();
  const items = NAV_ITEMS.filter((i) => user && i.roles.includes(user.role));
  const { theme, toggle } = useTheme();

  return (
    <div className="min-h-screen bg-canvas">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-control focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur">
        <div className="flex h-16 items-center justify-between gap-2 px-4 sm:gap-4 sm:px-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-control bg-gradient-to-br from-accent to-accent-strong text-[15px] font-bold text-white shadow-control">
              N
            </div>
            <span className="hidden text-[15px] font-semibold tracking-[-0.01em] text-ink sm:block">
              NSPay
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggle}
              aria-label={
                theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
              }
              className="flex h-10 w-10 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:h-9 sm:w-9"
            >
              {theme === "dark" ? (
                <svg
                  className="h-[18px] w-[18px]"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.6}
                >
                  <circle cx="10" cy="10" r="3.25" />
                  <path
                    strokeLinecap="round"
                    d="M10 2.75v1.5M10 15.75v1.5M2.75 10h1.5M15.75 10h1.5M4.9 4.9l1.05 1.05M14.05 14.05l1.05 1.05M15.1 4.9l-1.05 1.05M5.95 14.05l-1.05 1.05"
                  />
                </svg>
              ) : (
                <svg
                  className="h-[18px] w-[18px]"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.6}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M16.75 11.9A7 7 0 0 1 8.1 3.25a7 7 0 1 0 8.65 8.65Z"
                  />
                </svg>
              )}
            </button>
            <NotificationBell />
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium leading-tight text-ink">{user?.name}</p>
              <p className="text-xs leading-tight text-ink-faint">
                {user?.role}
                {user?.department ? ` · ${user.department}` : ""}
              </p>
            </div>
            {user && (
              <button
                type="button"
                onClick={async () => {
                  await logoutAll();
                  navigate("/login");
                }}
                className="rounded-control px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Log out everywhere
              </button>
            )}
            {user && (
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  navigate("/login");
                }}
                className="rounded-control px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Log out
              </button>
            )}
          </div>
        </div>
        <nav className="flex gap-1.5 overflow-x-auto px-4 pb-2.5 sm:hidden">
          {items.map((item) => (
            <NavLinkItem key={item.to} item={item} />
          ))}
        </nav>
      </header>
      <div className="flex gap-4 px-4 py-6 sm:gap-8 sm:px-8 sm:py-8">
        <aside className="hidden w-56 shrink-0 md:block">
          <nav className="sticky top-24 flex flex-col gap-1.5 rounded-card border border-border bg-surface p-2.5 shadow-card">
            {items.map((item) => (
              <NavLinkItem key={item.to} item={item} />
            ))}
          </nav>
        </aside>
        <main id="main-content" className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>
      <ChatAssistant />
    </div>
  );
}