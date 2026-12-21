import { useEffect, useMemo, useState } from "react";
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
  Select,
  Skeleton,
  StatusBadge,
  TypeBadge,
} from "../components/ui";

const TYPES: RequestType[] = ["MATERIAL", "SERVICE", "TRAVEL", "MISC"];
const STATUSES: RequestStatus[] = ["DRAFT", "PENDING", "APPROVED", "REJECTED", "PAID", "CANCELLED"];
const CURRENCIES = ["USD", "INR", "EUR", "GBP", "JPY", "SGD", "AED", "AUD", "CAD"];
const DEPARTMENTS = ["Engineering", "Sales", "Marketing", "Finance", "HR", "Operations"];

type SortKey = "type" | "status" | "amount" | "createdAt";
type SortDir = "asc" | "desc";
type SortState = { key: SortKey; dir: SortDir };

const headCellClass =
  "sticky top-16 z-10 border-b border-border bg-surface-sunken px-5 py-3 text-[11px] font-medium uppercase tracking-wide";

function compareRequests(a: PurchaseRequest, b: PurchaseRequest, key: SortKey): number {
  if (key === "amount") return (a.amount ?? 0) - (b.amount ?? 0);
  if (key === "createdAt") {
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  }
  if (key === "status") return a.status.localeCompare(b.status);
  return a.type.localeCompare(b.type);
}

function SortCaret({ dir }: { dir: SortDir | null }) {
  if (!dir) {
    return (
      <svg
        className="h-3 w-3 text-ink-faint"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="m7 7.5 3-3 3 3m-6 5 3 3 3-3" />
      </svg>
    );
  }
  return (
    <svg
      className="h-3 w-3 text-accent"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
    >
      {dir === "asc" ? (
        <path strokeLinecap="round" strokeLinejoin="round" d="m6 12 4-4 4 4" />
      ) : (
        <path strokeLinecap="round" strokeLinejoin="round" d="m6 8 4 4 4-4" />
      )}
    </svg>
  );
}

function SortableHead({
  label,
  column,
  sort,
  onSort,
  align = "left",
}: {
  label: string;
  column: SortKey;
  sort: SortState | null;
  onSort: (key: SortKey) => void;
  align?: "left" | "right";
}) {
  const activeDir = sort && sort.key === column ? sort.dir : null;
  return (
    <th
      aria-sort={
        activeDir === "asc" ? "ascending" : activeDir === "desc" ? "descending" : undefined
      }
      className={`${headCellClass} ${align === "right" ? "text-right" : "text-left"}`}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1.5 rounded-sm text-[11px] font-medium uppercase tracking-wide transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          activeDir ? "text-accent" : "text-ink-faint hover:text-ink"
        }`}
      >
        {label}
        <SortCaret dir={activeDir} />
      </button>
    </th>
  );
}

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
  const [sort, setSort] = useState<SortState | null>(null);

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

  const sortedRequests = useMemo(() => {
    if (!sort) return requests;
    return [...requests].sort((a, b) => {
      const cmp = compareRequests(a, b, sort.key);
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }, [requests, sort]);

  function applySearch() {
    setFilters((f) => ({ ...f, q: search.trim() || undefined }));
  }

  function clearFilters() {
    setSearch("");
    setFilters({});
    setSort(null);
  }

  function handleExport(format: "xlsx" | "pdf") {
    setExportError(null);
    exportRequests(format, filters).catch((e) => {
      setExportError(errorMessage(e));
    });
  }

  function toggleSort(key: SortKey) {
    setSort((s) => {
      if (!s || s.key !== key) return { key, dir: "asc" };
      return s.dir === "asc" ? { key, dir: "desc" } : null;
    });
  }

  function updateDate(key: "from" | "to", value: string) {
    const cleaned = value || undefined;
    setFilters((f) => {
      const from = key === "from" ? cleaned : f.from;
      const to = key === "to" ? cleaned : f.to;
      if (from && to && from > to) {
        return { ...f, from: to, to: from };
      }
      return { ...f, from, to };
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
          <Field label="Department">
            <Select
              value={filters.department ?? ""}
              onChange={(e) =>
                setFilters((f) => ({ ...f, department: e.target.value || undefined }))
              }
            >
              <option value="">All departments</option>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="From">
            <Input
              type="date"
              value={filters.from ?? ""}
              onChange={(e) => updateDate("from", e.target.value)}
            />
          </Field>
          <Field label="To">
            <Input
              type="date"
              value={filters.to ?? ""}
              onChange={(e) => updateDate("to", e.target.value)}
            />
          </Field>
          <div className="flex items-end">
            <Button type="button" variant="ghost" onClick={clearFilters}>
              Clear
            </Button>
          </div>
        </form>
      </Card>

      {error ? (
        <ErrorBanner message={error} />
      ) : !loading && requests.length === 0 ? (
        <EmptyState
          title="No requests found"
          message="No purchase requests match your filters."
          action={
            <Button onClick={() => navigate("/requests/new")}>New Request</Button>
          }
        />
      ) : (
        <Card>
          <div className="overflow-x-clip">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={`${headCellClass} text-left text-ink-faint`}>Title</th>
                  <SortableHead label="Type" column="type" sort={sort} onSort={toggleSort} />
                  <SortableHead label="Status" column="status" sort={sort} onSort={toggleSort} />
                  <SortableHead label="Amount" column="amount" sort={sort} onSort={toggleSort} align="right" />
                  <th className={`${headCellClass} text-left text-ink-faint`}>Department</th>
                  <th className={`${headCellClass} text-left text-ink-faint`}>Requester</th>
                  <SortableHead label="Created" column="createdAt" sort={sort} onSort={toggleSort} />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  Array.from({ length: 7 }).map((_, i) => (
                    <tr key={i} aria-hidden="true">
                      <td className="px-5 py-4">
                        <Skeleton className="h-4 w-44" />
                      </td>
                      <td className="px-5 py-4">
                        <Skeleton className="h-6 w-20" />
                      </td>
                      <td className="px-5 py-4">
                        <Skeleton className="h-6 w-24" />
                      </td>
                      <td className="px-5 py-4">
                        <Skeleton className="ml-auto h-4 w-24" />
                      </td>
                      <td className="px-5 py-4">
                        <Skeleton className="h-4 w-24" />
                      </td>
                      <td className="px-5 py-4">
                        <Skeleton className="h-4 w-28" />
                      </td>
                      <td className="px-5 py-4">
                        <Skeleton className="h-4 w-20" />
                      </td>
                    </tr>
                  ))
                ) : (
                  sortedRequests.map((r) => (
                    <tr
                      key={r.id}
                      className="transition-colors hover:bg-surface-sunken"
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
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}