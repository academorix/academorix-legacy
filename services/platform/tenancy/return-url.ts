import { APIError } from "encore.dev/api";

/** Only our own app origins (https, or http on localhost) — never an open redirect. */
export function checkUrl(u: string, field: string): string {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    throw APIError.invalidArgument(`${field} must be an absolute URL`);
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    throw APIError.invalidArgument(`${field} must be https`);
  return url.toString();
}
