import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { toUserMessage } from "../../auth/AuthContext.tsx";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Pagination,
  Select,
  Skeleton,
} from "../../components/ui.tsx";
import { formatEventDate, formatPrice } from "../../lib/format.ts";
import { listCategories, listEvents } from "../../lib/events.ts";
import type { Category, EventItem, EventStatus } from "../../lib/events.ts";
import {
  createEvent,
  deleteEvent,
  toAdminEventMessage,
  updateEvent,
} from "../../lib/admin.ts";
import type { CreateEventBody, UpdateEventBody } from "../../lib/admin.ts";
import { suspendEvent } from "../../lib/organizer.ts";

const PAGE_LIMIT = 10;

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "Усі статуси" },
  { value: "DRAFT", label: "Чернетки" },
  { value: "PUBLISHED", label: "Опубліковані" },
  { value: "SUSPENDED", label: "Призупинені" },
  { value: "CANCELLED", label: "Скасовані" },
];

const STATUS_LABELS: Record<EventStatus, string> = {
  DRAFT: "Чернетка",
  PUBLISHED: "Опубліковано",
  SUSPENDED: "Призупинено",
  CANCELLED: "Скасовано",
};

function statusBadge(status: EventStatus) {
  if (status === "PUBLISHED") return <Badge tone="success">{STATUS_LABELS[status]}</Badge>;
  if (status === "CANCELLED") return <Badge tone="danger">{STATUS_LABELS[status]}</Badge>;
  if (status === "SUSPENDED") return <Badge tone="gold">{STATUS_LABELS[status]}</Badge>;
  return <Badge tone="muted">{STATUS_LABELS[status]}</Badge>;
}

/** datetime-local input value (yyyy-MM-ddTHH:mm, local) → full ISO with offset. */
function datetimeLocalToIso(value: string): string | null {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

/** Full ISO datetime → datetime-local input value in local time. */
function isoToDatetimeLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

interface EventFormDraft {
  title: string;
  description: string;
  date: string;
  location: string;
  totalTickets: string;
  price: string;
  imageUrl: string;
  categoryId: string;
  status: EventStatus;
}

const EMPTY_FORM: EventFormDraft = {
  title: "",
  description: "",
  date: "",
  location: "",
  totalTickets: "",
  price: "",
  imageUrl: "",
  categoryId: "",
  status: "DRAFT",
};

function draftFromEvent(event: EventItem): EventFormDraft {
  return {
    title: event.title,
    description: event.description,
    date: isoToDatetimeLocal(event.date),
    location: event.location,
    totalTickets: String(event.totalTickets),
    price: String(event.price),
    imageUrl: event.imageUrl ?? "",
    categoryId: event.category.id,
    status: event.status,
  };
}

function validateDraft(
  draft: EventFormDraft,
  categories: Category[],
  editing: EventItem | null,
): { errors: Partial<Record<keyof EventFormDraft, string>>; isoDate: string | null } {
  const errors: Partial<Record<keyof EventFormDraft, string>> = {};
  if (draft.title.trim() === "") errors.title = "Вкажіть назву події.";
  if (draft.description.trim() === "") errors.description = "Вкажіть опис події.";
  if (draft.location.trim() === "") errors.location = "Вкажіть місце проведення.";
  const isoDate = draft.date.trim() === "" ? null : datetimeLocalToIso(draft.date.trim());
  if (isoDate === null) {
    errors.date = "Вкажіть коректні дату й час події.";
  } else if (
    draft.status === "PUBLISHED" &&
    (editing === null || editing.status !== "PUBLISHED") &&
    new Date(isoDate).getTime() <= Date.now()
  ) {
    errors.date = "Неможливо опублікувати подію з датою у минулому.";
  }
  const total = Number(draft.totalTickets);
  if (
    draft.totalTickets.trim() === "" ||
    !Number.isInteger(total) ||
    total <= 0
  ) {
    errors.totalTickets = "Кількість квитків має бути цілим числом більшим за нуль.";
  }
  const price = Number(draft.price);
  if (draft.price.trim() === "" || !Number.isFinite(price) || price < 0) {
    errors.price = "Ціна має бути числом не меншим за нуль.";
  }
  if (draft.imageUrl.trim() !== "") {
    try {
      const url = new URL(draft.imageUrl.trim());
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        errors.imageUrl = "Посилання має починатися з http:// або https://.";
      }
    } catch {
      errors.imageUrl = "Вкажіть коректне посилання на зображення або залиште поле порожнім.";
    }
  }
  if (draft.categoryId === "") {
    errors.categoryId = "Оберіть категорію.";
  } else {
    const category = categories.find((c) => c.id === draft.categoryId);
    if (!category) {
      errors.categoryId = "Обрану категорію не знайдено.";
    } else if (!category.isActive && draft.status !== "CANCELLED") {
      errors.categoryId = "Категорія неактивна і не може бути використана для події.";
    }
  }
  return { errors, isoDate };
}

/**
 * Inline lifecycle/delete confirmation (no external modal lib): replaces the
 * row actions while an action awaits confirmation, mirroring the booking
 * cancel pattern in `pages/Bookings.tsx`.
 */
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
        <Button
          type="button"
          variant="danger"
          loading={pending}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={onDismiss}
        >
          Залишити
        </Button>
      </div>
    </div>
  );
}

export function AdminEventsPage({ scope = "all" }: { scope?: "all" | "own" } = {}) {
  const isOwnScope = scope === "own";
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [suspendReason, setSuspendReason] = useState("");

  const [categories, setCategories] = useState<Category[] | null>(null);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<EventItem | null>(null);
  const [draft, setDraft] = useState<EventFormDraft>({ ...EMPTY_FORM });
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof EventFormDraft, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [rowError, setRowError] = useState<{ key: string; message: string } | null>(null);

  const requestKey = useMemo(
    () => JSON.stringify({ statusFilter, page }),
    [statusFilter, page],
  );

  useEffect(() => {
    let cancelled = false;
    listCategories()
      .then((list) => {
        if (!cancelled) setCategories(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) setCategoriesError(toUserMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [retryCount]);

  useEffect(() => {
    let cancelled = false;
    const params = JSON.parse(requestKey) as { statusFilter: string; page: number };
    const status =
      params.statusFilter === "DRAFT" ||
      params.statusFilter === "PUBLISHED" ||
      params.statusFilter === "SUSPENDED" ||
      params.statusFilter === "CANCELLED"
        ? (params.statusFilter as EventStatus)
        : undefined;
    listEvents({ page: params.page, limit: PAGE_LIMIT, ...(status ? { status } : {}) })
      .then((res) => {
        if (cancelled) return;
        // Owner scoping is server-side: with an ORGANIZER token the backend
        // returns only owned rows in every status (`EventListFilter`
        // organizerId scope), so the response is used as-is — including its
        // pagination (no client-side narrowing, no total/pages mismatch).
        setEvents(res.data);
        setTotalPages(res.pagination.totalPages);
        setTotal(res.pagination.total);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setEvents(null);
          setLoadError(toUserMessage(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [requestKey, retryCount]);

  function reload(): void {
    setEvents(null);
    setRowError(null);
    setSuspendReason("");
    setRetryCount((c) => c + 1);
  }

  function scrollToForm(): void {
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function openCreate(): void {
    setEditing(null);
    setDraft({ ...EMPTY_FORM });
    setFormErrors({});
    setFormError(null);
    setFormSuccess(null);
    setFormOpen(true);
    scrollToForm();
  }

  function openEdit(event: EventItem): void {
    setEditing(event);
    setDraft(draftFromEvent(event));
    setFormErrors({});
    setFormError(null);
    setFormSuccess(null);
    setFormOpen(true);
    scrollToForm();
  }

  function set<K extends keyof EventFormDraft>(key: K, value: EventFormDraft[K]): void {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const { errors, isoDate } = validateDraft(draft, categories ?? [], editing);
    setFormErrors(errors);
    if (Object.keys(errors).length > 0 || isoDate === null) return;
    setSaving(true);
    setFormError(null);
    setFormSuccess(null);
    try {
      if (editing === null) {
        const body: CreateEventBody = {
          title: draft.title.trim(),
          description: draft.description.trim(),
          date: isoDate,
          location: draft.location.trim(),
          totalTickets: Number(draft.totalTickets),
          price: Number(draft.price),
          ...(draft.imageUrl.trim() !== "" ? { imageUrl: draft.imageUrl.trim() } : {}),
          categoryId: draft.categoryId,
          status: draft.status,
        };
        const created = await createEvent(body);
        setFormSuccess(`Подію «${created.title}» створено.`);
        setDraft({ ...EMPTY_FORM });
      } else {
        const body: UpdateEventBody = {
          title: draft.title.trim(),
          description: draft.description.trim(),
          date: isoDate,
          location: draft.location.trim(),
          totalTickets: Number(draft.totalTickets),
          price: Number(draft.price),
          imageUrl: draft.imageUrl.trim() === "" ? null : draft.imageUrl.trim(),
          categoryId: draft.categoryId,
          ...(draft.status !== editing.status ? { status: draft.status } : {}),
        };
        const updated = await updateEvent(editing.id, body);
        setFormSuccess(`Подію «${updated.title}» оновлено.`);
        setEditing(updated);
        setDraft(draftFromEvent(updated));
      }
      reload();
    } catch (err: unknown) {
      setFormError(toAdminEventMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleLifecycle(event: EventItem, next: EventStatus): Promise<void> {
    setActing(true);
    setRowError(null);
    try {
      await updateEvent(event.id, { status: next });
      setConfirmKey(null);
      reload();
    } catch (err: unknown) {
      setRowError({ key: `${event.id}:status`, message: toAdminEventMessage(err) });
    } finally {
      setActing(false);
    }
  }

  async function handleDelete(event: EventItem): Promise<void> {
    setActing(true);
    setRowError(null);
    try {
      await deleteEvent(event.id);
      setConfirmKey(null);
      reload();
    } catch (err: unknown) {
      setRowError({ key: `${event.id}:delete`, message: toAdminEventMessage(err) });
    } finally {
      setActing(false);
    }
  }

  async function handleSuspend(event: EventItem): Promise<void> {
    if (suspendReason.trim() === "") {
      setRowError({
        key: `${event.id}:suspend`,
        message: "Для призупинення події потрібно вказати причину.",
      });
      return;
    }
    setActing(true);
    setRowError(null);
    try {
      await suspendEvent(event.id, suspendReason.trim());
      setConfirmKey(null);
      setSuspendReason("");
      reload();
    } catch (err: unknown) {
      setRowError({ key: `${event.id}:suspend`, message: toAdminEventMessage(err) });
    } finally {
      setActing(false);
    }
  }

  const isLoading = events === null && loadError === null;
  const activeCategories = (categories ?? []).filter((c) => c.isActive);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl">
            {isOwnScope ? "Мої події" : "Керування подіями"}
          </h1>
          <p className="mt-1 text-sm text-ivory-500">
            {isOwnScope
              ? "Створення та керування власними подіями. Редагування призупиненої події повертає її в чернетки на повторну модерацію."
              : "Створення, редагування, публікація, скасування, призупинення та видалення подій."}
          </p>
        </div>
        <Button type="button" onClick={openCreate}>
          Створити подію
        </Button>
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

      {formOpen ? (
        <div ref={formRef} className="scroll-mt-6">
        <Card title={editing === null ? "Нова подія" : `Редагування: ${editing.title}`}>
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
            <Input
              label="Назва"
              name="title"
              value={draft.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="Наприклад: Джазовий вечір"
              error={formErrors.title}
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="event-description" className="text-sm font-medium text-ivory-300">
                Опис
              </label>
              <textarea
                id="event-description"
                name="description"
                rows={4}
                value={draft.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="Про що ця подія…"
                aria-invalid={formErrors.description ? true : undefined}
                className={`rounded-md border bg-charcoal-800 px-3 py-2 text-sm text-ivory-100 placeholder:text-ivory-500 focus:outline-none focus:ring-2 ${
                  formErrors.description
                    ? "border-red-700 focus:border-red-500 focus:ring-red-900"
                    : "border-charcoal-600 focus:border-gold-500 focus:ring-gold-700"
                }`}
              />
              {formErrors.description ? (
                <p role="alert" className="text-xs text-red-400">
                  {formErrors.description}
                </p>
              ) : null}
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Input
                label="Дата і час"
                name="date"
                type="datetime-local"
                value={draft.date}
                onChange={(e) => set("date", e.target.value)}
                error={formErrors.date}
              />
              <Input
                label="Місце"
                name="location"
                value={draft.location}
                onChange={(e) => set("location", e.target.value)}
                placeholder="Наприклад: Головна зала"
                error={formErrors.location}
              />
              <Input
                label="Кількість квитків"
                name="totalTickets"
                type="number"
                min="1"
                step="1"
                value={draft.totalTickets}
                onChange={(e) => set("totalTickets", e.target.value)}
                error={formErrors.totalTickets}
                hint={editing !== null ? `Продано: ${editing.soldTickets}. Нова кількість не може бути меншою.` : undefined}
              />
              <Input
                label="Ціна (₴)"
                name="price"
                type="number"
                min="0"
                step="0.01"
                value={draft.price}
                onChange={(e) => set("price", e.target.value)}
                error={formErrors.price}
              />
              <Input
                label="Посилання на зображення (необовʼязково)"
                name="imageUrl"
                type="url"
                value={draft.imageUrl}
                onChange={(e) => set("imageUrl", e.target.value)}
                placeholder="https://…"
                error={formErrors.imageUrl}
              />
              <Select
                label="Категорія"
                name="categoryId"
                value={draft.categoryId}
                onChange={(e) => set("categoryId", e.target.value)}
                error={formErrors.categoryId}
                hint={categoriesError ?? (categories === null ? "Завантаження категорій…" : undefined)}
                disabled={categories === null}
              >
                <option value="">Оберіть категорію</option>
                {(categories ?? []).map((c) => (
                  <option key={c.id} value={c.id} disabled={!c.isActive}>
                    {c.name}
                    {c.isActive ? "" : " (неактивна)"}
                  </option>
                ))}
              </Select>
              <Select
                label="Статус"
                name="status"
                value={draft.status}
                onChange={(e) => set("status", e.target.value as EventStatus)}
                hint="Перехід: чернетка → опубліковано → скасовано. Призупинення — окремою кнопкою «Зупинити» з причиною."
              >
                <option value="DRAFT">Чернетка</option>
                <option value="PUBLISHED">Опубліковано</option>
                <option value="SUSPENDED" disabled={editing === null}>
                  Призупинено (поточний стан модерації)
                </option>
                <option value="CANCELLED">Скасовано</option>
              </Select>
            </div>
            {formError !== null ? <Alert tone="error">{formError}</Alert> : null}
            {formSuccess !== null ? (
              <div
                role="status"
                className="rounded-md border border-emerald-800 bg-emerald-950/60 px-4 py-3 text-sm text-emerald-200"
              >
                {formSuccess}
              </div>
            ) : null}
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button type="submit" loading={saving}>
                {editing === null ? "Створити подію" : "Зберегти зміни"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setFormOpen(false)}>
                Закрити
              </Button>
            </div>
          </form>
        </Card>
        </div>
      ) : null}

      {isLoading ? (
        <div className="flex flex-col gap-3" aria-label="Завантаження подій">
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
                setEvents(null);
                setRetryCount((c) => c + 1);
              }}
            >
              Спробувати знову
            </Button>
          </div>
        </div>
      ) : events !== null && events.length === 0 ? (
        <EmptyState
          title="Подій не знайдено"
          description="Змініть фільтр за статусом або створіть першу подію."
          action={
            <Button type="button" variant="ghost" onClick={openCreate}>
              Створити подію
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ivory-500" aria-live="polite">
            Знайдено подій: {total}
          </p>
          <div className="overflow-x-auto rounded-lg border border-charcoal-700">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-charcoal-700 bg-charcoal-900 text-ivory-500">
                  <th scope="col" className="px-4 py-3 font-medium">Назва</th>
                  <th scope="col" className="px-4 py-3 font-medium">Дата</th>
                  <th scope="col" className="px-4 py-3 font-medium">Статус</th>
                  <th scope="col" className="px-4 py-3 font-medium">Категорія</th>
                  <th scope="col" className="px-4 py-3 font-medium">Ціна</th>
                  <th scope="col" className="px-4 py-3 font-medium">Продано / усього</th>
                  <th scope="col" className="px-4 py-3 font-medium">Дії</th>
                </tr>
              </thead>
              <tbody>
                {(events ?? []).map((event) => (
                  <tr key={event.id} className="border-b border-charcoal-800 bg-charcoal-900 last:border-0">
                    <td className="px-4 py-3 font-medium text-ivory-100">{event.title}</td>
                    <td className="px-4 py-3 text-ivory-300">{formatEventDate(event.date)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        {statusBadge(event.status)}
                        {event.status === "SUSPENDED" && event.suspendReason ? (
                          <span className="text-xs text-ivory-500">
                            Причина: {event.suspendReason}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-ivory-300">{event.category.name}</td>
                    <td className="px-4 py-3 text-gold-400">{formatPrice(event.price)}</td>
                    <td className="px-4 py-3 text-ivory-300">
                      {event.soldTickets} / {event.totalTickets}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" variant="ghost" onClick={() => openEdit(event)}>
                            Редагувати
                          </Button>
                          {event.status === "DRAFT" ? (
                            <Button
                              type="button"
                              variant="ghost"
                              onClick={() => {
                                setRowError(null);
                                setConfirmKey(`${event.id}:publish`);
                              }}
                            >
                              Опублікувати
                            </Button>
                          ) : null}
                          {event.status === "SUSPENDED" && !isOwnScope ? (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => {
                                  setRowError(null);
                                  setConfirmKey(`${event.id}:restore-publish`);
                                }}
                              >
                                Відновити
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => {
                                  setRowError(null);
                                  setConfirmKey(`${event.id}:restore-draft`);
                                }}
                              >
                                У чернетки
                              </Button>
                            </>
                          ) : null}
                          {event.status !== "CANCELLED" && event.status !== "SUSPENDED" ? (
                            <Button
                              type="button"
                              variant="ghost"
                              onClick={() => {
                                setRowError(null);
                                setConfirmKey(`${event.id}:cancel`);
                              }}
                            >
                              Скасувати
                            </Button>
                          ) : null}
                          {!isOwnScope &&
                          (event.status === "DRAFT" || event.status === "PUBLISHED") ? (
                            <Button
                              type="button"
                              variant="danger"
                              onClick={() => {
                                setRowError(null);
                                setSuspendReason("");
                                setConfirmKey(`${event.id}:suspend`);
                              }}
                            >
                              Зупинити
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="danger"
                            onClick={() => {
                              setRowError(null);
                              setConfirmKey(`${event.id}:delete`);
                            }}
                          >
                            Видалити
                          </Button>
                        </div>
                        {confirmKey === `${event.id}:publish` ? (
                          <ConfirmActions
                            label={`Опублікувати «${event.title}»? Подія стане видимою для всіх.`}
                            confirmLabel="Опублікувати"
                            pending={acting}
                            onConfirm={() => void handleLifecycle(event, "PUBLISHED")}
                            onDismiss={() => setConfirmKey(null)}
                          />
                        ) : null}
                        {confirmKey === `${event.id}:restore-publish` ? (
                          <ConfirmActions
                            label={`Відновити «${event.title}» з призупинення в опубліковані? Причина модерації буде очищена.`}
                            confirmLabel="Відновити"
                            pending={acting}
                            onConfirm={() => void handleLifecycle(event, "PUBLISHED")}
                            onDismiss={() => setConfirmKey(null)}
                          />
                        ) : null}
                        {confirmKey === `${event.id}:restore-draft` ? (
                          <ConfirmActions
                            label={`Повернути «${event.title}» у чернетки? Причина модерації буде очищена.`}
                            confirmLabel="У чернетки"
                            pending={acting}
                            onConfirm={() => void handleLifecycle(event, "DRAFT")}
                            onDismiss={() => setConfirmKey(null)}
                          />
                        ) : null}
                        {confirmKey === `${event.id}:cancel` ? (
                          <ConfirmActions
                            label={`Скасувати «${event.title}»? Бронювання на скасовану подію неможливі.`}
                            confirmLabel="Скасувати подію"
                            pending={acting}
                            onConfirm={() => void handleLifecycle(event, "CANCELLED")}
                            onDismiss={() => setConfirmKey(null)}
                          />
                        ) : null}
                        {confirmKey === `${event.id}:suspend` ? (
                          <div className="flex flex-col gap-2 rounded-md border border-charcoal-600 bg-charcoal-800 p-2">
                            <p className="text-xs text-ivory-300">
                              Зупинити «{event.title}»? Подія зникне з публічного списку й
                              стане недоступною для бронювання.
                            </p>
                            <label
                              htmlFor={`suspend-reason-${event.id}`}
                              className="text-xs font-medium text-ivory-300"
                            >
                              Причина (обовʼязково)
                            </label>
                            <input
                              id={`suspend-reason-${event.id}`}
                              name="suspendReason"
                              value={suspendReason}
                              onChange={(e) => setSuspendReason(e.target.value)}
                              placeholder="Наприклад: порушення правил майданчика…"
                              className="rounded-md border border-charcoal-600 bg-charcoal-900 px-3 py-2 text-sm text-ivory-100 placeholder:text-ivory-500 focus:border-gold-500 focus:outline-none focus:ring-2 focus:ring-gold-700"
                            />
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="danger"
                                loading={acting}
                                onClick={() => void handleSuspend(event)}
                              >
                                Зупинити
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                disabled={acting}
                                onClick={() => {
                                  setConfirmKey(null);
                                  setSuspendReason("");
                                }}
                              >
                                Залишити
                              </Button>
                            </div>
                          </div>
                        ) : null}
                        {confirmKey === `${event.id}:delete` ? (
                          <ConfirmActions
                            label={`Видалити «${event.title}»? Це можливо лише коли бронювань немає.`}
                            confirmLabel="Видалити"
                            pending={acting}
                            onConfirm={() => void handleDelete(event)}
                            onDismiss={() => setConfirmKey(null)}
                          />
                        ) : null}
                        {rowError !== null && rowError.key.startsWith(event.id) ? (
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
          {activeCategories.length === 0 && categories !== null && categoriesError === null ? (
            <Alert tone="info">
              Немає активних категорій — створіть категорію на сторінці «Категорії», перш ніж створювати події.
            </Alert>
          ) : null}
        </div>
      )}
    </div>
  );
}
