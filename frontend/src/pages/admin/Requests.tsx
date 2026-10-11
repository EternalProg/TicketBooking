import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Pagination,
  Select,
  Skeleton,
} from "../../components/ui.tsx";
import { formatEventDate } from "../../lib/format.ts";
import {
  demoteOrganizer,
  listOrganizerRequests,
  reviewOrganizerRequest,
  toOrganizerRequestMessage,
} from "../../lib/organizer.ts";
import type {
  OrganizerRequestDetail,
  OrganizerRequestStatus,
} from "../../lib/organizer.ts";

const PAGE_LIMIT = 10;

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "Усі статуси" },
  { value: "PENDING", label: "На розгляді" },
  { value: "APPROVED", label: "Схвалені" },
  { value: "REJECTED", label: "Відхилені" },
];

function statusBadge(status: OrganizerRequestStatus) {
  if (status === "APPROVED") return <Badge tone="success">Схвалено</Badge>;
  if (status === "REJECTED") return <Badge tone="danger">Відхилено</Badge>;
  return <Badge tone="gold">На розгляді</Badge>;
}

function ConfirmActions({
  label,
  confirmLabel,
  pending,
  onConfirm,
  onDismiss,
}: {
  label: string;
  confirmLabel: string;
  pending: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-md border border-charcoal-600 bg-charcoal-800 p-2">
      <p className="text-xs text-ivory-300">{label}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="danger" loading={pending} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={onDismiss}>
          Залишити
        </Button>
      </div>
    </div>
  );
}

export function AdminRequestsPage() {
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<OrganizerRequestDetail[] | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [rowError, setRowError] = useState<{ key: string; message: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const requestKey = useMemo(
    () => JSON.stringify({ statusFilter, page }),
    [statusFilter, page],
  );

  useEffect(() => {
    let cancelled = false;
    const params = JSON.parse(requestKey) as { statusFilter: string; page: number };
    const status =
      params.statusFilter === "PENDING" ||
      params.statusFilter === "APPROVED" ||
      params.statusFilter === "REJECTED"
        ? (params.statusFilter as OrganizerRequestStatus)
        : undefined;
    listOrganizerRequests({
      page: params.page,
      limit: PAGE_LIMIT,
      ...(status ? { status } : {}),
    })
      .then((res) => {
        if (cancelled) return;
        setItems(res.data);
        setTotalPages(res.pagination.totalPages);
        setTotal(res.pagination.total);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setItems(null);
          setLoadError(toOrganizerRequestMessage(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [requestKey, retryCount]);

  function reload(): void {
    setItems(null);
    setRowError(null);
    setNotice(null);
    setConfirmKey(null);
    setRejectReason("");
    setRejectError(null);
    setRetryCount((c) => c + 1);
  }

  async function handleApprove(item: OrganizerRequestDetail): Promise<void> {
    setActing(true);
    setRowError(null);
    setNotice(null);
    try {
      await reviewOrganizerRequest(item.id, "approve");
      setNotice(
        `Заявку ${item.user.email} схвалено — роль оновиться після повторного входу користувача.`,
      );
      setConfirmKey(null);
      reload();
    } catch (err: unknown) {
      setRowError({ key: `${item.id}:review`, message: toOrganizerRequestMessage(err) });
    } finally {
      setActing(false);
    }
  }

  async function handleReject(e: FormEvent, item: OrganizerRequestDetail): Promise<void> {
    e.preventDefault();
    if (rejectReason.trim() === "") {
      setRejectError("Для відхилення заявки потрібно вказати причину.");
      return;
    }
    setRejectError(null);
    setActing(true);
    setRowError(null);
    setNotice(null);
    try {
      await reviewOrganizerRequest(item.id, "reject", rejectReason.trim());
      setNotice(`Заявку ${item.user.email} відхилено.`);
      setConfirmKey(null);
      setRejectReason("");
      reload();
    } catch (err: unknown) {
      setRowError({ key: `${item.id}:review`, message: toOrganizerRequestMessage(err) });
    } finally {
      setActing(false);
    }
  }

  async function handleDemote(item: OrganizerRequestDetail): Promise<void> {
    setActing(true);
    setRowError(null);
    setNotice(null);
    try {
      const result = await demoteOrganizer(item.userId);
      setNotice(
        `Роль ${item.user.email} відкликано. Призупинено подій: ${result.suspendedEvents}.`,
      );
      setConfirmKey(null);
      reload();
    } catch (err: unknown) {
      setRowError({ key: `${item.id}:demote`, message: toOrganizerRequestMessage(err) });
    } finally {
      setActing(false);
    }
  }

  const isLoading = items === null && loadError === null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl">Заявки організаторів</h1>
        <p className="mt-1 text-sm text-ivory-500">
          Схвалення надає роль ORGANIZER (користувач має увійти знову); відхилення
          потребує причини; відкликання ролі призупиняє активні події власника.
        </p>
      </div>

      <div className="max-w-xs">
        <Select
          label="Фільтр за статусом"
          name="statusFilter"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          {STATUS_FILTERS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </div>

      {notice !== null ? (
        <div
          role="status"
          className="rounded-md border border-emerald-800 bg-emerald-950/60 px-4 py-3 text-sm text-emerald-200"
        >
          {notice}
        </div>
      ) : null}

      {isLoading ? (
        <div className="flex flex-col gap-3" aria-label="Завантаження заявок">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : loadError !== null ? (
        <div className="flex flex-col gap-3">
          <Alert tone="error">{loadError}</Alert>
          <div>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setLoadError(null);
                setItems(null);
                setRetryCount((c) => c + 1);
              }}
            >
              Спробувати знову
            </Button>
          </div>
        </div>
      ) : items !== null && items.length === 0 ? (
        <EmptyState
          title="Заявок не знайдено"
          description="Змініть фільтр за статусом."
        />
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ivory-500" aria-live="polite">
            Знайдено заявок: {total}
          </p>
          <div className="overflow-x-auto rounded-lg border border-charcoal-700">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-charcoal-700 bg-charcoal-900 text-ivory-500">
                  <th scope="col" className="px-4 py-3 font-medium">Користувач</th>
                  <th scope="col" className="px-4 py-3 font-medium">Статус</th>
                  <th scope="col" className="px-4 py-3 font-medium">Мотивація / причина</th>
                  <th scope="col" className="px-4 py-3 font-medium">Створено</th>
                  <th scope="col" className="px-4 py-3 font-medium">Дії</th>
                </tr>
              </thead>
              <tbody>
                {(items ?? []).map((item) => (
                  <tr
                    key={item.id}
                    className="border-b border-charcoal-800 bg-charcoal-900 last:border-0"
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-ivory-100">{item.user.name}</p>
                      <p className="text-xs text-ivory-500">{item.user.email}</p>
                    </td>
                    <td className="px-4 py-3">{statusBadge(item.status)}</td>
                    <td className="px-4 py-3 text-ivory-300">
                      {item.status === "REJECTED" && item.reason ? (
                        <p>Причина: {item.reason}</p>
                      ) : null}
                      {item.message ? <p>{item.message}</p> : <p className="text-ivory-500">—</p>}
                    </td>
                    <td className="px-4 py-3 text-ivory-300">
                      {formatEventDate(item.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-2">
                        {item.status === "PENDING" ? (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              variant="ghost"
                              onClick={() => {
                                setRowError(null);
                                setRejectReason("");
                                setRejectError(null);
                                setConfirmKey(`${item.id}:approve`);
                              }}
                            >
                              Схвалити
                            </Button>
                            <Button
                              type="button"
                              variant="danger"
                              onClick={() => {
                                setRowError(null);
                                setRejectReason(item.reason ?? "");
                                setRejectError(null);
                                setConfirmKey(`${item.id}:reject`);
                              }}
                            >
                              Відхилити
                            </Button>
                          </div>
                        ) : null}
                        {item.status === "APPROVED" ? (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              variant="danger"
                              onClick={() => {
                                setRowError(null);
                                setConfirmKey(`${item.id}:demote`);
                              }}
                            >
                              Відкликати роль
                            </Button>
                          </div>
                        ) : null}
                        {confirmKey === `${item.id}:approve` ? (
                          <ConfirmActions
                            label={`Схвалити заявку ${item.user.email}? Користувач стане організатором після повторного входу.`}
                            confirmLabel="Схвалити"
                            pending={acting}
                            onConfirm={() => void handleApprove(item)}
                            onDismiss={() => setConfirmKey(null)}
                          />
                        ) : null}
                        {confirmKey === `${item.id}:reject` ? (
                          <Card title="Відхилення заявки">
                            <form
                              onSubmit={(e) => void handleReject(e, item)}
                              className="flex flex-col gap-3"
                            >
                              <div className="flex flex-col gap-1.5">
                                <label
                                  htmlFor={`reject-reason-${item.id}`}
                                  className="text-sm font-medium text-ivory-300"
                                >
                                  Причина відхилення (обовʼязково)
                                </label>
                                <textarea
                                  id={`reject-reason-${item.id}`}
                                  rows={3}
                                  value={rejectReason}
                                  onChange={(e) => setRejectReason(e.target.value)}
                                  placeholder="Наприклад: недостатньо інформації про заплановані події…"
                                  aria-invalid={rejectError ? true : undefined}
                                  className={`rounded-md border bg-charcoal-800 px-3 py-2 text-sm text-ivory-100 placeholder:text-ivory-500 focus:outline-none focus:ring-2 ${
                                    rejectError
                                      ? "border-red-700 focus:border-red-500 focus:ring-red-900"
                                      : "border-charcoal-600 focus:border-gold-500 focus:ring-gold-700"
                                  }`}
                                />
                                {rejectError ? (
                                  <p role="alert" className="text-xs text-red-400">
                                    {rejectError}
                                  </p>
                                ) : null}
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <Button type="submit" variant="danger" loading={acting}>
                                  Відхилити
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  disabled={acting}
                                  onClick={() => setConfirmKey(null)}
                                >
                                  Залишити
                                </Button>
                              </div>
                            </form>
                          </Card>
                        ) : null}
                        {confirmKey === `${item.id}:demote` ? (
                          <ConfirmActions
                            label={`Відкликати роль у ${item.user.email}? Активні події власника буде призупинено.`}
                            confirmLabel="Відкликати роль"
                            pending={acting}
                            onConfirm={() => void handleDemote(item)}
                            onDismiss={() => setConfirmKey(null)}
                          />
                        ) : null}
                        {rowError !== null && rowError.key.startsWith(item.id) ? (
                          <Alert tone="error">{rowError.message}</Alert>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            totalPages={totalPages}
            onChange={(next) => setPage(next)}
          />
        </div>
      )}
    </div>
  );
}
