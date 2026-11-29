import { coded } from "../../../../../../lib/errors";

/** Only our own app origins (https, or http on localhost) — never an open redirect. */
export function checkUrl(u: string, field: string): string {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    throw coded.invalidArgument("tenancy_must_be_absolute_url", `${field} must be an absolute URL`);
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    throw coded.invalidArgument("tenancy_must_be_https", `${field} must be https`);
  return url.toString();
}
