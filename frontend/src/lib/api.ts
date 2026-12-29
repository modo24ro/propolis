import { getCookie } from "@/lib/utils";

export class ApiError extends Error {
  status: number;
  code?: string;
  data: Record<string, unknown>;

  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = typeof data.code === "string" ? data.code : undefined;
    this.data = data;
  }
}

let refreshPromise: Promise<boolean> | null = null;

async function attemptTokenRefresh(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const csrfRefresh = getCookie("csrf_refresh_token");
      const res = await fetch("/api/v1/auth/refresh", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(csrfRefresh ? { "X-CSRF-TOKEN": csrfRefresh } : {}),
        },
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  isFormData?: boolean;
  skipRefresh?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, isFormData = false, skipRefresh = false } = options;

  const headers: Record<string, string> = {};
  if (!isFormData && body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (method !== "GET") {
    const csrfToken = getCookie("csrf_access_token");
    if (csrfToken) {
      headers["X-CSRF-TOKEN"] = csrfToken;
    }
  }

  const response = await fetch(path, {
    method,
    credentials: "include",
    headers,
    body: body === undefined ? undefined : isFormData ? (body as FormData) : JSON.stringify(body),
  });

  if (response.status === 401 && !skipRefresh && !path.includes("/auth/login") && !path.includes("/auth/refresh")) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiRequest<T>(path, { ...options, skipRefresh: true });
    }
  }

  const contentType = response.headers.get("content-type") || "";
  let parsed: Record<string, unknown> = {};
  if (contentType.includes("application/json")) {
    parsed = (await response.json()) as Record<string, unknown>;
  }

  if (!response.ok) {
    const msg =
      (typeof parsed.error === "string" && parsed.error) ||
      `Eroare server (${response.status})`;
    throw new ApiError(msg, response.status, parsed);
  }

  return parsed as T;
}

async function downloadRequest(path: string, skipRefresh = false): Promise<Blob> {
  const response = await fetch(path, { credentials: "include" });
  if (response.status === 401 && !skipRefresh) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) return downloadRequest(path, true);
  }
  if (!response.ok) {
    const contentType = response.headers.get("content-type") || "";
    const parsed = contentType.includes("application/json")
      ? (await response.json()) as Record<string, unknown>
      : {};
    const message = typeof parsed.error === "string" ? parsed.error : `Eroare server (${response.status})`;
    throw new ApiError(message, response.status, parsed);
  }
  return response.blob();
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path, { method: "GET" }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "POST", body }),
  put: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "PUT", body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: "PATCH", body }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: "DELETE" }),
  download: (path: string) => downloadRequest(path),
  upload: <T>(path: string, formData: FormData) =>
    apiRequest<T>(path, { method: "POST", body: formData, isFormData: true }),
};
