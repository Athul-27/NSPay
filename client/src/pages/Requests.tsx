import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  errorMessage,
  exportRequests,
  formatDate,
  formatMoney,
  listRequests,
} from "../lib/api";
import type {
  ListParams,
  PurchaseRequest,
  RequestStatus,
  RequestType,
} from "../lib/types";
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Field,
  Input,
  PageSpinner,
  Select,
  StatusBadge,
  TypeBadge,
} from "../components/ui";

const TYPES: RequestType[] = ["MATERIAL", "SERVICE", "TRAVEL", "MISC"];
const STATUSES: RequestStatus[] = ["DRAFT", "PENDING", "APPROVED", "REJECTED", "PAID"];
const CURRENCIES = ["USD", "INR", "EUR", "GBP", "JPY", "SGD", "AED", "AUD", "CAD"];

function RequestsIcon() {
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
        d="M5.5 3.5h9v13l-1.5-1.25L11.5 14 10 15.25 8.5 14l-1.5 1.25L5.5 16.5v-13Z"
      />
      <path strokeLinecap="round" d="M8 7h4M8 10h4" />
    </svg>
  );
}

export default function Requests() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<ListParams>({});
  const [search, setSearch] = useState("");
  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listRequests(filters)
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
  }, [filters]);

  function applySearch() {
    setFilters((f) => ({ ...f, q: search.trim() || undefined }));
  }

  function clearFilters() {
    setSearch("");
    setFilters({});
  }

  function handleExport(format: "xlsx" | "pdf") {
    setExportError(null);
    exportRequests(format, filters).catch((e) => {
      setExportError(errorMessage(e));
    });
  }

  return (
    <div className="space-y-6">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
            <RequestsIcon />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
              Requests
            </h1>
            <p className="mt-1 text-sm text-ink-muted">
              Browse, filter and export purchase requests
            </p>
          </div>
        </div>
        <div className="flex gap-3">
          <Button variant="secondary" onClick={() => handleExport("xlsx")}>
            Export XLSX
          </Button>
          <Button variant="secondary" onClick={() => handleExport("pdf")}>
            Export PDF
          </Button>
        </div>
      </div>

      {exportError && <ErrorBanner message={exportError} />}

      <Card className="p-6 mb-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            applySearch();
          }}
          className="flex flex-wrap gap-3"
        >
          <div>
            <span className="mb-2 block text-[13px] font-medium text-ink-muted">
              Search
            </span>
            <div className="flex gap-2">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title or description..."
              />
              <Button type="submit" variant="secondary">
                Search
              </Button>
            </div>
          </div>
          <Field label="Type">
            <Select
              value={filters.type ?? ""}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  type: e.target.value === "" ? undefined : (e.target.value as RequestType),
                }))
              }
            >
              <option value="">All</option>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status">
            <Select
              value={filters.status ?? ""}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  status: e.target.value === "" ? undefined : (e.target.value as RequestStatus),
                }))
              }
            >
              <option value="">All</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Currency">
            <Select
              value={filters.currency ?? ""}
              onChange={(e) =>
                setFilters((f) => ({ ...f, currency: e.target.value || undefined }))
              }
            >
              <option value="">All</option>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end">
            <Button type="button" variant="ghost" onClick={clearFilters}>
              Clear
            </Button>
          </div>
        </form>
      </Card>

      {loading ? (
        <PageSpinner />
      ) : error ? (
        <ErrorBanner message={error} />
      ) : requests.length === 0 ? (
        <EmptyState
          title="No requests found"
          message="No purchase requests match your filters."
          action={
            <Button onClick={() => navigate("/requests/new")}>New Request</Button>
          }
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-border bg-surface-sunken text-left">
                  <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">Title</th>
                  <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">Type</th>
                  <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">Status</th>
                  <th className="px-5 py-3 text-right text-[11px] font-medium uppercase tracking-wide text-ink-faint">Amount</th>
                  <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">Department</th>
                  <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">Requester</th>
                  <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {requests.map((r) => (
                  <tr
                    key={r.id}
                    className="transition-colors hover:bg-surface-sunken/60"
                  >
                    <td className="px-5 py-4 text-sm">
                      <Link
                        to={`/requests/${r.id}`}
                        className="font-medium text-accent hover:text-accent-strong"
                      >
                        {r.title}
                      </Link>
                    </td>
                    <td className="px-5 py-4 text-sm">
                      <TypeBadge type={r.type} />
                    </td>
                    <td className="px-5 py-4 text-sm">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-5 py-4 text-right text-sm font-medium text-ink tabular-nums">
                      {formatMoney(r.amount, r.currency)}
                    </td>
                    <td className="px-5 py-4 text-sm text-ink-muted">{r.department}</td>
                    <td className="px-5 py-4 text-sm text-ink-muted">{r.createdBy.name}</td>
                    <td className="px-5 py-4 text-sm text-ink-muted">
                      {formatDate(r.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}