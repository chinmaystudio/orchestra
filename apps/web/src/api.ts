export type Method = "GET" | "POST" | "PATCH" | "DELETE" | "PUT";
export type RequestOptions = {
  method?: Method;
  body?: Record<string, unknown>;
  signal?: AbortSignal;
  idem?: string;
};
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public retryAfter?: number,
    public requestId?: string,
  ) {
    super(message);
  }
}
export interface Api {
  send<T>(path: string, opts?: RequestOptions): Promise<T>;
  setCsrf(token: string): void;
  isDemo: boolean;
}
export function createApi(): Api {
  let csrf = "";
  return {
    isDemo: false,
    setCsrf(v) {
      csrf = v;
    },
    async send<T>(
      path: string,
      { method = "GET", body, signal, idem }: RequestOptions = {},
    ): Promise<T> {
      if (
        !path.startsWith("/") ||
        path.startsWith("//") ||
        path.includes("\\") ||
        path.split("/").some((p) => p === "..")
      )
        throw new Error("Invalid service path.");
      const headers: Record<string, string> = { Accept: "application/json" };
      if (method !== "GET") {
        headers["Content-Type"] = "application/json";
        if (csrf) headers["X-CSRF-Token"] = csrf;
        if (idem) headers["Idempotency-Key"] = idem;
      }
      let res: Response;
      try {
        res = await fetch("/api/v1" + path, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
          signal,
        });
      } catch (e) {
        if (signal?.aborted) throw e;
        throw new ApiError(
          0,
          "NETWORK",
          "Could not reach Orchestra. Your draft is still here.",
        );
      }
      if (res.status === 204) return undefined as T;
      if (!res.headers.get("content-type")?.includes("application/json"))
        throw new ApiError(
          res.status,
          "INVALID_RESPONSE",
          "The service returned an unexpected response. Try again later.",
        );
      const envelope = await res.json();
      if (!res.ok) {
        if (
          res.status === 401 &&
          path !== "/session" &&
          path !== "/auth/login"
        )
          window.dispatchEvent(new Event("orchestra:unauthorized"));
        throw new ApiError(
          res.status,
          envelope.error?.code || "REQUEST_FAILED",
          envelope.error?.message || "This request could not be completed.",
          Number(res.headers.get("retry-after")) || undefined,
          envelope.error?.requestId,
        );
      }
      if (!("data" in envelope))
        throw new ApiError(
          502,
          "INVALID_RESPONSE",
          "The service response is incomplete.",
        );
      if (
        Array.isArray(envelope.data) &&
        typeof envelope.nextCursor === "string"
      )
        Object.defineProperty(envelope.data, "nextCursor", {
          value: envelope.nextCursor,
          enumerable: false,
        });
      return envelope.data as T;
    },
  };
}
export function friendly(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 403) return "You don’t have permission for this action.";
    if (e.status === 409)
      return "This record changed. Refresh it and review your edits before retrying.";
    if (e.status === 429)
      return (
        "Limit reached. " +
        (e.retryAfter
          ? "Try again in " + e.retryAfter + " seconds."
          : "Try again after the limit resets.")
      );
    if (e.status === 503)
      return "Orchestra is temporarily unavailable. Please try again later.";
    return e.message;
  }
  return e instanceof Error ? e.message : "Something went wrong.";
}
export function id(v: string) {
  return encodeURIComponent(v);
}
export function isDone(s: string) {
  return ["done", "complete", "completed"].includes(s);
}
export function formatDate(date?: string | null) {
  if (!date) return "No date";
  const d = new Date(date.slice(0, 10) + "T12:00:00Z");
  return Number.isNaN(+d)
    ? "No date"
    : d.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
}
export function attachmentText(file: File): Promise<string> {
  if (file.size > 262144 || !/\.(md|txt)$/i.test(file.name))
    throw new Error("Choose a UTF-8 .txt or .md file up to 256 KiB.");
  return file.arrayBuffer().then((bytes) => {
    const s = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s))
      throw new Error("This file is not plain text.");
    return s;
  });
}
