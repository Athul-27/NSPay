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
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Requests</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Browse, filter and export purchase requests
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => handleExport("xlsx")}>
            Export XLSX
          </Button>
          <Button variant="secondary" onClick={() => handleExport("pdf")}>
            Export PDF
          </Button>
        </div>
      </div>

      {exportError && <ErrorBanner message={exportError} />}

      <Card className="p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            applySearch();
          }}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
        >
          <div>
            <span className="mb-1 block text-sm font-medium text-slate-700">Search</span>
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
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-400">
                  <th className="px-5 py-3 font-medium">Title</th>
                  <th className="px-5 py-3 font-medium">Type</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Amount</th>
                  <th className="px-5 py-3 font-medium">Department</th>
                  <th className="px-5 py-3 font-medium">Requester</th>
                  <th className="px-5 py-3 font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((r) => (
                  <tr key={r.id} className="transition-colors hover:bg-slate-50">
                    <td className="px-5 py-3">
                      <Link
                        to={`/requests/${r.id}`}
                        className="font-medium text-indigo-600 hover:text-indigo-800"
                      >
                        {r.title}
                      </Link>
                    </td>
                    <td className="px-5 py-3">
                      <TypeBadge type={r.type} />
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-5 py-3 font-medium text-slate-900">
                      {formatMoney(r.amount, r.currency)}
                    </td>
                    <td className="px-5 py-3 text-slate-600">{r.department}</td>
                    <td className="px-5 py-3 text-slate-600">{r.createdBy.name}</td>
                    <td className="px-5 py-3 text-slate-500">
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