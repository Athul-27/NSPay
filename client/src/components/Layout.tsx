import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import * as api from "../lib/api";
import type { Notification, Role } from "../lib/types";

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

function NavLinkItem({ item, onClick }: { item: NavItem; onClick?: () => void }) {
  return (
    <NavLink
      to={item.to}
      end={item.to === "/"}
      onClick={onClick}
      className={({ isActive }) =>
        `block rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
          isActive
            ? "bg-indigo-50 text-indigo-700"
            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        }`
      }
    >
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
      /* keep stale data */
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
        /* ignore */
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
        className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
        aria-label="Notifications"
      >
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"
          />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
            <span className="text-sm font-semibold text-slate-800">Notifications</span>
            {unread > 0 && (
              <button
                type="button"
                className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
                onClick={async () => {
                  await api.markAllNotificationsRead().catch(() => undefined);
                  await refresh();
                }}
              >
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 && (
              <p className="px-4 py-6 text-center text-sm text-slate-400">No notifications</p>
            )}
            {notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => void openNotification(n)}
                className={`block w-full border-b border-slate-50 px-4 py-2.5 text-left hover:bg-slate-50 ${
                  n.read ? "" : "bg-indigo-50/40"
                }`}
              >
                <p className="text-sm font-medium text-slate-800">
                  {!n.read && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-indigo-500 align-middle" />}
                  {n.title}
                </p>
                <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{n.message}</p>
                <p className="mt-0.5 text-[11px] text-slate-400">{api.formatDateTime(n.createdAt)}</p>
              </button>
            ))}
          </div>
          <div className="px-4 py-2 text-center">
            <Link to="/notifications" className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
              View all
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const items = NAV_ITEMS.filter((i) => user && i.roles.includes(user.role));

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
              P
            </div>
            <span className="hidden text-sm font-semibold text-slate-900 sm:block">
              ProcureFlow
            </span>
          </div>
          <div className="flex items-center gap-2">
            <NotificationBell />
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium leading-tight text-slate-800">{user?.name}</p>
              <p className="text-xs leading-tight text-slate-400">
                {user?.role}
                {user?.department ? ` · ${user.department}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate("/login");
              }}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              Log out
            </button>
          </div>
        </div>
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2 sm:hidden">
          {items.map((item) => (
            <NavLinkItem key={item.to} item={item} />
          ))}
        </nav>
      </header>
      <div className="mx-auto flex max-w-7xl gap-6 px-4 py-6 sm:px-6">
        <aside className="hidden w-52 shrink-0 md:block">
          <nav className="sticky top-20 flex flex-col gap-1">
            {items.map((item) => (
              <NavLinkItem key={item.to} item={item} />
            ))}
          </nav>
        </aside>
        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}