import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields: Record<string, string> = {}) {
    super(message);
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown, ticket?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (ticket) headers["X-Ticket"] = ticket;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch("/api" + path, { method, headers, body: payload });
  } catch {
    throw new ApiError(0, "No connection to the server.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `The server answered ${res.status}.`, data.fields || {});
  return data as T;
}

/** Load a GET path; reload() refreshes, and `every` polls. */
export function useLoad<T = any>(path: string | null, every = 0, ticket?: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<ApiError>();
  const current = useRef(path);
  current.current = path;
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      const got = await api<T>("GET", path, undefined, ticket);
      if (current.current !== path) return;
      setData(got);
      setError(undefined);
    } catch (e) {
      if (current.current === path) setError(e as ApiError);
    }
  }, [path, ticket]);
  useEffect(() => {
    setData(undefined);
    setError(undefined);
    reload();
    if (!every) return;
    const t = setInterval(reload, every);
    return () => clearInterval(t);
  }, [reload, every]);
  return { data, error, reload };
}

export const when = (t: number) =>
  t ? new Date(t * 1000).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
export const clock = (t: number) => (t ? new Date(t * 1000).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "");

/** datetime-local value <-> unix seconds, in the browser's zone. */
export const toInput = (t: number) => (t ? new Date(t * 1000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
export const fromInput = (v: string) => (v ? Math.floor(new Date(v).getTime() / 1000) : 0);
