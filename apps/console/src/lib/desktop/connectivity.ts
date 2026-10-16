import { IS_DESKTOP_BUILD } from "./runtime";

/*
 * "Can Academorix be reached?" (backlog 3D.9). `navigator.onLine` only knows about the network
 * card; a captive portal or a down API still reads "online". The probe asks the API origin
 * itself: ANY HTTP answer (even a 404) means it is reachable, a thrown network error means not.
 * `no-cors` keeps it a plain request with no credentials and no readable body, so it needs no CORS
 * answer and carries no data either way.
 */
export async function reachable(apiOrigin: string, timeoutMs = 6_000): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    await fetch(apiOrigin, {
      method: "HEAD",
      mode: "no-cors",
      cache: "no-store",
      signal: ctl.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Whether the shell should watch the connection (the desktop app only). */
export const watchesConnection = IS_DESKTOP_BUILD;
