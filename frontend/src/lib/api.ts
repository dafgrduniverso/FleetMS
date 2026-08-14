/**
 * Thin fetch wrapper around the FastAPI backend.
 *
 * Auth rides on an httpOnly cookie the browser sends automatically,
 * so there is no token to store or attach here.
 */

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  // Only JSON bodies get the header — a FormData upload needs the browser
  // to set its own multipart boundary.
  const isJson = typeof init.body === "string";
  const response = await fetch(`/api${path}`, {
    credentials: "same-origin",
    headers: isJson ? { "Content-Type": "application/json" } : undefined,
    ...init,
  });

  if (!response.ok) {
    throw new ApiError(response.status, await readError(response));
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

/** FastAPI reports errors as `detail`, which is a string or a list of validation objects. */
async function readError(response: Response): Promise<string> {
  try {
    const body = await response.json();
    const detail = body?.detail;

    if (typeof detail === "string") return detail;

    if (Array.isArray(detail)) {
      return detail
        .map((item) => {
          const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : null;
          return field ? `${field}: ${item.msg}` : item.msg;
        })
        .join("\n");
    }
  } catch {
    /* fall through to the generic message below */
  }

  return response.status === 401
    ? "Your session has expired. Please sign in again."
    : "Something went wrong. Please try again.";
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: "PUT", body: JSON.stringify(body) }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  upload: <T>(path: string, form: FormData) =>
    request<T>(path, { method: "POST", body: form }),
};

/**
 * Downloads are plain links: the cookie rides along automatically and the
 * server sends `Content-Disposition: attachment`, so the browser saves the
 * file instead of navigating to it.
 */
export function fileUrl(path: string): string {
  return `/api${path}`;
}
