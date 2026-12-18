import { useEffect, useState } from "react";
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

function StatCard({
  label,
  value,
  valueClass,
}: {
  label: string;
  value: number;
  valueClass: string;
}) {
  return (
    <Card className="p-5">
      <p className="text-xs uppercase text-slate-400">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${valueClass}`}>{value}</p>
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
      <div>
        <h1 className="text-xl font-bold text-slate-900">Dashboard</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Your purchase requests at a glance
        </p>
      </div>

      {loading ? (
        <PageSpinner />
      ) : error ? (
        <ErrorBanner message={error} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Total" value={requests.length} valueClass="text-slate-900" />
            <StatCard label="Pending" value={countBy("PENDING")} valueClass="text-amber-600" />
            <StatCard
              label="Approved"
              value={countBy("APPROVED")}
              valueClass="text-emerald-600"
            />
            <StatCard
              label="Rejected"
              value={countBy("REJECTED")}
              valueClass="text-rose-600"
            />
          </div>

          <Card className="p-5">
            <h2 className="text-sm font-semibold text-slate-900">Quick actions</h2>
            <div className="mt-3 flex flex-wrap gap-2">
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
            <div className="border-b border-slate-100 px-5 py-3">
              <h2 className="text-sm font-semibold text-slate-900">Recent requests</h2>
            </div>
            {recent.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  title="No requests yet"
                  message="Create your first purchase request to get started."
                  action={
                    <Button onClick={() => navigate("/requests/new")}>New Request</Button>
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {recent.map((r) => (
                  <li key={r.id}>
                    <Link
                      to={`/requests/${r.id}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-900">
                          {r.title}
                        </span>
                        <TypeBadge type={r.type} />
                        <StatusBadge status={r.status} />
                      </span>
                      <span className="flex items-center gap-4">
                        <span className="text-sm font-medium text-slate-700">
                          {formatMoney(r.amount, r.currency)}
                        </span>
                        <span className="text-xs text-slate-400">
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

      <Card className="p-5">
        <h2 className="text-sm font-semibold text-slate-900">
          Monthly project cost
        </h2>
        {rollupLoading ? (
          <div className="mt-3 flex items-center gap-2 text-sm text-slate-400">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-indigo-600" />
            Loading…
          </div>
        ) : rollupError ? (
          <div className="mt-3">
            <ErrorBanner message={rollupError} />
          </div>
        ) : rollup ? (
          <>
            <p className="mt-3 text-3xl font-bold text-slate-900">
              {formatMoney(rollup.currentMonthUsd, "USD")}
            </p>
            <p className="text-xs uppercase text-slate-400">spent this month</p>
            {rollup.projects.length === 0 ? (
              <p className="mt-3 text-sm text-slate-400">
                No project-tagged requests yet
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100">
                {rollup.projects.map((p) => (
                  <li
                    key={p.projectId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <span className="text-sm font-medium text-slate-900">
                      {p.projectId}
                    </span>
                    <span className="flex flex-wrap items-center gap-4">
                      <span className="text-sm font-medium text-slate-700">
                        {formatMoney(p.currentMonthUsd, "USD")} this month
                      </span>
                      <span className="text-sm text-slate-700">
                        {formatMoney(p.totalUsd, "USD")} total
                      </span>
                      <span className="text-xs text-slate-400">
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