import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { toUserMessage } from "../../auth/AuthContext.tsx";
import {
  Alert,
  Badge,
  Button,
  Card,
  Input,
  Select,
  Skeleton,
} from "../../components/ui.tsx";
import { formatEventDate, formatPrice } from "../../lib/format.ts";
import { endOfDayIso, startOfDayIso } from "../../lib/format.ts";
import {
  getAdminStats,
  getCategoryReport,
  getDemandReport,
  getEventReport,
  getMonthlyReport,
  getSummaryReport,
} from "../../lib/admin.ts";
import type {
  AdminStats,
  CategoryReportRow,
  DemandReport,
  EventReportResponse,
  EventReportSort,
  MonthlyReportRow,
  SummaryReport,
} from "../../lib/admin.ts";

const EVENT_REPORT_LIMIT = 10;
const MONTHS_DEFAULT = "12";

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-charcoal-700 bg-charcoal-900 p-4">
      <p className="text-xs text-ivory-500">{label}</p>
      <p className="mt-1 font-display text-2xl text-ivory-100">{value}</p>
    </div>
  );
}

function ReportTable({
  headers,
  rows,
  emptyLabel,
}: {
  headers: string[];
  rows: React.ReactNode[];
  emptyLabel: string;
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-ivory-500">{emptyLabel}</p>;
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-charcoal-700">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead>
          <tr className="border-b border-charcoal-700 bg-charcoal-900 text-ivory-500">
            {headers.map((header) => (
              <th key={header} scope="col" className="px-4 py-3 font-medium">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  );
}

function percent(occupancy: number): string {
  if (!Number.isFinite(occupancy)) return "0%";
  return `${Math.round(occupancy * 100)}%`;
}

export function AdminDashboardPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [summary, setSummary] = useState<SummaryReport | null>(null);
  const [eventReport, setEventReport] = useState<EventReportResponse | null>(null);
  const [categoryReport, setCategoryReport] = useState<CategoryReportRow[] | null>(null);
  const [monthly, setMonthly] = useState<MonthlyReportRow[] | null>(null);
  const [demand, setDemand] = useState<DemandReport | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [dateError, setDateError] = useState<string | null>(null);
  const [sort, setSort] = useState<EventReportSort>("occupancy");
  const [eventPage, setEventPage] = useState(1);
  const [months, setMonths] = useState(MONTHS_DEFAULT);

  function reload(): void {
    setStats(null);
    setSummary(null);
    setEventReport(null);
    setCategoryReport(null);
    setMonthly(null);
    setDemand(null);
    setLoadError(null);
    setRetryCount((c) => c + 1);
  }

  function handleSummarySubmit(e: FormEvent): void {
    e.preventDefault();
    if (dateFrom !== "" && dateTo !== "" && dateFrom > dateTo) {
      setDateError("Дата початку не може бути пізнішою за дату завершення.");
      return;
    }
    setDateError(null);
    setSummary(null);
    const params = {
      ...(dateFrom !== "" ? { dateFrom: startOfDayIso(dateFrom) } : {}),
      ...(dateTo !== "" ? { dateTo: endOfDayIso(dateTo) } : {}),
    };
    getSummaryReport(params)
      .then((res) => setSummary(res))
      .catch((err: unknown) => setLoadError(toUserMessage(err)));
  }

  useEffect(() => {
    let cancelled = false;
    const monthsNumber = Number(months);
    const monthsParam =
      Number.isInteger(monthsNumber) && monthsNumber >= 1 && monthsNumber <= 24
        ? monthsNumber
        : 12;
    Promise.all([
      getAdminStats(),
      getEventReport({ page: eventPage, limit: EVENT_REPORT_LIMIT, sort }),
      getCategoryReport(),
      getMonthlyReport(monthsParam),
      getDemandReport(),
    ])
      .then(([statsRes, eventsRes, categoriesRes, monthlyRes, demandRes]) => {
        if (cancelled) return;
        setStats(statsRes);
        setEventReport(eventsRes);
        setCategoryReport(categoriesRes);
        setMonthly(monthlyRes);
        setDemand(demandRes);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(toUserMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [retryCount, eventPage, sort, months]);

  useEffect(() => {
    let cancelled = false;
    getSummaryReport()
      .then((res) => {
        if (!cancelled) setSummary(res);
      })
      .catch(() => {
        // Summary errors surface through the shared loader or the form submit.
      });
    return () => {
      cancelled = true;
    };
  }, [retryCount]);

  const isLoading =
    stats === null &&
    eventReport === null &&
    categoryReport === null &&
    monthly === null &&
    demand === null &&
    loadError === null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl">Панель адміністратора</h1>
        <p className="mt-1 text-sm text-ivory-500">
          Зведені показники, заповнюваність подій, популярність категорій,
          активність за місяцями та попит.
        </p>
      </div>

      {loadError !== null ? (
        <div className="flex flex-col gap-3">
          <Alert tone="error">{loadError}</Alert>
          <div>
            <Button type="button" variant="ghost" onClick={reload}>
              Спробувати знову
            </Button>
          </div>
        </div>
      ) : null}

      {isLoading ? (
        <div className="flex flex-col gap-3" aria-label="Завантаження звітів">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <>
          <section aria-label="Загальні показники" className="flex flex-col gap-3">
            <h2 className="font-display text-xl">Загальні показники</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <StatCard label="Користувачі" value={String(stats?.totalUsers ?? 0)} />
              <StatCard label="Події" value={String(stats?.totalEvents ?? 0)} />
              <StatCard label="Бронювання (усього)" value={String(stats?.totalBookings ?? 0)} />
              <StatCard label="Підтверджені" value={String(stats?.confirmedBookings ?? 0)} />
              <StatCard label="Скасовані" value={String(stats?.cancelledBookings ?? 0)} />
              <StatCard
                label="Дохід (₴)"
                value={String(stats?.totalRevenue ?? 0)}
              />
            </div>
          </section>

          <Card title="Зведений звіт">
            <form onSubmit={handleSummarySubmit} className="mb-4 flex flex-col gap-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Input
                  label="Дата від"
                  name="dateFrom"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  error={dateError ?? undefined}
                />
                <Input
                  label="Дата до"
                  name="dateTo"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </div>
              <div>
                <Button type="submit">Застосувати період</Button>
              </div>
            </form>
            {summary === null ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard label="Продано квитків" value={String(summary.ticketsSold)} />
                <StatCard label="Дохід за період (₴)" value={String(summary.totalRevenue)} />
                <StatCard label="Підтверджені" value={String(summary.confirmedBookings)} />
                <StatCard label="Скасовані" value={String(summary.cancelledBookings)} />
              </div>
            )}
            <p className="mt-3 text-xs text-ivory-500">
              Період фільтрує лише показники бронювань (квитки, дохід); загальні
              лічильники лишаються без фільтра.
            </p>
          </Card>

          <section aria-label="Заповнюваність подій" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="font-display text-xl">Заповнюваність подій</h2>
              <div className="flex flex-wrap gap-3">
                <div className="min-w-44">
                  <Select
                    label="Сортування"
                    name="eventSort"
                    value={sort}
                    onChange={(e) => {
                      setSort(e.target.value as EventReportSort);
                      setEventPage(1);
                    }}
                  >
                    <option value="occupancy">За заповнюваністю</option>
                    <option value="revenue">За доходом</option>
                    <option value="bookings">За бронюваннями</option>
                  </Select>
                </div>
              </div>
            </div>
            <ReportTable
              headers={["Подія", "Дата", "Категорія", "Бронювання", "Продано", "Дохід", "Зайнято"]}
              emptyLabel="Немає даних про події."
              rows={(eventReport?.data ?? []).map((row) => (
                  <tr key={row.eventId} className="border-b border-charcoal-800 bg-charcoal-900 last:border-0">
                    <td className="px-4 py-3 font-medium text-ivory-100">{row.title}</td>
                    <td className="px-4 py-3 text-ivory-300">{formatEventDate(row.date)}</td>
                    <td className="px-4 py-3 text-ivory-300">{row.category.name}</td>
                    <td className="px-4 py-3 text-ivory-300">{row.bookings}</td>
                    <td className="px-4 py-3 text-ivory-300">
                      {row.soldTickets} / {row.totalTickets}
                    </td>
                    <td className="px-4 py-3 text-gold-400">{formatPrice(row.revenue)}</td>
                    <td className="px-4 py-3 text-ivory-300">{percent(row.occupancy)}</td>
                  </tr>
              ))}
            />
            {(eventReport?.pagination.totalPages ?? 0) > 1 ? (
              <div className="flex items-center justify-center gap-3">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={eventPage <= 1}
                  onClick={() => setEventPage((p) => p - 1)}
                >
                  Назад
                </Button>
                <p className="text-sm text-ivory-300" aria-live="polite">
                  Сторінка {eventPage} з {eventReport?.pagination.totalPages ?? 0}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={eventPage >= (eventReport?.pagination.totalPages ?? 0)}
                  onClick={() => setEventPage((p) => p + 1)}
                >
                  Далі
                </Button>
              </div>
            ) : null}
          </section>

          <section aria-label="Популярність категорій" className="flex flex-col gap-3">
            <h2 className="font-display text-xl">Популярність категорій</h2>
            <ReportTable
              headers={["Категорія", "Події", "Бронювання", "Квитки", "Дохід"]}
              emptyLabel="Немає даних про категорії."
              rows={(categoryReport ?? []).map((row) => (
                <tr key={row.categoryId} className="border-b border-charcoal-800 bg-charcoal-900 last:border-0">
                  <td className="px-4 py-3 font-medium text-ivory-100">{row.name}</td>
                  <td className="px-4 py-3 text-ivory-300">{row.events}</td>
                  <td className="px-4 py-3 text-ivory-300">{row.bookings}</td>
                  <td className="px-4 py-3 text-ivory-300">{row.tickets}</td>
                  <td className="px-4 py-3 text-gold-400">{formatPrice(row.revenue)}</td>
                </tr>
              ))}
            />
          </section>

          <section aria-label="Активність за місяцями" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="font-display text-xl">Активність за місяцями</h2>
              <div className="min-w-44">
                <Select
                  label="Місяців"
                  name="months"
                  value={months}
                  onChange={(e) => setMonths(e.target.value)}
                >
                  <option value="3">3</option>
                  <option value="6">6</option>
                  <option value="12">12</option>
                  <option value="24">24</option>
                </Select>
              </div>
            </div>
            <ReportTable
              headers={["Місяць", "Бронювання", "Квитки", "Дохід"]}
              emptyLabel="Немає даних за місяцями."
              rows={(monthly ?? []).map((row) => (
                <tr key={row.month} className="border-b border-charcoal-800 bg-charcoal-900 last:border-0">
                  <td className="px-4 py-3 font-medium text-ivory-100">{row.month}</td>
                  <td className="px-4 py-3 text-ivory-300">{row.bookings}</td>
                  <td className="px-4 py-3 text-ivory-300">{row.tickets}</td>
                  <td className="px-4 py-3 text-gold-400">{formatPrice(row.revenue)}</td>
                </tr>
              ))}
            />
          </section>

          <section aria-label="Попит" className="flex flex-col gap-3">
            <h2 className="font-display text-xl">Попит</h2>
            <p className="text-xs text-ivory-500">
              Високий попит — заповнюваність ≥ {percent(demand?.thresholds.high ?? 0.8)};
              низький — нижче {percent(demand?.thresholds.low ?? 0.3)}.
            </p>
            <h3 className="text-sm font-medium text-ivory-300">
              Високий попит <Badge tone="success">{demand?.high.length ?? 0}</Badge>
            </h3>
            <ReportTable
              headers={["Подія", "Продано", "Зайнято"]}
              emptyLabel="Подій із високим попитом немає."
              rows={(demand?.high ?? []).map((row) => (
                <tr key={row.eventId} className="border-b border-charcoal-800 bg-charcoal-900 last:border-0">
                  <td className="px-4 py-3 font-medium text-ivory-100">{row.title}</td>
                  <td className="px-4 py-3 text-ivory-300">
                    {row.soldTickets} / {row.totalTickets}
                  </td>
                  <td className="px-4 py-3 text-ivory-300">{percent(row.occupancy)}</td>
                </tr>
              ))}
            />
            <h3 className="text-sm font-medium text-ivory-300">
              Низький попит <Badge tone="muted">{demand?.low.length ?? 0}</Badge>
            </h3>
            <ReportTable
              headers={["Подія", "Продано", "Зайнято"]}
              emptyLabel="Подій із низьким попитом немає."
              rows={(demand?.low ?? []).map((row) => (
                <tr key={row.eventId} className="border-b border-charcoal-800 bg-charcoal-900 last:border-0">
                  <td className="px-4 py-3 font-medium text-ivory-100">{row.title}</td>
                  <td className="px-4 py-3 text-ivory-300">
                    {row.soldTickets} / {row.totalTickets}
                  </td>
                  <td className="px-4 py-3 text-ivory-300">{percent(row.occupancy)}</td>
                </tr>
              ))}
            />
          </section>
        </>
      )}
    </div>
  );
}
