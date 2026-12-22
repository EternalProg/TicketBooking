import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { toUserMessage } from "../auth/AuthContext.tsx";
import { EventCard } from "../components/EventCard.tsx";
import {
  Alert,
  Button,
  EmptyState,
  Input,
  Pagination,
  Select,
  Skeleton,
} from "../components/ui.tsx";
import { listCategories, listEvents } from "../lib/events.ts";
import type {
  Category,
  EventAvailability,
  EventItem,
  EventSortField,
  EventSortOrder,
} from "../lib/events.ts";
import { endOfDayIso, startOfDayIso } from "../lib/format.ts";

interface DraftFilters {
  search: string;
  category: string;
  dateFrom: string;
  dateTo: string;
  minPrice: string;
  maxPrice: string;
  availability: string;
  sort: string;
  order: EventSortOrder;
  limit: string;
}

interface AppliedFilters {
  search?: string;
  category?: string;
  dateFrom?: string;
  dateTo?: string;
  minPrice?: number;
  maxPrice?: number;
  availability?: EventAvailability;
  sort?: EventSortField;
  order: EventSortOrder;
  page: number;
  limit: number;
}

const EMPTY_DRAFT: DraftFilters = {
  search: "",
  category: "",
  dateFrom: "",
  dateTo: "",
  minPrice: "",
  maxPrice: "",
  availability: "",
  sort: "date",
  order: "asc",
  limit: "9",
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateInput(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function baseFilters(
  order: EventSortOrder,
  page: number,
  limit: number,
): AppliedFilters {
  return { order, page, limit };
}

/** "" → undefined; invalid (NaN or < 0) → null. */
function parsePrice(raw: string | null): number | undefined | null {
  if (raw === null || raw.trim() === "") return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

function parseApplied(params: URLSearchParams): {
  filters: AppliedFilters;
  validationError: string | null;
} {
  const availabilityRaw = params.get("availability") ?? "";
  const availability: EventAvailability | undefined =
    availabilityRaw === "available" || availabilityRaw === "sold-out"
      ? availabilityRaw
      : undefined;

  const sortRaw = params.get("sort") ?? "";
  const sort: EventSortField | undefined =
    sortRaw === "date" ||
    sortRaw === "price" ||
    sortRaw === "popularity" ||
    sortRaw === "availability"
      ? sortRaw
      : undefined;

  const orderRaw = params.get("order") ?? "asc";
  const order: EventSortOrder = orderRaw === "desc" ? "desc" : "asc";

  const pageRaw = Number(params.get("page") ?? "1");
  const page = Number.isInteger(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const limitRaw = Number(params.get("limit") ?? "9");
  const limit =
    Number.isInteger(limitRaw) && limitRaw >= 1 && limitRaw <= 100 ? limitRaw : 9;

  const dateFrom = params.get("dateFrom") ?? undefined;
  const dateTo = params.get("dateTo") ?? undefined;
  if (dateFrom !== undefined && !isValidDateInput(dateFrom)) {
    return {
      filters: baseFilters(order, page, limit),
      validationError: "Невірний формат дати початку.",
    };
  }
  if (dateTo !== undefined && !isValidDateInput(dateTo)) {
    return {
      filters: baseFilters(order, page, limit),
      validationError: "Невірний формат дати завершення.",
    };
  }
  if (dateFrom !== undefined && dateTo !== undefined && dateFrom > dateTo) {
    return {
      filters: baseFilters(order, page, limit),
      validationError: "Дата початку не може бути пізнішою за дату завершення.",
    };
  }

  const minPrice = parsePrice(params.get("minPrice"));
  const maxPrice = parsePrice(params.get("maxPrice"));
  if (minPrice === null || maxPrice === null) {
    return {
      filters: baseFilters(order, page, limit),
      validationError: "Ціна має бути числом не меншим за нуль.",
    };
  }
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    return {
      filters: baseFilters(order, page, limit),
      validationError: "Мінімальна ціна не може перевищувати максимальну.",
    };
  }

  const search = params.get("search")?.trim() || undefined;
  const category = params.get("category")?.trim() || undefined;

  return {
    filters: {
      search,
      category,
      dateFrom,
      dateTo,
      minPrice,
      maxPrice,
      availability,
      sort,
      order,
      page,
      limit,
    },
    validationError: null,
  };
}

function draftFromParams(params: URLSearchParams): DraftFilters {
  return {
    search: params.get("search") ?? "",
    category: params.get("category") ?? "",
    dateFrom: params.get("dateFrom") ?? "",
    dateTo: params.get("dateTo") ?? "",
    minPrice: params.get("minPrice") ?? "",
    maxPrice: params.get("maxPrice") ?? "",
    availability: params.get("availability") ?? "",
    sort: params.get("sort") ?? "date",
    order: params.get("order") === "desc" ? "desc" : "asc",
    limit: params.get("limit") ?? "9",
  };
}

interface EventsResult {
  key: string;
  events: EventItem[];
  total: number;
  totalPages: number;
}

interface EventsFailure {
  key: string;
  message: string;
}

export function EventsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const { filters: applied, validationError } = useMemo(
    () => parseApplied(searchParams),
    [searchParams],
  );

  const [draft, setDraft] = useState<DraftFilters>(() => draftFromParams(searchParams));
  const [draftErrors, setDraftErrors] = useState<{ date?: string; price?: string }>({});

  const [categories, setCategories] = useState<Category[] | null>(null);
  const [categoriesError, setCategoriesError] = useState<string | null>(null);
  const categoriesLoading = categories === null && categoriesError === null;

  const [retryCount, setRetryCount] = useState(0);
  const [result, setResult] = useState<EventsResult | null>(null);
  const [failure, setFailure] = useState<EventsFailure | null>(null);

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
  }, []);

  // Full ISO datetimes (with offset) derived from date-only URL params —
  // the backend requires `datetime({ offset: true })`, never date-only.
  const requestKey = useMemo(
    () =>
      JSON.stringify({
        ...applied,
        dateFrom: applied.dateFrom ? startOfDayIso(applied.dateFrom) : undefined,
        dateTo: applied.dateTo ? endOfDayIso(applied.dateTo) : undefined,
      }),
    [applied],
  );

  useEffect(() => {
    if (validationError) return;
    let cancelled = false;
    const params = JSON.parse(requestKey) as AppliedFilters;
    listEvents({ ...params, scope: "public" })
      .then((res) => {
        if (cancelled) return;
        setResult({
          key: requestKey,
          events: res.data,
          total: res.pagination.total,
          totalPages: res.pagination.totalPages,
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) setFailure({ key: requestKey, message: toUserMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [requestKey, retryCount, validationError]);

  const current = result?.key === requestKey ? result : null;
  const currentError = failure?.key === requestKey ? failure.message : null;
  const isLoading = validationError === null && current === null && currentError === null;
  const events = current?.events ?? null;

  function set<K extends keyof DraftFilters>(key: K, value: DraftFilters[K]): void {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function validateDraft(): boolean {
    const errors: { date?: string; price?: string } = {};
    const from = draft.dateFrom.trim();
    const to = draft.dateTo.trim();
    if (from !== "" && !isValidDateInput(from)) {
      errors.date = "Введіть коректну дату початку.";
    } else if (to !== "" && !isValidDateInput(to)) {
      errors.date = "Введіть коректну дату завершення.";
    } else if (from !== "" && to !== "" && from > to) {
      errors.date = "Дата початку не може бути пізнішою за дату завершення.";
    }
    const min = parsePrice(draft.minPrice.trim() === "" ? null : draft.minPrice);
    const max = parsePrice(draft.maxPrice.trim() === "" ? null : draft.maxPrice);
    if (min === null || max === null) {
      errors.price = "Ціна має бути числом не меншим за нуль.";
    } else if (min !== undefined && max !== undefined && min > max) {
      errors.price = "Мінімальна ціна не може перевищувати максимальну.";
    }
    setDraftErrors(errors);
    return Object.keys(errors).length === 0;
  }

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    if (!validateDraft()) return;
    const next = new URLSearchParams();
    if (draft.search.trim() !== "") next.set("search", draft.search.trim());
    if (draft.category !== "") next.set("category", draft.category);
    if (draft.dateFrom.trim() !== "") next.set("dateFrom", draft.dateFrom.trim());
    if (draft.dateTo.trim() !== "") next.set("dateTo", draft.dateTo.trim());
    if (draft.minPrice.trim() !== "") next.set("minPrice", draft.minPrice.trim());
    if (draft.maxPrice.trim() !== "") next.set("maxPrice", draft.maxPrice.trim());
    if (draft.availability !== "") next.set("availability", draft.availability);
    if (draft.sort !== "") next.set("sort", draft.sort);
    next.set("order", draft.order);
    next.set("limit", draft.limit);
    next.set("page", "1");
    setSearchParams(next);
  }

  function handleReset(): void {
    setDraft({ ...EMPTY_DRAFT });
    setDraftErrors({});
    setSearchParams({});
  }

  function handlePageChange(page: number): void {
    const next = new URLSearchParams(searchParams);
    next.set("page", String(page));
    setSearchParams(next);
  }

  function handleRetry(): void {
    setFailure(null);
    setRetryCount((c) => c + 1);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl">Події</h1>
        <p className="mt-1 text-sm text-ivory-500">
          Концерти, виставки, лекції та змагання — обирайте подію до душі.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-charcoal-700 bg-charcoal-900 p-4 md:p-5"
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Input
            label="Пошук"
            name="search"
            type="search"
            placeholder="Назва або опис…"
            value={draft.search}
            onChange={(e) => set("search", e.target.value)}
          />
          <Select
            label="Категорія"
            name="category"
            value={draft.category}
            onChange={(e) => set("category", e.target.value)}
            disabled={categoriesLoading}
            hint={categoriesError ?? undefined}
          >
            <option value="">Усі категорії</option>
            {(categories ?? []).map((c) => (
              <option key={c.id} value={c.slug}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select
            label="Наявність"
            name="availability"
            value={draft.availability}
            onChange={(e) => set("availability", e.target.value)}
          >
            <option value="">Усі</option>
            <option value="available">Доступні</option>
            <option value="sold-out">Розпродані</option>
          </Select>
          <Input
            label="Дата від"
            name="dateFrom"
            type="date"
            value={draft.dateFrom}
            onChange={(e) => set("dateFrom", e.target.value)}
            error={draftErrors.date}
          />
          <Input
            label="Дата до"
            name="dateTo"
            type="date"
            value={draft.dateTo}
            onChange={(e) => set("dateTo", e.target.value)}
          />
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Ціна від"
              name="minPrice"
              type="number"
              min="0"
              placeholder="0"
              value={draft.minPrice}
              onChange={(e) => set("minPrice", e.target.value)}
              error={draftErrors.price}
            />
            <Input
              label="Ціна до"
              name="maxPrice"
              type="number"
              min="0"
              placeholder="500"
              value={draft.maxPrice}
              onChange={(e) => set("maxPrice", e.target.value)}
            />
          </div>
          <Select
            label="Сортування"
            name="sort"
            value={draft.sort}
            onChange={(e) => set("sort", e.target.value)}
          >
            <option value="date">За датою</option>
            <option value="price">За ціною</option>
            <option value="popularity">За популярністю</option>
            <option value="availability">За наявністю</option>
          </Select>
          <Select
            label="Порядок"
            name="order"
            value={draft.order}
            onChange={(e) => set("order", e.target.value as EventSortOrder)}
          >
            <option value="asc">За зростанням</option>
            <option value="desc">За спаданням</option>
          </Select>
          <Select
            label="На сторінці"
            name="limit"
            value={draft.limit}
            onChange={(e) => set("limit", e.target.value)}
          >
            <option value="6">6</option>
            <option value="9">9</option>
            <option value="12">12</option>
            <option value="24">24</option>
          </Select>
        </div>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <Button type="submit">Застосувати фільтри</Button>
          <Button type="button" variant="ghost" onClick={handleReset}>
            Скинути
          </Button>
        </div>
      </form>

      {validationError ? (
        <Alert tone="error">{validationError}</Alert>
      ) : isLoading ? (
        <div
          className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"
          aria-label="Завантаження подій"
        >
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="flex flex-col gap-3 rounded-lg border border-charcoal-700 bg-charcoal-900 p-5"
            >
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/3" />
            </div>
          ))}
        </div>
      ) : currentError ? (
        <div className="flex flex-col gap-3">
          <Alert tone="error">{currentError}</Alert>
          <div>
            <Button type="button" variant="ghost" onClick={handleRetry}>
              Спробувати знову
            </Button>
          </div>
        </div>
      ) : events !== null && events.length === 0 ? (
        <EmptyState
          title="Подій не знайдено"
          description="Спробуйте змінити фільтри або пошуковий запит."
          action={
            <Button type="button" variant="ghost" onClick={handleReset}>
              Скинути фільтри
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-ivory-500" aria-live="polite">
            Знайдено подій: {current?.total ?? 0}
          </p>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(events ?? []).map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
          <Pagination
            page={applied.page}
            totalPages={current?.totalPages ?? 0}
            onChange={handlePageChange}
          />
        </div>
      )}
    </div>
  );
}
