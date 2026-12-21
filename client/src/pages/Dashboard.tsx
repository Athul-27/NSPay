import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  errorMessage,
  formatDate,
  formatMoney,
  getRollup,
  listRequests,
} from "../lib/api";
import type { RollupResponse } from "../lib/api";
import type { PurchaseRequest, RequestStatus } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  PageSpinner,
  StatusBadge,
  TypeBadge,
} from "../components/ui";

function DashboardIcon() {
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
        d="M3 10.5 10 4l7 6.5M5 9v7.5h3.5V12h3v4.5H15V9"
      />
    </svg>
  );
}

function TotalIcon() {
  return (
    <svg
      className="h-4.5 w-4.5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3.5 4.5h13M3.5 4.5v11h13v-11M3.5 8.5h13"
      />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      className="h-4.5 w-4.5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <circle cx="10" cy="10" r="7.25" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 6.5V10l2.5 1.5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      className="h-4.5 w-4.5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <circle cx="10" cy="10" r="7.25" />
      <path strokeLinecap="round" strokeLinejoin="round" d="m7 10 2 2 4-4.5" />
    </svg>
  );
}

function RejectIcon() {
  return (
    <svg
      className="h-4.5 w-4.5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <circle cx="10" cy="10" r="7.25" />
      <path strokeLinecap="round" d="m7.5 7.5 5 5m0-5-5 5" />
    </svg>
  );
}

function ChartIcon() {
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
        d="M3.5 16.5h13M5.5 16.5v-5m4 5V5m4 11.5v-8"
      />
    </svg>
  );
}

function StatCard({
  label,
  value,
  valueClass,
  chipClass,
  icon,
}: {
  label: string;
  value: number;
  valueClass: string;
  chipClass: string;
  icon: ReactNode;
}) {
  return (
    <Card className="p-6">
      <div className="flex items-center gap-3">
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-control ${chipClass}`}
        >
          {icon}
        </span>
        <p className="text-[13px] font-medium uppercase tracking-wide text-ink-faint">
          {label}
        </p>
      </div>
      <p className={`mt-3 text-[28px] font-semibold tracking-[-0.02em] tabular-nums ${valueClass}`}>
        {value}
      </p>
    </Card>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rollup, setRollup] = useState<RollupResponse | null>(null);
  const [rollupLoading, setRollupLoading] = useState(true);
  const [rollupError, setRollupError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listRequests()
      .then((res) => {
        if (active) setRequests(res.requests);
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    getRollup()
      .then((res) => {
        if (active) setRollup(res);
      })
      .catch((e) => {
        if (active) setRollupError(errorMessage(e));
      })
      .finally(() => {
        if (active) setRollupLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const countBy = (status: RequestStatus) =>
    requests.filter((r) => r.status === status).length;
  const recent = [...requests]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);
  const canApprove = user?.role === "APPROVER" || user?.role === "ADMIN";

  return (
    <div className="space-y-6">
      <div className="mb-8 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
          <DashboardIcon />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Your purchase requests at a glance
          </p>
        </div>
      </div>

      {loading ? (
        <PageSpinner />
      ) : error ? (
        <ErrorBanner message={error} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
            <StatCard
              label="Total"
              value={requests.length}
              valueClass="text-ink"
              chipClass="bg-accent-soft text-accent-strong"
              icon={<TotalIcon />}
            />
            <StatCard
              label="Pending"
              value={countBy("PENDING")}
              valueClass="text-warning"
              chipClass="bg-warning-soft text-warning-strong"
              icon={<ClockIcon />}
            />
            <StatCard
              label="Approved"
              value={countBy("APPROVED")}
              valueClass="text-success"
              chipClass="bg-success-soft text-success-strong"
              icon={<CheckIcon />}
            />
            <StatCard
              label="Rejected"
              value={countBy("REJECTED")}
              valueClass="text-danger"
              chipClass="bg-danger-soft text-danger-strong"
              icon={<RejectIcon />}
            />
          </div>

          <Card className="p-6">
            <h2 className="mb-5 text-[15px] font-semibold text-ink">
              Quick actions
            </h2>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => navigate("/requests/new")}>New Request</Button>
              {canApprove && (
                <Button variant="secondary" onClick={() => navigate("/approvals")}>
                  Approval queue
                </Button>
              )}
              <Button variant="secondary" onClick={() => navigate("/travel")}>
                Travel
              </Button>
            </div>
          </Card>

          <Card>
            <div className="border-b border-border px-5 py-4">
              <h2 className="text-[15px] font-semibold text-ink">
                Recent requests
              </h2>
            </div>
            {recent.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No requests yet"
                  message="Create your first purchase request to get started."
                  action={
                    <Button onClick={() => navigate("/requests/new")}>New Request</Button>
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {recent.map((r) => (
                  <li key={r.id}>
                    <Link
                      to={`/requests/${r.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-surface-sunken/60"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm font-medium text-ink">
                          {r.title}
                        </span>
                        <TypeBadge type={r.type} />
                        <StatusBadge status={r.status} />
                      </span>
                      <span className="flex items-center gap-4">
                        <span className="text-sm font-medium text-ink tabular-nums">
                          {formatMoney(r.amount, r.currency)}
                        </span>
                        <span className="text-xs text-ink-faint">
                          {formatDate(r.createdAt)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      <Card className="p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
            <ChartIcon />
          </div>
          <h2 className="text-[15px] font-semibold text-ink">
            Monthly project cost
          </h2>
        </div>
        {rollupLoading ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-ink-faint">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-border border-t-accent" />
            Loading…
          </div>
        ) : rollupError ? (
          <div className="mt-4">
            <ErrorBanner message={rollupError} />
          </div>
        ) : rollup ? (
          <>
            <p className="mt-4 text-3xl font-semibold tracking-[-0.02em] tabular-nums text-ink">
              {formatMoney(rollup.currentMonthUsd, "USD")}
            </p>
            <p className="mt-0.5 text-xs text-ink-faint">spent this month</p>
            {rollup.projects.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No project-tagged requests yet"
                  message="Tag requests with a project to see cost rollups here."
                />
              </div>
            ) : (
              <ul className="mt-5 divide-y divide-border">
                {rollup.projects.map((p) => (
                  <li
                    key={p.projectId}
                    className="flex flex-wrap items-center justify-between gap-2 py-4"
                  >
                    <span className="text-sm font-medium text-ink">
                      {p.projectId}
                    </span>
                    <span className="flex flex-wrap items-center gap-4">
                      <span className="text-sm font-medium text-ink tabular-nums">
                        {formatMoney(p.currentMonthUsd, "USD")}{" "}
                        <span className="font-normal text-ink-muted">
                          this month
                        </span>
                      </span>
                      <span className="text-sm text-ink-muted tabular-nums">
                        {formatMoney(p.totalUsd, "USD")}{" "}
                        <span className="text-ink-faint">total</span>
                      </span>
                      <span className="text-xs text-ink-faint">
                        {p.count} {p.count === 1 ? "request" : "requests"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}
      </Card>
    </div>
  );
}