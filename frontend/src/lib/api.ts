/**
 * Typed fetch client for the TicketBooking API.
 *
 * Backend contract (verified in `src/` — frontend never touches it):
 * - Base URL from `VITE_API_URL` (default `http://localhost:3000`), routes under `/api/*`.
 * - Auth is JSON-token, no cookies: login returns `{ accessToken, refreshToken, user }`;
 *   register returns `201` with the user only (no tokens — the client logs in afterwards);
 *   refresh accepts `{ refreshToken }` and returns `{ accessToken }` only (no rotation).
 * - Error shape is `{ statusCode, code?, error, message }`, but `code` is often
 *   absent for auth failures — only `VALIDATION_ERROR` is reliably present. Stable
 *   client-side codes are therefore derived from the HTTP status (see `toStableCode`).
 */

export type StableErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "USER_ALREADY_EXISTS"
  | "RATE_LIMITED"
  | "NETWORK_ERROR"
  | "UNKNOWN_ERROR";

const UKRAINIAN_MESSAGES: Record<StableErrorCode, string> = {
  VALIDATION_ERROR: "Перевірте правильність введених даних.",
  UNAUTHORIZED: "Сесія недійсна або завершена. Увійдіть знову.",
  FORBIDDEN: "Недостатньо прав для цієї дії.",
  NOT_FOUND: "Запитуваний ресурс не знайдено.",
  USER_ALREADY_EXISTS: "Користувач із такою електронною поштою вже існує.",
  RATE_LIMITED: "Забагато спроб. Зачекайте кілька хвилин і спробуйте знову.",
  NETWORK_ERROR:
    "Немає зʼєднання із сервером. Перевірте інтернет-зʼєднання та спробуйте знову.",
  UNKNOWN_ERROR: "Сталася неочікувана помилка. Спробуйте пізніше.",
};

export function messageForCode(code: StableErrorCode): string {
  return UKRAINIAN_MESSAGES[code];
}

export class ApiError extends Error {
  readonly code: StableErrorCode;
  readonly status: number;
  /** Raw server message (English/debug) — never render directly to users. */
  readonly detail: string | undefined;
  /**
   * Raw backend `code` (e.g. `BOOKING_CANCEL_WINDOW_CLOSED`, `EVENT_CANCELLED`).
   * Often absent — the backend only sets it for some domain failures.
   * Domain clients use it to pick exact Ukrainian messages; never render it.
   */
  readonly rawCode: string | undefined;

  constructor(code: StableErrorCode, status: number, detail?: string, rawCode?: string) {
    super(UKRAINIAN_MESSAGES[code]);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.detail = detail;
    this.rawCode = rawCode;
  }
}

function toStableCode(status: number, bodyCode: unknown): StableErrorCode {
  if (bodyCode === "VALIDATION_ERROR") return "VALIDATION_ERROR";
  // The backend rarely sends stable codes for auth/domain failures,
  // so derive them from the HTTP status.
  switch (status) {
    case 400:
      return "VALIDATION_ERROR";
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "USER_ALREADY_EXISTS";
    case 429:
      return "RATE_LIMITED";
    default:
      return "UNKNOWN_ERROR";
  }
}

const ACCESS_KEY = "utb.accessToken";
const REFRESH_KEY = "utb.refreshToken";

export const tokenStore = {
  getAccess(): string | null {
    return localStorage.getItem(ACCESS_KEY);
  },
  getRefresh(): string | null {
    return localStorage.getItem(REFRESH_KEY);
  },
  save(accessToken: string, refreshToken: string): void {
    localStorage.setItem(ACCESS_KEY, accessToken);
    localStorage.setItem(REFRESH_KEY, refreshToken);
  },
  saveAccess(accessToken: string): void {
    localStorage.setItem(ACCESS_KEY, accessToken);
  },
  clear(): void {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

type SessionExpiredListener = () => void;
const sessionExpiredListeners = new Set<SessionExpiredListener>();

export function onSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

function notifySessionExpired(): void {
  for (const listener of sessionExpiredListeners) {
    listener();
  }
}

const API_BASE_URL = (
  (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:3000"
).replace(/\/+$/, "");

const REFRESH_PATH = "/api/auth/refresh";

// Single-flight refresh: concurrent 401s share one refresh request.
let refreshPromise: Promise<string> | null = null;

async function doRefreshRequest(): Promise<string> {
  const refreshToken = tokenStore.getRefresh();
  if (!refreshToken) {
    throw new ApiError("UNAUTHORIZED", 401);
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${REFRESH_PATH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", 0);
  }
  if (!response.ok) {
    const code = toStableCode(response.status, await readBodyCode(response));
    throw new ApiError(code, response.status);
  }
  const body = (await response.json()) as { accessToken?: unknown };
  if (typeof body.accessToken !== "string" || body.accessToken.length === 0) {
    throw new ApiError("UNKNOWN_ERROR", response.status);
  }
  tokenStore.saveAccess(body.accessToken);
  return body.accessToken;
}

async function refreshAccessToken(): Promise<string> {
  if (!refreshPromise) {
    refreshPromise = doRefreshRequest().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/**
 * Requests a fresh access token. The server reads the current role from the
 * database, so this picks up a role change (e.g. an approved organizer
 * request) without logging out.
 */
export async function renewAccessToken(): Promise<void> {
  await refreshAccessToken();
}

async function readBodyCode(response: Response): Promise<unknown> {
  try {
    const body = (await response.clone().json()) as { code?: unknown };
    return body.code;
  } catch {
    return undefined;
  }
}

interface RequestOptions extends RequestInit {
  /** Attach Bearer token and enable refresh-on-401. Defaults to true. */
  auth?: boolean;
}

export async function apiFetch<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { auth = true, ...init } = options;

  async function doFetch(accessToken: string | null): Promise<Response> {
    const headers = new Headers(init.headers);
    if (init.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (auth && accessToken) {
      headers.set("Authorization", `Bearer ${accessToken}`);
    }
    let response: Response;
    try {
      response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
    } catch {
      throw new ApiError("NETWORK_ERROR", 0);
    }
    return response;
  }

  let response = await doFetch(auth ? tokenStore.getAccess() : null);

  if (response.status === 401 && auth && path !== REFRESH_PATH) {
    try {
      const fresh = await refreshAccessToken();
      response = await doFetch(fresh);
    } catch {
      tokenStore.clear();
      notifySessionExpired();
      throw new ApiError("UNAUTHORIZED", 401);
    }
    if (response.status === 401) {
      tokenStore.clear();
      notifySessionExpired();
      throw new ApiError("UNAUTHORIZED", 401);
    }
  }

  if (!response.ok) {
    const body = await safeJson(response);
    const bodyCode =
      typeof body === "object" && body !== null
        ? (body as { code?: unknown }).code
        : undefined;
    const code = toStableCode(response.status, bodyCode);
    const detail =
      typeof body === "object" && body !== null
        ? readDetail((body as { message?: unknown }).message)
        : undefined;
    throw new ApiError(
      code,
      response.status,
      detail,
      typeof bodyCode === "string" && bodyCode.length > 0 ? bodyCode : undefined,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

async function safeJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function readDetail(message: unknown): string | undefined {
  return typeof message === "string" && message.length > 0 ? message : undefined;
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) =>
    apiFetch<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiFetch<T>(path, {
      ...options,
      method: "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiFetch<T>(path, {
      ...options,
      method: "PUT",
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiFetch<T>(path, {
      ...options,
      method: "PATCH",
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
};
