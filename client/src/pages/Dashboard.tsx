import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  errorMessage,
  formatDate,
  formatMoney,
  getReport,
  getRollup,
  listRequests,
} from "../lib/api";
import type { RollupResponse } from "../lib/api";
import type {
  PurchaseRequest,
  RequestStatus,
  SpendReport,
} from "../lib/types";
import { useAuth } from "../context/AuthContext";
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Field,
  Select,
  Skeleton,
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

function PaidIcon() {
  return (
    <svg
      className="h-4.5 w-4.5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <rect x="2.75" y="4.75" width="14.5" height="10.5" rx="2" />
      <path strokeLinecap="round" d="M2.75 8.25h14.5M6 12h3" />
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

const COUNT_UP_MS = 800;

function useCountUp(target: number, duration: number = COUNT_UP_MS): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!Number.isFinite(target) || target <= 0) {
      setValue(Number.isFinite(target) ? target : 0);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(target * eased);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

function formatCompact(value: number): string {
  return new Intl.NumberFormat(undefined, {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function monthLabel(key: string): string {
  const [year, month] = key.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: "short",
  });
}

function buildMonthSeries(
  projects: RollupResponse["projects"]
): { month: string; inr: number }[] {
  const totals = new Map<string, number>();
  for (const project of projects) {
    for (const entry of project.months) {
      totals.set(entry.month, (totals.get(entry.month) ?? 0) + entry.inr);
    }
  }
  if (totals.size === 0) return [];
  const keys = [...totals.keys()].sort();
  const [firstYear, firstMonth] = keys[0].split("-").map(Number);
  const [lastYear, lastMonth] = keys[keys.length - 1].split("-").map(Number);
  const series: { month: string; inr: number }[] = [];
  let year = firstYear;
  let month = firstMonth;
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    series.push({ month: key, inr: totals.get(key) ?? 0 });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return series.slice(-12);
}

function barPath(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): string {
  const radius = Math.max(0, Math.min(r, h, w / 2));
  return [
    `M${x} ${y + h}`,
    `L${x} ${y + radius}`,
    `Q${x} ${y} ${x + radius} ${y}`,
    `L${x + w - radius} ${y}`,
    `Q${x + w} ${y} ${x + w} ${y + radius}`,
    `L${x + w} ${y + h}`,
    "Z",
  ].join(" ");
}

function MonthlySpendChart({
  data,
}: {
  data: { month: string; inr: number }[];
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const max = Math.max(...data.map((entry) => entry.inr));
  const width = 640;
  const height = 240;
  const padX = 6;
  const padTop = 28;
  const padBottom = 24;
  const plotWidth = width - padX * 2;
  const plotHeight = height - padTop - padBottom;
  const baseline = height - padBottom;
  const slot = plotWidth / data.length;
  const barWidth = Math.min(slot * 0.58, 64);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="mt-4 block h-auto w-full"
      role="img"
      aria-label="Monthly spend bar chart"
    >
      <line
        x1={padX}
        y1={baseline}
        x2={width - padX}
        y2={baseline}
        className="stroke-border"
        strokeWidth={1}
      />
      {data.map((entry, index) => {
        const barHeight = max > 0 ? (entry.inr / max) * plotHeight : 0;
        const x = padX + slot * index + (slot - barWidth) / 2;
        const y = baseline - barHeight;
        const isHovered = hovered === entry.month;
        return (
          <g
            key={entry.month}
            onMouseEnter={() => setHovered(entry.month)}
            onMouseLeave={() => setHovered(null)}
          >
            <rect
              x={padX + slot * index}
              y={0}
              width={slot}
              height={height}
              fill="transparent"
            />
            <path
              d={barPath(x, y, barWidth, barHeight, 6)}
              className={isHovered ? "fill-accent-strong" : "fill-accent"}
            >
              <title>
                {`${monthLabel(entry.month)}: ${formatMoney(entry.inr, "INR")}`}
              </title>
            </path>
            <text
              x={x + barWidth / 2}
              y={baseline + 16}
              textAnchor="middle"
              fontSize={11}
              className="fill-ink-faint"
            >
              {monthLabel(entry.month)}
            </text>
            {isHovered && (
              <text
                x={x + barWidth / 2}
                y={y - 8}
                textAnchor="middle"
                fontSize={11}
                fontWeight={600}
                className="fill-ink"
              >
                {formatCompact(entry.inr)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function MonthlySplitChart({
  data,
}: {
  data: { month: string; companyPaidInr: number; employeePaidInr: number }[];
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const max = Math.max(
    ...data.map((entry) =>
      Math.max(entry.companyPaidInr, entry.employeePaidInr),
    ),
  );
  const width = 640;
  const height = 240;
  const padX = 6;
  const padTop = 28;
  const padBottom = 24;
  const plotWidth = width - padX * 2;
  const plotHeight = height - padTop - padBottom;
  const baseline = height - padBottom;
  const slot = plotWidth / data.length;
  const barWidth = Math.min(slot * 0.28, 26);
  const gap = 4;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="mt-4 block h-auto w-full"
      role="img"
      aria-label="Monthly company versus employee paid spend"
    >
      <line
        x1={padX}
        y1={baseline}
        x2={width - padX}
        y2={baseline}
        className="stroke-border"
        strokeWidth={1}
      />
      {data.map((entry, index) => {
        const companyHeight =
          max > 0 ? (entry.companyPaidInr / max) * plotHeight : 0;
        const employeeHeight =
          max > 0 ? (entry.employeePaidInr / max) * plotHeight : 0;
        const groupWidth = barWidth * 2 + gap;
        const groupX = padX + slot * index + (slot - groupWidth) / 2;
        const companyX = groupX;
        const employeeX = groupX + barWidth + gap;
        const isHovered = hovered === entry.month;
        return (
          <g
            key={entry.month}
            onMouseEnter={() => setHovered(entry.month)}
            onMouseLeave={() => setHovered(null)}
          >
            <rect
              x={padX + slot * index}
              y={0}
              width={slot}
              height={height}
              fill="transparent"
            />
            <path
              d={barPath(
                companyX,
                baseline - companyHeight,
                barWidth,
                companyHeight,
                4,
              )}
              className={isHovered ? "fill-accent-strong" : "fill-accent"}
            >
              <title>{`${monthLabel(entry.month)} company paid: ${formatMoney(
                entry.companyPaidInr,
                "INR",
              )}`}</title>
            </path>
            <path
              d={barPath(
                employeeX,
                baseline - employeeHeight,
                barWidth,
                employeeHeight,
                4,
              )}
              className={isHovered ? "fill-info-strong" : "fill-info"}
            >
              <title>{`${monthLabel(entry.month)} employee paid: ${formatMoney(
                entry.employeePaidInr,
                "INR",
              )}`}</title>
            </path>
            <text
              x={padX + slot * index + slot / 2}
              y={baseline + 16}
              textAnchor="middle"
              fontSize={11}
              className="fill-ink-faint"
            >
              {monthLabel(entry.month)}
            </text>
            {isHovered && (
              <>
                <text
                  x={companyX + barWidth / 2}
                  y={baseline - companyHeight - 8}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={600}
                  className="fill-accent-strong"
                >
                  {formatCompact(entry.companyPaidInr)}
                </text>
                <text
                  x={employeeX + barWidth / 2}
                  y={baseline - employeeHeight - 8}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={600}
                  className="fill-info-strong"
                >
                  {formatCompact(entry.employeePaidInr)}
                </text>
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

interface DeptRow {
  department: string;
  value: number;
  label: string;
  tooltip: string;
}

const deptBarColors = ["bg-accent", "bg-info", "bg-success", "bg-warning"];

function buildDeptStats(requests: PurchaseRequest[]): {
  singleCurrency: string | null;
  rows: DeptRow[];
} | null {
  if (requests.length === 0) return null;
  const byDept = new Map<
    string,
    { count: number; totals: Map<string, number> }
  >();
  for (const r of requests) {
    let entry = byDept.get(r.department);
    if (!entry) {
      entry = { count: 0, totals: new Map() };
      byDept.set(r.department, entry);
    }
    entry.count += 1;
    entry.totals.set(r.currency, (entry.totals.get(r.currency) ?? 0) + r.amount);
  }
  const currencies = [...new Set(requests.map((r) => r.currency))];
  const singleCurrency = currencies.length === 1 ? currencies[0] : null;
  const rows = [...byDept.entries()]
    .map(([department, entry]) => {
      const tooltip = [...entry.totals.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([currency, total]) => formatMoney(total, currency))
        .join(" · ");
      const value = singleCurrency
        ? entry.totals.get(singleCurrency) ?? 0
        : entry.count;
      const label = singleCurrency
        ? formatMoney(value, singleCurrency)
        : `${entry.count} ${entry.count === 1 ? "request" : "requests"}`;
      return { department, value, label, tooltip };
    })
    .sort((a, b) => b.value - a.value);
  return { singleCurrency, rows };
}

function DepartmentBars({ rows }: { rows: DeptRow[] }) {
  const max = rows.length > 0 ? rows[0].value : 0;
  return (
    <ul className="mt-5 space-y-4">
      {rows.map((row, index) => {
        const pct =
          max > 0 && row.value > 0 ? Math.max((row.value / max) * 100, 2) : 0;
        return (
          <li key={row.department}>
            <div className="flex items-center justify-between gap-3">
              <span
                className="truncate text-sm font-medium text-ink"
                title={row.department}
              >
                {row.department}
              </span>
              <span
                className="shrink-0 text-xs font-medium text-ink-muted tabular-nums"
                title={row.tooltip}
              >
                {row.label}
              </span>
            </div>
            <div className="mt-1.5 h-2.5 overflow-hidden rounded-pill border border-border bg-surface-sunken">
              <div
                className={`h-full rounded-pill ${deptBarColors[index % deptBarColors.length]}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function NoDataBlock({ label }: { label: string }) {
  return (
    <div className="mt-4 flex h-44 items-center justify-center rounded-control border border-dashed border-border-strong bg-surface-sunken text-sm text-ink-faint">
      {label}
    </div>
  );
}

function StatCard({
  label,
  value,
  valueClass,
  chipClass,
  icon,
  format,
}: {
  label: string;
  value: number;
  valueClass: string;
  chipClass: string;
  icon: ReactNode;
  format?: (value: number) => string;
}) {
  const animated = useCountUp(value);
  return (
    <Card className="p-6 transition-all hover:-translate-y-0.5 hover:shadow-card">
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
      <p
        className={`mt-3 text-[28px] font-semibold tracking-[-0.02em] tabular-nums ${valueClass}`}
      >
        {format ? format(Math.round(animated)) : Math.round(animated)}
      </p>
    </Card>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="p-6">
            <div className="flex items-center gap-3">
              <Skeleton className="h-9 w-9 rounded-control" />
              <Skeleton className="h-3.5 w-20" />
            </div>
            <Skeleton className="mt-3 h-8 w-14" />
          </Card>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-6 lg:col-span-2">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="mt-5 h-48 w-full rounded-control" />
        </Card>
        <Card className="p-6">
          <Skeleton className="h-4 w-36" />
          <div className="mt-5 space-y-4">
            {[0, 1, 2].map((i) => (
              <div key={i}>
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="mt-2 h-2.5 w-full rounded-pill" />
              </div>
            ))}
          </div>
        </Card>
      </div>
      <Card className="p-6">
        <Skeleton className="h-4 w-24" />
        <div className="mt-4 flex flex-wrap gap-3">
          <Skeleton className="h-10 w-32 rounded-control" />
          <Skeleton className="h-10 w-36 rounded-control" />
          <Skeleton className="h-10 w-24 rounded-control" />
        </div>
      </Card>
      <Card>
        <div className="border-b border-border px-5 py-4">
          <Skeleton className="h-4 w-32" />
        </div>
        <ul className="divide-y divide-border">
          {[0, 1, 2, 3, 4].map((i) => (
            <li
              key={i}
              className="flex items-center justify-between gap-3 px-5 py-4"
            >
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-4 w-28" />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

const STATUS_OPTIONS: RequestStatus[] = [
  "DRAFT",
  "PENDING",
  "APPROVED",
  "REJECTED",
  "PAID",
  "CANCELLED",
];

const RANGE_OPTIONS = [
  { value: "all", label: "All time" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "6m", label: "Last 6 months" },
] as const;

type RangeKey = (typeof RANGE_OPTIONS)[number]["value"];

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rollup, setRollup] = useState<RollupResponse | null>(null);
  const [rollupLoading, setRollupLoading] = useState(true);
  const [rollupError, setRollupError] = useState<string | null>(null);
  const [report, setReport] = useState<SpendReport | null>(null);
  const [reportLoading, setReportLoading] = useState(true);
  const [reportError, setReportError] = useState<string | null>(null);
  const [department, setDepartment] = useState("");
  const [status, setStatus] = useState<RequestStatus | "">("");
  const [range, setRange] = useState<RangeKey>("all");
  const [project, setProject] = useState("");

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

  const rangeStart = useMemo(() => {
    if (range === "all") return null;
    const days = range === "30d" ? 30 : range === "90d" ? 90 : 183;
    return new Date(Date.now() - days * 86400000);
  }, [range]);

  const departmentOptions = useMemo(
    () => [...new Set(requests.map((r) => r.department))].sort(),
    [requests]
  );

  const projectOptions = useMemo(
    () =>
      [
        ...new Set(
          requests
            .map((r) => r.projectId)
            .filter((id): id is string => Boolean(id))
        ),
      ].sort(),
    [requests]
  );

  const filtered = useMemo(
    () =>
      requests.filter(
        (r) =>
          (!department || r.department === department) &&
          (!status || r.status === status) &&
          (!project || r.projectId === project) &&
          (!rangeStart ||
            new Date(r.createdAt).getTime() >= rangeStart.getTime())
      ),
    [requests, department, status, project, rangeStart]
  );

  const filtersActive = Boolean(
    department || status || range !== "all" || project
  );

  function clearFilters() {
    setDepartment("");
    setStatus("");
    setRange("all");
    setProject("");
  }

  useEffect(() => {
    let active = true;
    setRollupLoading(true);
    setRollupError(null);
    getRollup({
      department: department || undefined,
      projectId: project || undefined,
      status: status || undefined,
      from: rangeStart ? rangeStart.toISOString() : undefined,
    })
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
  }, [department, project, status, rangeStart]);

  useEffect(() => {
    let active = true;
    setReportLoading(true);
    setReportError(null);
    getReport({
      department: department || undefined,
      projectId: project || undefined,
      from: rangeStart ? rangeStart.toISOString() : undefined,
    })
      .then((res) => {
        if (active) setReport(res);
      })
      .catch((e) => {
        if (active) setReportError(errorMessage(e));
      })
      .finally(() => {
        if (active) setReportLoading(false);
      });
    return () => {
      active = false;
    };
  }, [department, project, rangeStart]);

  const countBy = (target: RequestStatus) =>
    filtered.filter((r) => r.status === target).length;
  const recent = [...filtered]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);
  const canApprove = user?.role === "APPROVER" || user?.role === "ADMIN";

  const monthSeries = useMemo(
    () => (rollup ? buildMonthSeries(rollup.projects) : []),
    [rollup]
  );
  const monthMax = useMemo(
    () => monthSeries.reduce((max, entry) => Math.max(max, entry.inr), 0),
    [monthSeries]
  );
  const deptStats = useMemo(() => buildDeptStats(filtered), [filtered]);
  const currentMonthAnimated = useCountUp(rollup?.currentMonthInr ?? 0);
  const reportMonthMax = useMemo(
    () =>
      report
        ? report.months.reduce(
            (max, m) => Math.max(max, m.companyPaidInr, m.employeePaidInr),
            0,
          )
        : 0,
    [report],
  );

  return (
    <div className="space-y-6">
      <div className="animate-fade-up mb-8 flex items-center gap-3">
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
        <DashboardSkeleton />
      ) : error ? (
        <ErrorBanner message={error} />
      ) : (
        <div className="space-y-6">
          <div className="animate-fade-up" style={{ animationDelay: "40ms" }}>
            <Card className="p-4 sm:p-5">
              <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end">
                <Field label="Department">
                  <Select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                  >
                    <option value="">All departments</option>
                    {departmentOptions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Status">
                  <Select
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as RequestStatus | "")
                    }
                  >
                    <option value="">All statuses</option>
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Period">
                  <Select
                    value={range}
                    onChange={(e) => setRange(e.target.value as RangeKey)}
                  >
                    {RANGE_OPTIONS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Project">
                  <Select
                    value={project}
                    onChange={(e) => setProject(e.target.value)}
                  >
                    <option value="">All projects</option>
                    {projectOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="ml-auto flex items-center gap-3 self-end pb-1">
                  <span className="text-xs text-ink-faint tabular-nums">
                    {filtered.length} of {requests.length} requests
                  </span>
                  {filtersActive && (
                    <Button variant="ghost" onClick={clearFilters}>
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          </div>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <div className="animate-fade-up" style={{ animationDelay: "60ms" }}>
              <StatCard
                label="Total"
                value={filtered.length}
                valueClass="text-ink"
                chipClass="bg-accent-soft text-accent-strong"
                icon={<TotalIcon />}
              />
            </div>
            <div className="animate-fade-up" style={{ animationDelay: "120ms" }}>
              <StatCard
                label="Pending"
                value={countBy("PENDING")}
                valueClass="text-warning"
                chipClass="bg-warning-soft text-warning-strong"
                icon={<ClockIcon />}
              />
            </div>
            <div className="animate-fade-up" style={{ animationDelay: "180ms" }}>
              <StatCard
                label="Approved"
                value={countBy("APPROVED")}
                valueClass="text-success"
                chipClass="bg-success-soft text-success-strong"
                icon={<CheckIcon />}
              />
            </div>
            <div className="animate-fade-up" style={{ animationDelay: "240ms" }}>
              <StatCard
                label="Rejected"
                value={countBy("REJECTED")}
                valueClass="text-danger"
                chipClass="bg-danger-soft text-danger-strong"
                icon={<RejectIcon />}
              />
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <div
              className="animate-fade-up lg:col-span-2"
              style={{ animationDelay: "300ms" }}
            >
              <Card className="h-full p-6">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-[15px] font-semibold text-ink">
                    Monthly spend
                  </h2>
                  <span className="text-xs text-ink-faint">
                    Project-tagged · INR
                  </span>
                </div>
                {rollupLoading ? (
                  <Skeleton className="mt-5 h-48 w-full rounded-control" />
                ) : rollupError ? (
                  <div className="mt-4">
                    <ErrorBanner message={rollupError} />
                  </div>
                ) : monthSeries.length === 0 || monthMax <= 0 ? (
                  <NoDataBlock
                    label={
                      filtersActive
                        ? "No spend matches the current filters"
                        : "No project-tagged spend yet"
                    }
                  />
                ) : (
                  <MonthlySpendChart data={monthSeries} />
                )}
              </Card>
            </div>
            <div className="animate-fade-up" style={{ animationDelay: "360ms" }}>
              <Card className="h-full p-6">
                <h2 className="text-[15px] font-semibold text-ink">
                  {deptStats?.singleCurrency
                    ? "Spend by department"
                    : "Requests by department"}
                </h2>
                {!deptStats || deptStats.rows.length === 0 ? (
                  <NoDataBlock
                    label={filtersActive ? "No data for current filters" : "No data yet"}
                  />
                ) : (
                  <>
                    {!deptStats.singleCurrency && (
                      <p className="mt-1 text-xs text-ink-faint">
                        Mixed currencies — showing request counts
                      </p>
                    )}
                    <DepartmentBars rows={deptStats.rows} />
                  </>
                )}
              </Card>
            </div>
          </div>

          <div className="animate-fade-up" style={{ animationDelay: "420ms" }}>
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
          </div>

          <div className="animate-fade-up" style={{ animationDelay: "480ms" }}>
            <Card>
              <div className="border-b border-border px-5 py-4">
                <h2 className="text-[15px] font-semibold text-ink">
                  Recent requests
                </h2>
              </div>
              {recent.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    title={filtersActive ? "No matching requests" : "No requests yet"}
                    message={
                      filtersActive
                        ? "No requests match the current filters."
                        : "Create your first purchase request to get started."
                    }
                    action={
                      filtersActive ? (
                        <Button variant="secondary" onClick={clearFilters}>
                          Clear filters
                        </Button>
                      ) : (
                        <Button onClick={() => navigate("/requests/new")}>New Request</Button>
                      )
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
                          <span className="min-w-0 truncate text-sm font-medium text-ink">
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
        </div>
      )}

      <div className="animate-fade-up" style={{ animationDelay: "540ms" }}>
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
            <div className="mt-4">
              <Skeleton className="h-9 w-44" />
              <Skeleton className="mt-2 h-3 w-28" />
              <div className="mt-5 space-y-3">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            </div>
          ) : rollupError ? (
            <div className="mt-4">
              <ErrorBanner message={rollupError} />
            </div>
          ) : rollup ? (
            <>
              <p className="mt-4 text-3xl font-semibold tracking-[-0.02em] tabular-nums text-ink">
                {formatMoney(currentMonthAnimated, "INR")}
              </p>
              <p className="mt-0.5 text-xs text-ink-faint">spent this month</p>
              {rollup.projects.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title={
                      filtersActive
                        ? "No project-tagged spend in this view"
                        : "No project-tagged requests yet"
                    }
                    message={
                      filtersActive
                        ? "Try widening the filters to see more rollup data."
                        : "Tag requests with a project to see cost rollups here."
                    }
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
                          {formatMoney(p.currentMonthInr, "INR")}{" "}
                          <span className="font-normal text-ink-muted">
                            this month
                          </span>
                        </span>
                        <span className="text-sm text-ink-muted tabular-nums">
                          {formatMoney(p.totalInr, "INR")}{" "}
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

      <div className="animate-fade-up" style={{ animationDelay: "600ms" }}>
        <Card className="p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
              <ChartIcon />
            </div>
            <h2 className="text-[15px] font-semibold text-ink">
              Spend report
            </h2>
          </div>
          {reportLoading ? (
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-28 w-full rounded-control" />
              ))}
            </div>
          ) : reportError ? (
            <div className="mt-4">
              <ErrorBanner message={reportError} />
            </div>
          ) : report ? (
            <>
              <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Company paid"
                  value={report.companyPaidInr}
                  valueClass="text-accent-strong"
                  chipClass="bg-accent-soft text-accent-strong"
                  icon={<TotalIcon />}
                  format={(v) => formatMoney(v, "INR")}
                />
                <StatCard
                  label="Employee paid"
                  value={report.employeePaidInr}
                  valueClass="text-info"
                  chipClass="bg-info-soft text-info-strong"
                  icon={<PaidIcon />}
                  format={(v) => formatMoney(v, "INR")}
                />
                <StatCard
                  label="Awaiting payment"
                  value={report.approvedAwaitingInr}
                  valueClass="text-success"
                  chipClass="bg-success-soft text-success-strong"
                  icon={<CheckIcon />}
                  format={(v) => formatMoney(v, "INR")}
                />
                <StatCard
                  label="Pending"
                  value={report.pendingInr}
                  valueClass="text-warning"
                  chipClass="bg-warning-soft text-warning-strong"
                  icon={<ClockIcon />}
                  format={(v) => formatMoney(v, "INR")}
                />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border border-border bg-surface-sunken px-4 py-3 text-sm">
                <span className="font-medium text-ink">Travel</span>
                <span className="text-ink-muted tabular-nums">
                  Est {formatMoney(report.travel.estimatedInr, "INR")}
                </span>
                <span className="text-ink-faint">·</span>
                <span className="text-ink-muted tabular-nums">
                  Actual {formatMoney(report.travel.actualInr, "INR")}
                </span>
                {report.travel.variancePct !== null && (
                  <span
                    className={`inline-flex items-center rounded-pill px-2.5 py-1 text-xs font-medium ${
                      report.travel.variancePct > 0
                        ? "bg-danger-soft text-danger-strong"
                        : "bg-success-soft text-success-strong"
                    }`}
                  >
                    {report.travel.variancePct > 0 ? "+" : ""}
                    {report.travel.variancePct}% vs estimate
                  </span>
                )}
              </div>
              {report.months.length === 0 || reportMonthMax <= 0 ? (
                <NoDataBlock label="No spend report data yet" />
              ) : (
                <>
                  <div className="mt-4 flex items-center gap-4 text-xs text-ink-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-accent" />
                      Company
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-info" />
                      Employee
                    </span>
                  </div>
                  <MonthlySplitChart data={report.months} />
                </>
              )}
            </>
          ) : null}
        </Card>
      </div>
    </div>
  );
}