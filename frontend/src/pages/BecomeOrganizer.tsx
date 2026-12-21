import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ApiError } from "../lib/api.ts";
import { useAuth } from "../auth/AuthContext.tsx";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  GoldLink,
  Skeleton,
} from "../components/ui.tsx";
import {
  getMyOrganizerRequest,
  submitOrganizerRequest,
  toOrganizerRequestMessage,
} from "../lib/organizer.ts";
import type { OrganizerRequest } from "../lib/organizer.ts";

const MESSAGE_MAX_LENGTH = 500;

function statusBadge(status: OrganizerRequest["status"]) {
  if (status === "APPROVED") return <Badge tone="success">Схвалено</Badge>;
  if (status === "REJECTED") return <Badge tone="danger">Відхилено</Badge>;
  return <Badge tone="gold">На розгляді</Badge>;
}

export function BecomeOrganizerPage() {
  const { user, refreshProfile } = useAuth();
  const [request, setRequest] = useState<OrganizerRequest | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const data = await getMyOrganizerRequest();
      setRequest(data);
    } catch (err) {
      if (err instanceof ApiError && err.rawCode === "ORGANIZER_REQUEST_NOT_FOUND") {
        setRequest(null);
        return;
      }
      setLoadError(toOrganizerRequestMessage(err));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getMyOrganizerRequest()
      .then((data) => {
        if (!cancelled) setRequest(data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.rawCode === "ORGANIZER_REQUEST_NOT_FOUND") {
          setRequest(null);
          return;
        }
        setLoadError(toOrganizerRequestMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // An approved request changes the role on the server; renew the session so
  // the organizer pages open without logging out and in again.
  const approved = request?.status === "APPROVED";
  const staleRole = user?.role === "USER";
  useEffect(() => {
    if (approved && staleRole) {
      void refreshProfile().catch(() => undefined);
    }
  }, [approved, staleRole, refreshProfile]);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmed = message.trim();
    if (trimmed.length > MESSAGE_MAX_LENGTH) {
      setFieldError(`Мотивація має містити не більше ${MESSAGE_MAX_LENGTH} символів.`);
      return;
    }
    setFieldError(null);
    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await submitOrganizerRequest(trimmed === "" ? undefined : trimmed);
      setRequest(created);
      setMessage("");
    } catch (err) {
      setSubmitError(toOrganizerRequestMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (user?.role === "ORGANIZER") {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        <Card title="Ви — організатор">
          <p className="text-sm text-ivory-300">
            Ваша роль — ORGANIZER. Створюйте та керуйте власними подіями на сторінці{" "}
            <GoldLink to="/organizer/events">«Мої події»</GoldLink>.
          </p>
        </Card>
      </div>
    );
  }

  if (user?.role === "ADMIN") {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        <Card title="Заявки на роль організатора">
          <p className="text-sm text-ivory-300">
            Ви — адміністратор. Розглядайте заявки на сторінці{" "}
            <GoldLink to="/admin/requests">«Заявки»</GoldLink>.
          </p>
        </Card>
      </div>
    );
  }

  if (request === undefined && loadError === null) {
    return (
      <div className="flex flex-col gap-3" aria-label="Завантаження заявки">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (loadError !== null) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
        <Alert tone="error">{loadError}</Alert>
        <div>
          <Button type="button" variant="ghost" onClick={() => void load()}>
            Спробувати знову
          </Button>
        </div>
      </div>
    );
  }

  if (request?.status === "PENDING") {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        <Card title="Заявка на розгляді">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">{statusBadge(request.status)}</div>
            <p className="text-sm text-ivory-300">
              Вашу заявку отримано. Адміністратор розгляне її найближчим часом — ця
              сторінка покаже рішення автоматично після оновлення.
            </p>
            {request.message ? (
              <p className="rounded-md border border-charcoal-600 bg-charcoal-800 px-3 py-2 text-sm text-ivory-300">
                {request.message}
              </p>
            ) : null}
            <div>
              <Button type="button" variant="ghost" onClick={() => void load()}>
                Оновити статус
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  if (request?.status === "APPROVED") {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
        <Card title="Заявку схвалено">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">{statusBadge(request.status)}</div>
            <p className="text-sm text-ivory-300">
              Вітаємо! Вам надано роль організатора, сесію оновлено автоматично.
            </p>
            <p className="text-sm text-ivory-300">
              Тепер ви можете керувати подіями в розділі{" "}
              <GoldLink to="/organizer/events">«Мої події»</GoldLink>.
            </p>
            {request.reason ? (
              <p className="text-sm text-ivory-500">Коментар адміністратора: {request.reason}</p>
            ) : null}
          </div>
        </Card>
      </div>
    );
  }

  const showReapplyForm = request === null || request?.status === "REJECTED";

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <div>
        <h1 className="font-display text-3xl">Стати організатором</h1>
        <p className="mt-1 text-sm text-ivory-500">
          Подайте заявку — адміністратор розгляне її та надасть роль ORGANIZER.
        </p>
      </div>

      {request?.status === "REJECTED" ? (
        <Card title="Заявку відхилено">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">{statusBadge(request.status)}</div>
            {request.reason ? (
              <p className="text-sm text-ivory-300">Причина: {request.reason}</p>
            ) : null}
            <p className="text-sm text-ivory-500">
              Ви можете подати нову заявку нижче.
            </p>
          </div>
        </Card>
      ) : null}

      {showReapplyForm ? (
        <Card title={request === null ? "Нова заявка" : "Повторна заявка"}>
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="organizer-message"
                className="text-sm font-medium text-ivory-300"
              >
                Мотивація (необовʼязково, до {MESSAGE_MAX_LENGTH} символів)
              </label>
              <textarea
                id="organizer-message"
                name="message"
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Розкажіть, які події плануєте організовувати…"
                aria-invalid={fieldError ? true : undefined}
                className={`rounded-md border bg-charcoal-800 px-3 py-2 text-sm text-ivory-100 placeholder:text-ivory-500 focus:outline-none focus:ring-2 ${
                  fieldError
                    ? "border-red-700 focus:border-red-500 focus:ring-red-900"
                    : "border-charcoal-600 focus:border-gold-500 focus:ring-gold-700"
                }`}
              />
              {fieldError ? (
                <p role="alert" className="text-xs text-red-400">
                  {fieldError}
                </p>
              ) : (
                <p className="text-xs text-ivory-500">
                  {message.trim().length} / {MESSAGE_MAX_LENGTH}
                </p>
              )}
            </div>
            {submitError !== null ? <Alert tone="error">{submitError}</Alert> : null}
            <Button type="submit" loading={submitting}>
              Надіслати заявку
            </Button>
          </form>
        </Card>
      ) : null}

      {request === null ? (
        <EmptyState
          title="Заявок поки немає"
          description="Після надсилання заявки тут зʼявиться її статус."
        />
      ) : null}
    </div>
  );
}
